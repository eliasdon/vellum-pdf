"""Hybrid local/offline PII Detection Engine (spaCy NER + structured validators + OCR fallback).

Detects Canadian SINs, US SSNs, personal names (Western & international), street addresses,
postal/ZIP codes, emails, phone numbers, government/student/health/passport/license/DLI IDs,
credit cards, dates of birth, bank/IBAN/routing numbers, IP addresses, and custom terms —
100% locally with zero external network calls.
"""

from __future__ import annotations

import io
import re
import threading
import uuid
from dataclasses import dataclass

import numpy as np
import pymupdf
from PIL import Image

from vellum_engine.core.pii_lexicons import (
    COMMON_GIVEN_NAMES,
    COMMON_NON_SURNAME_WORDS,
    VALID_NANP_AREA_CODES,
)
from vellum_engine.core.session import DocumentSession
from vellum_engine.schemas import PiiCategory, PiiMatch, PiiScanRequest, PiiScanResponse, RectModel

_NER_LOCK = threading.Lock()
_SPACY_NLP = None
_SPACY_TRIED = False
_NER_ENGINE_LABEL = "rule-based"

_OCR_LOCK = threading.Lock()
_RAPID_OCR = None
_OCR_TRIED = False


def _get_spacy_nlp():
    """Lazy-load offline spaCy English NER model once."""
    global _SPACY_NLP, _SPACY_TRIED, _NER_ENGINE_LABEL
    if _SPACY_TRIED:
        return _SPACY_NLP
    with _NER_LOCK:
        if _SPACY_TRIED:
            return _SPACY_NLP
        _SPACY_TRIED = True
        try:
            import spacy

            for model_name in ("en_core_web_md", "en_core_web_sm"):
                try:
                    _SPACY_NLP = spacy.load(model_name, disable=["lemmatizer", "attribute_ruler"])
                    _NER_ENGINE_LABEL = f"spacy:{model_name}"
                    break
                except OSError:
                    continue
        except Exception:
            _SPACY_NLP = None
            _NER_ENGINE_LABEL = "rule-based"
    return _SPACY_NLP


def _get_rapid_ocr():
    """Lazy-load offline RapidOCR ONNX engine for image-only scanned PDF pages."""
    global _RAPID_OCR, _OCR_TRIED
    if _OCR_TRIED:
        return _RAPID_OCR
    with _OCR_LOCK:
        if _OCR_TRIED:
            return _RAPID_OCR
        _OCR_TRIED = True
        try:
            from rapidocr_onnxruntime import RapidOCR

            _RAPID_OCR = RapidOCR()
        except Exception:
            _RAPID_OCR = None
    return _RAPID_OCR


# ---- Checksum & Utility Validators ----


def luhn_check(digits: str) -> bool:
    """Validate Luhn checksum (used for Canadian SIN and Credit/Debit Card numbers)."""
    clean = re.sub(r"\D", "", digits)
    if not clean or len(set(clean)) == 1:
        return False
    total = 0
    reverse_digits = clean[::-1]
    for idx, ch in enumerate(reverse_digits):
        val = int(ch)
        if idx % 2 == 1:
            val *= 2
            if val > 9:
                val -= 9
        total += val
    return total % 10 == 0


def iban_mod97_check(iban: str) -> bool:
    """Validate ISO 13616 IBAN checksum (mod 97 == 1)."""
    clean = re.sub(r"\s+", "", iban).upper()
    if len(clean) < 15 or len(clean) > 34 or not re.match(r"^[A-Z]{2}\d{2}[A-Z0-9]+$", clean):
        return False
    rearranged = clean[4:] + clean[:4]
    expanded = "".join(str(ord(ch) - 55) if ch.isalpha() else ch for ch in rearranged)
    try:
        return int(expanded) % 97 == 1
    except ValueError:
        return False


def mask_preview(text: str, category: PiiCategory) -> str:
    """Produce a safe UI preview string that hides sensitive characters."""
    s = " ".join(text.split())
    if len(s) <= 4:
        return "••••"
    if category == PiiCategory.EMAIL and "@" in s:
        local, domain = s.split("@", 1)
        return f"{local[:2]}•••@{domain}"
    if category in (PiiCategory.SIN, PiiCategory.SSN, PiiCategory.CREDIT_CARD, PiiCategory.ID_NUMBER):
        return f"••••••{s[-3:]}"
    if len(s) <= 8:
        return f"{s[:2]}••••"
    return f"{s[:3]}••••{s[-2:]}"


# ---- Compiled High-Precision Regex Patterns ----

EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b")

PHONE_RE = re.compile(
    r"(?<!\d)(?:\+?1[\s.\-]?)?(?:\(\d{3}\)|\d{3})[\s.\-]\d{3}[\s.\-]\d{4}(?!\d)"
    r"|(?<!\d)\+[2-9]\d{0,2}[ .\-]?\(?\d{1,4}\)?[ .\-]?\d{2,4}[ .\-]?\d{3,4}(?:[ .\-]?\d{2,4})?(?!\d)"
)

# Unformatted 10-digit or 11-digit North American phone numbers (e.g. 9025550148, 19025550148, +19025550148)
# Validated against real NANP area codes + central-office exchange rules to prevent false positives
PHONE_UNFORMATTED_RE = re.compile(r"(?<!\d)(\+?1?([2-9]\d{2})([2-9]\d{2})(\d{4}))(?!\d)")
PHONE_LABELED_UNFORMATTED_RE = re.compile(
    r"(?i)\b(?:Phone|Tel(?:ephone)?|Mobile|Cell|Fax|Call|Contact)[ \t]*(?:Number|No\.?|#)?[ \t]*(?::|-)?[ \t]*(\+?1?\d{10})\b"
)

# Lowercase two-word name candidate (verified against COMMON_GIVEN_NAMES + non-stopword surname)
LOWERCASE_NAME_PAIR_RE = re.compile(r"(?<![A-Za-z])([a-z][a-z'\-]{1,18})[ \t]+([a-z][a-z'\-]{1,22})(?![A-Za-z])")

# Canadian SIN: 3-3-3 formatted or 9 digits near SIN/NAS labels (including French NAS)
SIN_LABELED_RE = re.compile(
    r"(?i)\b(?:SIN|S\.I\.N\.?|Social[ \t]+Insurance(?:[ \t]+Number|[ \t]+No\.?)?|"
    r"NAS|N\.A\.S\.?|Num[eé]ro[ \t]+d['’]assurance[ \t]+sociale)"
    r"[ \t]*(?:#|:|-|is)?[ \t]*(\d{3}[ \-]\d{3}[ \-]\d{3}|\d{9})\b"
)
SIN_UNLABELED_RE = re.compile(r"(?<!\d)(\d{3}[ \-]\d{3}[ \-]\d{3})(?!\d)")

# US SSN
SSN_LABELED_RE = re.compile(
    r"(?i)\b(?:SSN|S\.S\.N\.?|Social[ \t]+Security(?:[ \t]+Number|[ \t]+No\.?)?)"
    r"[ \t]*(?:#|:|-|is)?[ \t]*(\d{3}[ \-]\d{2}[ \-]\d{4}|\d{9})\b"
)
SSN_UNLABELED_RE = re.compile(
    r"(?<!\d)((?!000|666|9\d\d)\d{3}[\-](?!00)\d{2}[\-](?!0000)\d{4})(?!\d)"
)

# Credit / Debit Cards (13-19 digits, Luhn validated)
CREDIT_CARD_RE = re.compile(r"(?<!\d)((?:\d[ \-]?){13,19})(?!\d)")

# Street Addresses (North American & French-Canadian numbered street formats + PO Box)
STREET_SUFFIXES = (
    r"(?:Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Boulevard|Blvd\.?|Drive|Dr\.?|Lane|Ln\.?|"
    r"Court|Ct\.?|Crescent|Cres\.?|Way|Place|Pl\.?|Terrace|Terr\.?|Parkway|Pkwy\.?|"
    r"Circle|Cir\.?|Trail|Trl\.?|Highway|Hwy\.?|Close|Gate|Row|Square|Sq\.?|Quay|Walk|"
    r"Rue|Chemin|All[eé]e)"
)
UNIT_PART = r"(?:(?:,[ \t]*|[ \t]+)(?:Apt\.?|Apartment|Unit|Suite|Ste\.?|Floor|Fl\.?|Room|Rm\.?|#)[ \t]*[A-Za-z0-9\-]+)?"
CA_POSTAL_RAW = r"[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ \-]?[0-9][ABCEGHJ-NPRSTV-Z]\d"
US_ZIP_RAW = r"\d{5}(?:-\d{4})?"
PROVINCE_STATE = (
    r"(?:AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT|"
    r"AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|"
    r"NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC|"
    r"Ontario|Quebec|Qu[eé]bec|Nova[ \t]+Scotia|New[ \t]+Brunswick|Manitoba|British[ \t]+Columbia|"
    r"Saskatchewan|Alberta|Newfoundland|Prince[ \t]+Edward[ \t]+Island)"
)

_COUNTRY_TAIL = r"(?:(?:,[ \t]*|[ \t]+)(?:Canada|CANADA|USA|U\.S\.A\.|United[ \t]+States))?"
_ADDRESS_CITY_TAIL = (
    rf"(?:,[ \t]*[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ .\-\t]{{1,28}}(?:,[ \t]*{PROVINCE_STATE})?{_COUNTRY_TAIL}"
    rf"(?:[ \t,]+(?:{CA_POSTAL_RAW}|{US_ZIP_RAW}))?"
    rf"|(?-i:[ \t]+[A-Z][a-zA-ZÀ-ÿ.\-]{{1,20}}(?:[ \t]+[A-Z][a-zA-ZÀ-ÿ.\-]{{1,18}}){{0,1}}"
    rf"[ \t]+{PROVINCE_STATE}\b{_COUNTRY_TAIL}(?:[ \t,]+(?:{CA_POSTAL_RAW}|{US_ZIP_RAW}))?))?"
)

STREET_ADDRESS_RE = re.compile(
    rf"\b(?:\d{{1,6}}[A-Za-z]?(?:-\d{{1,5}})?[ \t]+"
    rf"(?:[NESW]\.?[ \t]+)?"
    rf"(?:[A-Z0-9][A-Za-z0-9'’.\-]*(?:[ \t]+[A-Z0-9][A-Za-z0-9'’.\-]*){{0,3}}[ \t]+)"
    rf"{STREET_SUFFIXES}\b"
    rf"(?:[ \t]+(?:N|S|E|W|NE|NW|SE|SW)\.?)?"
    rf"{UNIT_PART}"
    rf"{_ADDRESS_CITY_TAIL})",
    re.IGNORECASE,
)

# French-Canadian street-type-first format: "4500 Boulevard Saint-Laurent, Montreal, QC H2T 1R3"
FR_STREET_ADDRESS_RE = re.compile(
    rf"\b\d{{1,6}}[A-Za-z]?[ \t]+(?:Boulevard|Blvd\.?|Rue|Avenue|Ave\.?|Chemin)[ \t]+"
    rf"[A-Za-zÀ-ÿ0-9'’.\-]+(?:[ \t]+[A-Za-zÀ-ÿ0-9'’.\-]+){{0,3}}"
    rf"{UNIT_PART}"
    rf"{_ADDRESS_CITY_TAIL}",
    re.IGNORECASE,
)

PO_BOX_RE = re.compile(
    r"(?i)\bP\.?[ \t]*O\.?[ \t]*Box[ \t]+\d{1,8}\b"
    rf"(?:,[ \t]*[A-Za-z .\-]{{2,28}}(?:,[ \t]*{PROVINCE_STATE})?(?:[ \t,]+(?:{CA_POSTAL_RAW}|{US_ZIP_RAW}))?)?"
)

LABELED_ADDRESS_RE = re.compile(
    r"(?i)\b(?:Home[ \t]+Address|Mailing[ \t]+Address|Street[ \t]+Address|Billing[ \t]+Address|"
    r"Residential[ \t]+Address|Current[ \t]+Address|Secondary[ \t]+Address|Address|Residence)[ \t]*:[ \t]*([^\n]{6,120})"
)

CITY_PROV_POSTAL_RE = re.compile(
    rf"\b[A-Z][a-zA-Z.\-]+(?:[ \t]+[A-Z][a-zA-Z.\-]+){{0,2}},[ \t]*{PROVINCE_STATE}(?:[ \t,]+(?:{CA_POSTAL_RAW}|{US_ZIP_RAW}))\b"
)

CA_POSTAL_RE = re.compile(rf"\b({CA_POSTAL_RAW})\b", re.IGNORECASE)

# ID Numbers (Driver's License, Passport, Health Card, Student ID, Employee ID, DLI, MRN, Gov/Account IDs)
LABELED_ID_RE = re.compile(
    r"(?i)\b(?:"
    r"Passport(?:[ \t]+(?:No\.?|Number|#))?|"
    r"Driver['’]?s?[ \t]+Licen[cs]e(?:[ \t]+(?:No\.?|Number|#))?|"
    r"DL[ \t]*(?:#|No\.?)|"
    r"DLI(?:[ \t]*(?:#|No\.?|Number))?|"
    r"Health[ \t]+Card(?:[ \t]+(?:No\.?|Number|#))?|"
    r"OHIP|MSI(?:[ \t]*(?:#|No\.?))?|Medicare(?:[ \t]+(?:No\.?|Number|#))?|"
    r"MRN|Medical[ \t]+Record(?:[ \t]+(?:No\.?|Number|#))?|"
    r"Student[ \t]+I\.?D\.?(?:[ \t]+(?:No\.?|Number|#))?|"
    r"Employee[ \t]+I\.?D\.?(?:[ \t]+(?:No\.?|Number|#))?|"
    r"Member[ \t]+I\.?D\.?(?:[ \t]+(?:No\.?|Number|#))?|"
    r"Client[ \t]+I\.?D\.?(?:[ \t]+(?:No\.?|Number|#))?|"
    r"Customer[ \t]+I\.?D\.?(?:[ \t]+(?:No\.?|Number|#))?|"
    r"Patient[ \t]+I\.?D\.?(?:[ \t]+(?:No\.?|Number|#))?|"
    r"National[ \t]+I\.?D\.?(?:[ \t]+(?:No\.?|Number|#))?|"
    r"Government[ \t]+I\.?D\.?(?:[ \t]+(?:No\.?|Number|#))?|"
    r"I\.?D\.?[ \t]*(?:Number|No\.?|#)|"
    r"Policy[ \t]*(?:Number|No\.?|#)|"
    r"Tax[ \t]+ID|ITIN|TIN|EIN|"
    r"Licen[cs]e[ \t]*(?:Number|No\.?|#)|"
    r"File[ \t]*(?:Number|No\.?|#)"
    r")[ \t]*(?::|-|is)?[ \t]*([A-Z0-9][A-Z0-9\-/]{3,22}(?:[ \t]+\d{3,4}){0,2})"
)

# Standalone structured university / passport IDs (e.g. A00451829)
STUDENT_ID_UNLABELED_RE = re.compile(r"\b([A-Z]\d{8})\b")

# Dates of Birth (ISO, slash/dash, textual month, d.o.b.14-February-1995)
DOB_RE = re.compile(
    r"(?i)\b(?:Date[ \t]+of[ \t]+Birth|Birth[ \t]*Date|D\.?[ \t]*O\.?[ \t]*B\.?|Born(?:[ \t]+on)?)[ \t]*(?::|-|is)?[ \t]*"
    r"((?:\d{4}[\-/]\d{1,2}[\-/]\d{1,2})|"
    r"(?:\d{1,2}[\-/]\d{1,2}[\-/]\d{2,4})|"
    r"(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|"
    r"Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[ \t\-]+\d{1,2},?[ \t\-]+\d{2,4})|"
    r"(?:\d{1,2}[ \t\-]+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|"
    r"Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[ \t\-]+\d{2,4}))"
)

# Bank / IBAN (compact OR 4-char space-grouped) / Account / Routing / Transit
IBAN_RE = re.compile(r"\b([A-Z]{2}\d{2}(?:[ \t]?[A-Z0-9]{4}){2,7}(?:[ \t]?[A-Z0-9]{1,4})?)\b")
BANK_LABELED_RE = re.compile(
    r"(?i)\b(?:Account[ \t]*(?:No\.?|Number|#)|Routing[ \t]*(?:No\.?|Number|#)|"
    r"Transit[ \t]*(?:No\.?|Number|#)|Institution[ \t]*(?:No\.?|#)|SWIFT|BIC)[ \t]*(?::|-)?[ \t]*"
    r"([A-Z0-9][A-Z0-9\-]{4,22})"
)

# IPv4 (ignores version numbers like v1.2.3.4)
IPV4_RE = re.compile(
    r"(?<!\d)(?<!v)(?<!V)(?:(?:25[0-5]|2[0-4]\d|1?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|1?\d\d?)(?!\d)"
)

# Name token allowing multicultural forms: O'Connor, Jean-Luc, Al-Mansoor, Wei-Lin, Rodriguez-Vega
_NAME_WORD = r"[A-Z][a-zA-Z'’\-]{1,24}"
_NAME_PARTICLE = r"(?:de|da|del|van|von|der|la|le|al|el|bin|ibn|di|du|Al|El)"

# Labeled Personal Name & Salutations (accepts Title Case, ALL CAPS, or lowercase after an explicit Name label!)
LABELED_NAME_RE = re.compile(
    r"(?m)\b(?i:Full[ \t]+Name|Legal[ \t]+Name|Printed[ \t]+Name|Contact[ \t]+Name|Applicant[ \t]+Name|"
    r"Employee[ \t]+Name|Student[ \t]+Name|Patient[ \t]+Name|Client[ \t]+Name|Recipient[ \t]+Name|"
    r"Cardholder(?:[ \t]+Name)?|Account[ \t]+Holder|Beneficiary|Prepared[ \t]+For|Issued[ \t]+To|Attention|Attn|"
    r"Signed[ \t]+By|Submitted[ \t]+By|Applicant|Patient|Employee|Student|Client|Recipient|Tenant|Name)"
    rf"[ \t]*:[ \t]*({_NAME_WORD}(?:[ \t]+{_NAME_PARTICLE}?[ \t]*{_NAME_WORD}|[ \t]+[A-Z]\.(?!\w)|[ \t]+[A-Z]\b){{1,3}}|"
    rf"[A-Z]{{2,20}},[ \t]+[A-Z]{{2,20}}(?:[ \t]+[A-Z]\.?)?|"
    rf"[a-z]{{2,20}}(?:[ \t]+[a-z]{{2,22}}){{1,2}})"
)

HONORIFIC_NAME_RE = re.compile(
    r"\b(?:Mr\.|Mrs\.|Ms\.|Mx\.|Miss|Dr\.|Prof\.|Dear)[ \t]+"
    rf"((?:[A-Z]\.[ \t]+)?{_NAME_WORD}(?:[ \t]+{_NAME_PARTICLE}?[ \t]*{_NAME_WORD}|[ \t]+[A-Z]\.(?!\w)){{0,2}})"
)

# False positive filter for spaCy PERSON entities
PERSON_STOPLIST = {
    "january", "february", "march", "april", "may", "june", "july", "august",
    "september", "october", "november", "december",
    "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
    "summary", "invoice", "receipt", "total", "subtotal", "balance", "amount",
    "confidential", "draft", "approved", "signature", "date", "page", "document",
    "social insurance", "social security", "credit card", "debit card", "passport",
    "driver license", "health card", "postal code", "zip code", "phone", "email",
    "address", "street", "avenue", "boulevard", "canada", "united states", "halifax",
    "nova scotia", "ontario", "quebec", "toronto", "vancouver", "montreal", "ottawa",
    "bank", "visa", "mastercard", "amex", "inc", "ltd", "corp", "llc", "pdf", "vellum",
    "section", "article", "appendix", "table", "figure", "notes", "comments",
    "personal information", "privacy policy", "terms", "conditions", "agreement",
    "academic", "term", "academic term", "computing", "science", "computing science",
    "bachelor", "master", "program", "primary", "major", "concentration", "credit",
    "hours", "enrolment", "enrollment", "services", "service", "centre", "center",
    "financial", "awards", "university", "college", "department", "director",
    "manager", "president", "immigration", "status", "confirmation", "certificate",
    "education", "length", "study", "year", "years", "remaining", "completed",
    "policy", "compliance", "public", "reference", "code", "standard", "office",
    "atlantic", "pacific", "eastern", "western", "central", "time", "budget",
    "medical", "record", "onboarding", "employment", "emergency", "contact",
}


@dataclass
class _WordToken:
    text: str
    start: int
    end: int
    rect: RectModel
    row_id: int
    char_bboxes: list[tuple[float, float, float, float]] | None = None


@dataclass
class _RawDetection:
    start: int
    end: int
    category: PiiCategory
    text: str
    confidence: float
    source: str


def _build_page_word_index(page: pymupdf.Page) -> tuple[str, list[_WordToken]]:
    """Construct visual-row-ordered page text with exact per-character glyph bbox mapping.

    Uses PyMuPDF rawdict char boxes so partial-word PII matches like '14-February-1995'
    inside '(d.o.b.14-February-1995,' produce pixel-exact preview & redaction boxes with
    zero clipping of leading/trailing glyphs. Groups words sharing the same visual row
    even across 2-column tables ('DLI:   O19000123456').
    """
    raw = page.get_text("rawdict", flags=pymupdf.TEXTFLAGS_TEXT)
    # Item: (x0, y0, x1, y1, word_text, char_bboxes)
    items: list[tuple[float, float, float, float, str, list[tuple[float, float, float, float]]]] = []

    def _flush(
        chars: list[str],
        boxes: list[tuple[float, float, float, float]],
    ) -> None:
        if not chars:
            return
        word = "".join(chars)
        x0 = min(b[0] for b in boxes)
        y0 = min(b[1] for b in boxes)
        x1 = max(b[2] for b in boxes)
        y1 = max(b[3] for b in boxes)
        items.append((x0, y0, x1, y1, word, list(boxes)))
        chars.clear()
        boxes.clear()

    for block in raw.get("blocks", []):
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            cur_chars: list[str] = []
            cur_boxes: list[tuple[float, float, float, float]] = []
            prev_x1: float | None = None
            prev_size = 10.0

            for span in line.get("spans", []):
                sp_size = max(4.0, float(span.get("size", 10.0)))
                for ch in span.get("chars", []):
                    c = str(ch.get("c", "")).replace("\xa0", " ").replace("\xad", "-")
                    if not c or c.isspace():
                        _flush(cur_chars, cur_boxes)
                        prev_x1 = None
                        continue
                    bx0, by0, bx1, by1 = ch["bbox"]
                    # Split words if there is a wide visual gap without an explicit space char
                    if prev_x1 is not None and (bx0 - prev_x1) > max(2.2, min(sp_size, prev_size) * 0.28):
                        _flush(cur_chars, cur_boxes)
                    cur_chars.append(c)
                    cur_boxes.append((float(bx0), float(by0), float(bx1), float(by1)))
                    prev_x1 = float(bx1)
                    prev_size = sp_size
            _flush(cur_chars, cur_boxes)

    if not items:
        return "", []

    # Sort primarily by vertical midpoint, then left-to-right x0
    items.sort(key=lambda it: ((it[1] + it[3]) / 2.0, it[0]))

    # Cluster into visual rows where vertical centers are within 48% of line height (min 4pt)
    rows: list[list[tuple[float, float, float, float, str, list[tuple[float, float, float, float]]]]] = []
    row_centers: list[float] = []
    row_heights: list[float] = []

    for it in items:
        x0, y0, x1, y1, _txt, _cb = it
        ymid = (y0 + y1) / 2.0
        h = max(6.0, y1 - y0)
        if rows and abs(ymid - row_centers[-1]) <= max(4.0, min(h, row_heights[-1]) * 0.48):
            rows[-1].append(it)
            n = len(rows[-1])
            row_centers[-1] = ((row_centers[-1] * (n - 1)) + ymid) / n
            row_heights[-1] = max(row_heights[-1], h)
        else:
            rows.append([it])
            row_centers.append(ymid)
            row_heights.append(h)

    tokens: list[_WordToken] = []
    parts: list[str] = []
    cursor = 0

    for row_idx, row in enumerate(rows):
        row.sort(key=lambda it: it[0])
        if row_idx > 0:
            parts.append("\n")
            cursor += 1
        for w_idx, (x0, y0, x1, y1, word, char_boxes) in enumerate(row):
            if w_idx > 0:
                parts.append(" ")
                cursor += 1
            start = cursor
            parts.append(word)
            cursor += len(word)
            tokens.append(
                _WordToken(
                    text=word,
                    start=start,
                    end=cursor,
                    rect=RectModel(x0=x0, y0=y0, x1=x1, y1=y1),
                    row_id=row_idx,
                    char_bboxes=char_boxes,
                )
            )

    return "".join(parts), tokens


def _build_ocr_word_index(page: pymupdf.Page) -> tuple[str, list[_WordToken]]:
    """Run local RapidOCR on a scanned image-only page and map OCR boxes to PDF points."""
    ocr = _get_rapid_ocr()
    if ocr is None:
        return "", []

    dpi = 200
    scale = dpi / 72.0
    pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
    img = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
    result, _ = ocr(np.array(img))
    if not result:
        return "", []

    tokens: list[_WordToken] = []
    parts: list[str] = []
    cursor = 0

    for line_idx, item in enumerate(result):
        box, line_text, _score = item
        if not line_text or not str(line_text).strip():
            continue
        xs = [pt[0] / scale for pt in box]
        ys = [pt[1] / scale for pt in box]
        lx0, lx1 = min(xs), max(xs)
        ly0, ly1 = min(ys), max(ys)

        line_words = str(line_text).split()
        total_chars = max(1, sum(len(w) for w in line_words) + max(0, len(line_words) - 1))
        char_w = (lx1 - lx0) / total_chars
        rel_char = 0

        if line_idx > 0 and parts:
            parts.append("\n")
            cursor += 1

        for w_i, word in enumerate(line_words):
            if w_i > 0:
                parts.append(" ")
                cursor += 1
                rel_char += 1
            wx0 = lx0 + rel_char * char_w
            wx1 = lx0 + (rel_char + len(word)) * char_w
            start = cursor
            parts.append(word)
            cursor += len(word)
            rel_char += len(word)
            tokens.append(
                _WordToken(
                    text=word,
                    start=start,
                    end=cursor,
                    rect=RectModel(x0=wx0, y0=ly0, x1=wx1, y1=ly1),
                    row_id=line_idx,
                )
            )

    return "".join(parts), tokens


def _span_to_merged_rects(start: int, end: int, tokens: list[_WordToken]) -> list[RectModel]:
    """Map character offsets [start, end) to clean per-row gap-aware bounding rectangles."""
    overlapping = [t for t in tokens if t.end > start and t.start < end]
    if not overlapping:
        return []

    by_row: dict[int, list[RectModel]] = {}
    for tok in overlapping:
        r = tok.rect
        tok_len = max(1, len(tok.text))
        sub_start = max(0, start - tok.start)
        sub_end = min(tok_len, end - tok.start)
        if sub_start > 0 or sub_end < tok_len:
            if tok.char_bboxes and len(tok.char_bboxes) == tok_len and sub_end > sub_start:
                sub_boxes = tok.char_bboxes[sub_start:sub_end]
                r = RectModel(
                    x0=min(b[0] for b in sub_boxes),
                    y0=min(b[1] for b in sub_boxes),
                    x1=max(b[2] for b in sub_boxes),
                    y1=max(b[3] for b in sub_boxes),
                )
            else:
                w = r.x1 - r.x0
                nx0 = r.x0 + w * (sub_start / tok_len)
                nx1 = r.x0 + w * (sub_end / tok_len)
                r = RectModel(x0=nx0, y0=r.y0, x1=nx1, y1=r.y1)
        by_row.setdefault(tok.row_id, []).append(r)

    merged: list[RectModel] = []
    for rects in by_row.values():
        rects.sort(key=lambda r: r.x0)
        cluster = [rects[0]]
        for nxt in rects[1:]:
            prev = cluster[-1]
            # Keep separate boxes if a span jumps across a wide horizontal column gap
            if nxt.x0 - prev.x1 > 28.0:
                merged.append(_union_rects(cluster))
                cluster = [nxt]
            else:
                cluster.append(nxt)
        merged.append(_union_rects(cluster))
    return merged


def _union_rects(rects: list[RectModel]) -> RectModel:
    return RectModel(
        x0=round(min(r.x0 for r in rects), 2),
        y0=round(min(r.y0 for r in rects), 2),
        x1=round(max(r.x1 for r in rects), 2),
        y1=round(max(r.y1 for r in rects), 2),
    )


def _detect_page_pii_raw(
    text: str,
    allowed: set[PiiCategory],
    custom_terms: list[str],
    propagated_names: set[str] | None = None,
) -> list[_RawDetection]:
    """Run all deterministic, contextual, and local spaCy NER detectors over page text."""
    found: list[_RawDetection] = []
    email_tokens: set[str] = set()

    # 1. Emails (also feed name-correlation hints!)
    if PiiCategory.EMAIL in allowed or PiiCategory.PERSON_NAME in allowed:
        for m in EMAIL_RE.finditer(text):
            val = m.group(0)
            local_part = val.split("@", 1)[0]
            for piece in re.split(r"[._\-+0-9]+", local_part):
                if len(piece) >= 3:
                    email_tokens.add(piece.lower())
            if PiiCategory.EMAIL in allowed:
                found.append(_RawDetection(m.start(), m.end(), PiiCategory.EMAIL, val, 0.99, "regex"))

    # 2. Canadian SIN (labeled + Luhn-verified unlabeled)
    if PiiCategory.SIN in allowed:
        for m in SIN_LABELED_RE.finditer(text):
            val = m.group(1)
            conf = 0.99 if luhn_check(val) else 0.93
            found.append(_RawDetection(m.start(1), m.end(1), PiiCategory.SIN, val, conf, "sin-labeled"))
        for m in SIN_UNLABELED_RE.finditer(text):
            val = m.group(1)
            if luhn_check(val):
                found.append(_RawDetection(m.start(1), m.end(1), PiiCategory.SIN, val, 0.91, "sin-luhn"))

    # 3. US SSN
    if PiiCategory.SSN in allowed:
        for m in SSN_LABELED_RE.finditer(text):
            found.append(_RawDetection(m.start(1), m.end(1), PiiCategory.SSN, m.group(1), 0.99, "ssn-labeled"))
        for m in SSN_UNLABELED_RE.finditer(text):
            found.append(_RawDetection(m.start(1), m.end(1), PiiCategory.SSN, m.group(1), 0.90, "ssn-regex"))

    # 4. Credit Cards (Luhn validated)
    if PiiCategory.CREDIT_CARD in allowed:
        for m in CREDIT_CARD_RE.finditer(text):
            val = m.group(1).strip()
            digits_only = re.sub(r"\D", "", val)
            if 13 <= len(digits_only) <= 19 and luhn_check(digits_only):
                found.append(_RawDetection(m.start(1), m.end(1), PiiCategory.CREDIT_CARD, val, 0.97, "luhn"))

    # 5. Phone Numbers (Formatted NA/International + Labeled/NANP-Validated Unformatted 10-digit)
    if PiiCategory.PHONE in allowed:
        for m in PHONE_RE.finditer(text):
            val = m.group(0).strip()
            digits = re.sub(r"\D", "", val)
            if 10 <= len(digits) <= 15:
                found.append(_RawDetection(m.start(), m.end(), PiiCategory.PHONE, val, 0.95, "regex"))
        for m in PHONE_LABELED_UNFORMATTED_RE.finditer(text):
            val = m.group(1).strip()
            found.append(_RawDetection(m.start(1), m.end(1), PiiCategory.PHONE, val, 0.97, "phone-labeled"))
        for m in PHONE_UNFORMATTED_RE.finditer(text):
            full_val, npa, nxx, line_num = m.group(1), m.group(2), m.group(3), m.group(4)
            # Validate real NANP area code, non-service exchange (not X11), not trivial repeated digits
            if (
                npa in VALID_NANP_AREA_CODES
                and not nxx.endswith("11")
                and len(set(npa + nxx + line_num)) > 2
            ):
                # Avoid colliding with explicit non-phone ID prefixes immediately before the number
                prefix = text[max(0, m.start(1) - 24) : m.start(1)].lower()
                if not re.search(r"\b(?:order|invoice|tracking|policy|msi|ohip|health\s+card|account|routing|file|mrn|dli)\b", prefix):
                    found.append(_RawDetection(m.start(1), m.end(1), PiiCategory.PHONE, full_val, 0.90, "phone-nanp"))

    # 6. Street Addresses & Postal Codes
    if PiiCategory.ADDRESS in allowed:
        for m in LABELED_ADDRESS_RE.finditer(text):
            val = m.group(1).strip()
            if len(val) >= 5:
                found.append(_RawDetection(m.start(1), m.end(1), PiiCategory.ADDRESS, val, 0.95, "address-labeled"))
        for m in STREET_ADDRESS_RE.finditer(text):
            found.append(_RawDetection(m.start(), m.end(), PiiCategory.ADDRESS, m.group(0).strip(), 0.94, "address-street"))
        for m in FR_STREET_ADDRESS_RE.finditer(text):
            found.append(_RawDetection(m.start(), m.end(), PiiCategory.ADDRESS, m.group(0).strip(), 0.94, "address-fr-street"))
        for m in PO_BOX_RE.finditer(text):
            found.append(_RawDetection(m.start(), m.end(), PiiCategory.ADDRESS, m.group(0).strip(), 0.94, "address-pobox"))
        for m in CITY_PROV_POSTAL_RE.finditer(text):
            found.append(_RawDetection(m.start(), m.end(), PiiCategory.ADDRESS, m.group(0).strip(), 0.90, "address-city"))

    if PiiCategory.POSTAL_CODE in allowed:
        for m in CA_POSTAL_RE.finditer(text):
            found.append(_RawDetection(m.start(1), m.end(1), PiiCategory.POSTAL_CODE, m.group(1), 0.93, "ca-postal"))

    # 7. Government / Student / Health / Passport / DLI / Account ID Numbers
    if PiiCategory.ID_NUMBER in allowed:
        for m in LABELED_ID_RE.finditer(text):
            val = m.group(1).strip(" .,;:")
            if sum(c.isdigit() for c in val) >= 2:
                found.append(_RawDetection(m.start(1), m.start(1) + len(val), PiiCategory.ID_NUMBER, val, 0.95, "id-labeled"))
        for m in STUDENT_ID_UNLABELED_RE.finditer(text):
            found.append(_RawDetection(m.start(1), m.end(1), PiiCategory.ID_NUMBER, m.group(1), 0.86, "id-pattern"))

    # 8. Dates of Birth
    if PiiCategory.DATE_OF_BIRTH in allowed:
        for m in DOB_RE.finditer(text):
            found.append(_RawDetection(m.start(1), m.end(1), PiiCategory.DATE_OF_BIRTH, m.group(1), 0.96, "dob-labeled"))

    # 9. Bank Accounts / IBAN (ISO 13616 mod-97 validated)
    if PiiCategory.BANK_ACCOUNT in allowed:
        for m in IBAN_RE.finditer(text):
            val = m.group(1).strip()
            if iban_mod97_check(val):
                found.append(_RawDetection(m.start(1), m.start(1) + len(val), PiiCategory.BANK_ACCOUNT, val, 0.98, "iban-mod97"))
        for m in BANK_LABELED_RE.finditer(text):
            val = m.group(1).strip(" .,;:")
            if sum(c.isdigit() for c in val) >= 4:
                found.append(_RawDetection(m.start(1), m.start(1) + len(val), PiiCategory.BANK_ACCOUNT, val, 0.92, "bank-labeled"))

    # 10. IP Addresses
    if PiiCategory.IP_ADDRESS in allowed:
        for m in IPV4_RE.finditer(text):
            found.append(_RawDetection(m.start(), m.end(), PiiCategory.IP_ADDRESS, m.group(0), 0.88, "ipv4"))

    # 11. Personal Names (Contextual + Honorifics + spaCy NER + Lowercase Given-Name Recovery + Propagation)
    if PiiCategory.PERSON_NAME in allowed:
        for m in LABELED_NAME_RE.finditer(text):
            name = m.group(1).strip(" .,;:")
            if _is_plausible_person_name(name, allow_lowercase=True):
                found.append(_RawDetection(m.start(1), m.start(1) + len(name), PiiCategory.PERSON_NAME, name, 0.96, "name-labeled"))

        for m in HONORIFIC_NAME_RE.finditer(text):
            name = m.group(1).strip(" .,;:")
            if _is_plausible_person_name(name):
                found.append(_RawDetection(m.start(1), m.start(1) + len(name), PiiCategory.PERSON_NAME, name, 0.92, "name-honorific"))

        nlp = _get_spacy_nlp()
        if nlp is not None and text.strip():
            spacy_doc = nlp(text[:100_000])
            for ent in spacy_doc.ents:
                if ent.label_ == "PERSON":
                    raw_ent = ent.text.split("\n", 1)[0]
                    clean_ent = raw_ent.strip(" .,;:\t")
                    if _is_plausible_person_name(clean_ent):
                        offset_adj = raw_ent.find(clean_ent)
                        s = ent.start_char + max(0, offset_adj)
                        e = s + len(clean_ent)
                        parts = {p.lower() for p in re.findall(r"[A-Za-z]+", clean_ent)}
                        conf = 0.94 if (parts & email_tokens) else 0.87
                        found.append(_RawDetection(s, e, PiiCategory.PERSON_NAME, clean_ent, conf, "spacy-ner"))

        # Recover all-lowercase personal names (e.g., manually typed "john doe", "sarah jenkins")
        for m in LOWERCASE_NAME_PAIR_RE.finditer(text):
            first_w, second_w = m.group(1), m.group(2)
            if (
                first_w in COMMON_GIVEN_NAMES
                and second_w not in COMMON_NON_SURNAME_WORDS
                and second_w not in PERSON_STOPLIST
                and len(second_w) >= 2
            ):
                pair = m.group(0)
                # Confirm with title-cased spaCy NER OR allow high-signal standalone name/contact lines
                # (skipping prose sentences where a common English word like "may", "bill", "mark", "grace" appears)
                ambiguous_first = {"may", "mark", "bill", "grace", "grant", "dean", "dale", "dawn", "drew", "faith", "hope", "joy", "lane", "page", "pat", "ray", "rob", "rose", "sue", "wade", "will"}
                if first_w in ambiguous_first:
                    continue
                is_confirmed = False
                if nlp is not None:
                    tc_doc = nlp(pair.title())
                    if any(ent.label_ == "PERSON" for ent in tc_doc.ents):
                        is_confirmed = True
                if not is_confirmed:
                    # Also accept when on a short line (<= 4 words) such as a standalone name entry or next to phone/email
                    line_start = text.rfind("\n", 0, m.start()) + 1
                    line_end = text.find("\n", m.end())
                    if line_end == -1:
                        line_end = len(text)
                    line_words = text[line_start:line_end].split()
                    if len(line_words) <= 4:
                        is_confirmed = True
                if is_confirmed:
                    found.append(_RawDetection(m.start(), m.end(), PiiCategory.PERSON_NAME, pair, 0.89, "name-lowercase"))

        # Propagated cross-page names
        if propagated_names:
            for pname in propagated_names:
                if len(pname) < 4:
                    continue
                for m in re.finditer(rf"(?<!\w){re.escape(pname)}(?!\w)", text, re.IGNORECASE):
                    found.append(_RawDetection(m.start(), m.end(), PiiCategory.PERSON_NAME, m.group(0), 0.90, "cross-page"))

    # 12. Custom User Terms
    for term in custom_terms:
        cleaned_term = term.strip()
        if not cleaned_term:
            continue
        for m in re.finditer(re.escape(cleaned_term), text, re.IGNORECASE):
            found.append(_RawDetection(m.start(), m.end(), PiiCategory.CUSTOM, m.group(0), 1.0, "custom"))

    return _deduplicate_detections(found)


def _is_plausible_person_name(candidate: str, allow_lowercase: bool = False) -> bool:
    """Filter out obvious non-name false positives from NER/heuristics."""
    cleaned = " ".join(candidate.split()).strip(" .,;:-")
    if len(cleaned) < 3 or len(cleaned) > 65:
        return False
    if any(ch.isdigit() for ch in cleaned):
        return False
    if "@" in cleaned or "/" in cleaned or ":" in cleaned:
        return False
    lower = cleaned.lower()
    if lower in PERSON_STOPLIST:
        return False
    words = cleaned.split()
    if len(words) < 2 or len(words) > 5:
        return False

    # Reject place/institution/religious prefixes (e.g. "Saint Mary's", "Mount Royal", "New York")
    non_person_prefixes = {
        "saint", "st", "st.", "mount", "mt", "mt.", "fort", "ft", "port", "lake", "cape",
        "new", "north", "south", "east", "west", "royal", "national", "federal", "provincial",
    }
    if words[0].lower().rstrip(".,'’") in non_person_prefixes or cleaned.endswith(("'s", "’s")):
        return False

    particles = {"de", "da", "del", "van", "von", "der", "la", "le", "al", "el", "bin", "ibn", "di", "du", "st", "st."}
    valid_words = 0
    stop_hits = 0
    for w in words:
        w_clean = w.strip(".,'’-")
        if not w_clean:
            continue
        if w_clean.lower() in particles:
            continue
        if not allow_lowercase and not w_clean[0].isupper():
            return False
        if w_clean.lower() in PERSON_STOPLIST or (allow_lowercase and w_clean.lower() in COMMON_NON_SURNAME_WORDS):
            stop_hits += 1
        valid_words += 1

    if stop_hits >= max(1, len(words) - 1):
        return False
    return valid_words >= 2


def _deduplicate_detections(items: list[_RawDetection]) -> list[_RawDetection]:
    """Resolve overlapping character spans keeping highest priority/confidence or longest span."""
    if not items:
        return []
    priority = {
        PiiCategory.SIN: 100,
        PiiCategory.SSN: 100,
        PiiCategory.CREDIT_CARD: 98,
        PiiCategory.EMAIL: 96,
        PiiCategory.BANK_ACCOUNT: 94,
        PiiCategory.PHONE: 92,
        PiiCategory.DATE_OF_BIRTH: 90,
        PiiCategory.ID_NUMBER: 88,
        PiiCategory.ADDRESS: 85,
        PiiCategory.POSTAL_CODE: 80,
        PiiCategory.PERSON_NAME: 78,
        PiiCategory.IP_ADDRESS: 75,
        PiiCategory.CUSTOM: 110,
    }
    sorted_items = sorted(
        items,
        key=lambda d: (-(priority.get(d.category, 50)), -d.confidence, -(d.end - d.start)),
    )
    kept: list[_RawDetection] = []
    for cand in sorted_items:
        overlaps = False
        for existing in kept:
            if cand.start < existing.end and cand.end > existing.start:
                overlaps = True
                break
        if not overlaps:
            kept.append(cand)
    return sorted(kept, key=lambda d: d.start)


def scan_document_pii(session: DocumentSession, req: PiiScanRequest) -> PiiScanResponse:
    """Scan selected or all PDF pages for PII using hybrid NER + regex + cross-page propagation."""
    allowed = set(req.categories) if req.categories else set(PiiCategory)
    _get_spacy_nlp()

    page_data: list[tuple[int, str, list[_WordToken]]] = []
    ocr_pages: list[int] = []

    with session.lock:
        target_pages = (
            [i for i in req.page_indices if 0 <= i < session.doc.page_count]
            if req.page_indices is not None
            else list(range(session.doc.page_count))
        )
        for p_idx in target_pages:
            page = session.doc[p_idx]
            text, tokens = _build_page_word_index(page)
            if req.enable_ocr_fallback and len(text.strip()) < 15 and page.get_images():
                ocr_text, ocr_tokens = _build_ocr_word_index(page)
                if ocr_text.strip():
                    text, tokens = ocr_text, ocr_tokens
                    ocr_pages.append(p_idx)
            page_data.append((p_idx, text, tokens))

    # Pass 1: Detect per page and harvest high-confidence person names for cross-page propagation
    first_pass: dict[int, list[_RawDetection]] = {}
    discovered_names: set[str] = set()
    for p_idx, text, _tokens in page_data:
        dets = _detect_page_pii_raw(text, allowed, req.custom_terms)
        first_pass[p_idx] = dets
        for d in dets:
            if d.category == PiiCategory.PERSON_NAME and d.confidence >= 0.87 and len(d.text.split()) >= 2:
                discovered_names.add(d.text)
                parts = d.text.split()
                if len(parts) == 2 and "," not in d.text:
                    discovered_names.add(f"{parts[1]}, {parts[0]}")

    # Pass 2: Propagate discovered person names across multi-page documents
    matches: list[PiiMatch] = []
    counts: dict[str, int] = {}

    for p_idx, text, tokens in page_data:
        if len(page_data) > 1 and discovered_names and PiiCategory.PERSON_NAME in allowed:
            dets = _detect_page_pii_raw(text, allowed, req.custom_terms, propagated_names=discovered_names)
        else:
            dets = first_pass[p_idx]

        for d in dets:
            rects = _span_to_merged_rects(d.start, d.end, tokens)
            if not rects:
                continue
            cat_key = d.category.value
            counts[cat_key] = counts.get(cat_key, 0) + 1
            matches.append(
                PiiMatch(
                    match_id=uuid.uuid4().hex[:12],
                    page_index=p_idx,
                    category=d.category,
                    text=d.text,
                    masked_preview=mask_preview(d.text, d.category),
                    confidence=round(d.confidence, 2),
                    source=d.source,
                    rects=rects,
                )
            )

    return PiiScanResponse(
        total_matches=len(matches),
        counts_by_category=counts,
        ner_engine=_NER_ENGINE_LABEL,
        ocr_pages_scanned=ocr_pages,
        matches=matches,
    )
