"""Configuration, security token validation, and Windows font mapping."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from fastapi import Header, HTTPException, Query, status

WINDOWS_FONTS_DIR = Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts"

# Map logical UI font families to Windows TTF variants: (regular, bold, italic, bold_italic)
FONT_FILE_MAP: dict[str, tuple[str, str, str, str]] = {
    "Helvetica": ("arial.ttf", "arialbd.ttf", "ariali.ttf", "arialbi.ttf"),
    "Arial": ("arial.ttf", "arialbd.ttf", "ariali.ttf", "arialbi.ttf"),
    "Calibri": ("calibri.ttf", "calibrib.ttf", "calibrii.ttf", "calibriz.ttf"),
    "Segoe UI": ("segoeui.ttf", "segoeuib.ttf", "segoeuii.ttf", "segoeuiz.ttf"),
    "Times New Roman": ("times.ttf", "timesbd.ttf", "timesi.ttf", "timesbi.ttf"),
    "Georgia": ("georgia.ttf", "georgiab.ttf", "georgiai.ttf", "georgiaz.ttf"),
    "Courier New": ("cour.ttf", "courbd.ttf", "couri.ttf", "courbi.ttf"),
    "Verdana": ("verdana.ttf", "verdanab.ttf", "verdanai.ttf", "verdanaz.ttf"),
}

BASE14_FALLBACK: dict[str, tuple[str, str, str, str]] = {
    "Helvetica": ("helv", "hebo", "heit", "hebi"),
    "Arial": ("helv", "hebo", "heit", "hebi"),
    "Calibri": ("helv", "hebo", "heit", "hebi"),
    "Segoe UI": ("helv", "hebo", "heit", "hebi"),
    "Verdana": ("helv", "hebo", "heit", "hebi"),
    "Times New Roman": ("tiro", "tibo", "tiit", "tibi"),
    "Georgia": ("tiro", "tibo", "tiit", "tibi"),
    "Courier New": ("cour", "cobo", "coit", "cobi"),
}


@dataclass
class EngineConfig:
    host: str = "127.0.0.1"
    port: int = 18421
    auth_token: str = ""
    max_undo_steps: int = 30
    max_render_dpi: int = 600


config = EngineConfig(
    host=os.environ.get("VELLUM_ENGINE_HOST", "127.0.0.1"),
    port=int(os.environ.get("VELLUM_ENGINE_PORT", "18421")),
    auth_token=os.environ.get("VELLUM_ENGINE_TOKEN", ""),
)


def verify_token(
    x_vellum_token: str | None = Header(default=None, alias="X-Vellum-Token"),
    token: str | None = Query(default=None),
) -> None:
    """Authenticate requests against the per-launch sidecar token when configured."""
    expected = config.auth_token
    if not expected:
        return
    provided = x_vellum_token or token
    if provided != expected:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing Vellum engine authentication token.",
        )


def resolve_font(
    family: str = "Helvetica",
    bold: bool = False,
    italic: bool = False,
    prefer_base14: bool = False,
    text: str = "",
) -> tuple[str, str | None]:
    """Return (fontname, fontfile_path_or_none) for PyMuPDF text insertion."""
    normalized = _normalize_family(family)
    variant_idx = (1 if bold else 0) + (2 if italic else 0)

    # When editing existing PDFs that use Base-14 PostScript fonts (Times-Roman, Helvetica, Courier)
    # and the replacement text is pure WinAnsi, reuse Base-14 for 100% identical glyph metrics.
    if prefer_base14 and normalized in ("Helvetica", "Times New Roman", "Courier New") and _is_winansi(text):
        base14 = BASE14_FALLBACK[normalized]
        return base14[variant_idx], None

    candidates = FONT_FILE_MAP.get(normalized, FONT_FILE_MAP["Helvetica"])
    ttf_path = WINDOWS_FONTS_DIR / candidates[variant_idx]
    if ttf_path.exists():
        safe_name = f"vl_{normalized.lower().replace(' ', '_')}_{variant_idx}"
        return safe_name, str(ttf_path)

    # Fallback to regular variant of the same family if bold/italic file missing
    reg_path = WINDOWS_FONTS_DIR / candidates[0]
    if reg_path.exists():
        safe_name = f"vl_{normalized.lower().replace(' ', '_')}_0"
        return safe_name, str(reg_path)

    base14 = BASE14_FALLBACK.get(normalized, BASE14_FALLBACK["Helvetica"])
    return base14[variant_idx], None


def _is_winansi(text: str) -> bool:
    try:
        text.encode("cp1252")
        return True
    except UnicodeEncodeError:
        return False


def _normalize_family(raw_font: str) -> str:
    lower = (raw_font or "").lower()
    if any(k in lower for k in ("courier", "consolas", "mono", "menlo")):
        return "Courier New"
    if any(k in lower for k in ("times", "serif", "garamond", "cambria", "palatino")):
        return "Times New Roman"
    if "georgia" in lower:
        return "Georgia"
    if "calibri" in lower:
        return "Calibri"
    if "segoe" in lower:
        return "Segoe UI"
    if "verdana" in lower:
        return "Verdana"
    if "arial" in lower:
        return "Arial"
    return "Helvetica"


def hex_to_rgb01(hex_color: str) -> tuple[float, float, float]:
    """Convert #RRGGBB hex string into (r, g, b) floats in [0.0, 1.0]."""
    cleaned = hex_color.strip().lstrip("#")
    if len(cleaned) == 3:
        cleaned = "".join(c * 2 for c in cleaned)
    if len(cleaned) != 6:
        return (0.0, 0.0, 0.0)
    try:
        r = int(cleaned[0:2], 16) / 255.0
        g = int(cleaned[2:4], 16) / 255.0
        b = int(cleaned[4:6], 16) / 255.0
        return (r, g, b)
    except ValueError:
        return (0.0, 0.0, 0.0)


def int_color_to_hex(color_int: int) -> str:
    """Convert PyMuPDF 24-bit integer sRGB color to #RRGGBB."""
    r = (color_int >> 16) & 0xFF
    g = (color_int >> 8) & 0xFF
    b = color_int & 0xFF
    return f"#{r:02x}{g:02x}{b:02x}"
