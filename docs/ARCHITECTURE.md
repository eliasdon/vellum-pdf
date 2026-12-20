# Vellum PDF Architecture

Vellum PDF is intentionally structured as a **modular, decoupled desktop monorepo** designed to scale cleanly as new Acrobat-class workflows (form designers, digital X.509 certificates, OCR layers, batch automation, or plugin extensions) are added over time.

## Three-Layer System Architecture

```mermaid
flowchart LR
    subgraph Desktop["Layer 1 & 2: Windows Desktop App (apps/desktop)"]
        UI["React 19 + TypeScript + Zustand\nStudio UI & Interactive Canvas Layers"]
        Preload["Electron Preload Bridge\n(contextIsolation: true)"]
        Main["Electron Main Process\nFrameless Shell, Dialogs, File Assoc,\nSidecar Lifecycle"]
        UI <--> Preload <--> Main
    end

    subgraph Engine["Layer 3: Local PDF Engine (engine/vellum_engine)"]
        API["FastAPI Loopback Server\n127.0.0.1:<ephemeral-port>\nX-Vellum-Token Auth"]
        Session["SessionManager\nIn-Memory Docs + Copy-on-Write Undo/Redo + Atomic Save"]
        Core["PyMuPDF Core Modules\nRenderer | Inline Editor | Annotations | Pages | Converter"]
        PII["Offline PII & Redaction Engine\nspaCy NER + Checksum/Regex + Cross-Page + RapidOCR"]
        API --> Session
        Session --> Core
        Session --> PII
    end

    UI <-->|"Authenticated Loopback HTTP + PNG Streams"| API
    Main -.->|"Spawns & Terminates Sidecar"| API
```

---

## Key Architectural Decisions

### 1. Security & Offline Privacy Model
- **100% Local Processing**: No PDF bytes, extracted text, or PII ever leave the user's Windows PC.
- **Authenticated Ephemeral Loopback**: On every launch, `EngineManager` picks a free TCP port on `127.0.0.1` and generates a random 48-char cryptographic hex token (`VELLUM_ENGINE_TOKEN`). Every engine endpoint (except `/health`) rejects unauthorized callers with `401 Unauthorized`.
- **No Disk Lock Corruption**: Opened PDFs are read into memory immediately so Windows never holds an exclusive file lock. Saving writes to a temporary sibling file and atomically swaps via `os.replace()`.

### 2. True Irreversible Redaction Pipeline (`core/redaction.py` & `core/pii_detector.py`)
Merely drawing a black rectangle over PDF text leaves the underlying text stream searchable and copyable. Vellum eliminates this vulnerability:
1. **Hybrid Offline PII Detection**:
   - Deterministic & checksum detectors: Canadian SIN (Luhn + labeled), US SSN, Luhn Credit Cards, RFC Emails, North American & International Phones, Street Addresses & Postal/ZIP codes, Passport/Driver's License/Student/Health/Gov IDs, DOB, Bank/IBAN, IPv4.
   - Local ML NER: Offline `spacy` (`en_core_web_sm` / `en_core_web_md`) for free-text `PERSON` entities, combined with labeled-field & honorific matchers, email-to-name token correlation, and cross-page entity propagation.
   - Scanned-PDF Fallback: Pages with near-zero text and embedded raster images automatically invoke offline `rapidocr-onnxruntime` to map OCR boxes into PDF coordinates.
2. **Physical Stripping**: Applies `page.apply_redactions(images=PDF_REDACT_IMAGE_PIXELS, graphics=PDF_REDACT_LINE_ART_REMOVE_IF_COVERED, text=PDF_REDACT_TEXT_REMOVE)` with solid pure black `(0, 0, 0)` fill, physically erasing both PDF text operators and underlying raster pixels.
3. **Metadata Scrubbing & Verification**: Clears Author/Title/Subject/Keywords and XMP XML metadata, then runs a post-redaction audit (`page.get_text()` + `page.search_for()`) confirming zero redacted strings remain searchable.
4. **Pre-Save Safety**: Copy-on-write snapshots allow `Ctrl+Z` Undo during the active editing session until the user saves the redacted PDF to disk.

### 3. Acrobat-Grade Inline Editing (`core/editor.py` & `InlineEditLayer.tsx`)
- Extracts structured text blocks with dominant font family, size, bold/italic flags, text hex color, and median-sampled border background color, plus embedded image bounding boxes (`xref`).
- Maps UI font names directly to real Windows `.ttf` fonts in `%WINDIR%\Fonts` (with Base-14 fallback).
- Commits inline edits via background-matched `PDF_REDACT_TEXT_REMOVE` (preserving line art & images) followed by fitted `page.insert_textbox()`.

### 4. Extensibility Guide (Adding Future Features)
- **Add a new Canvas Tool**: Register a `ToolDefinition` in `apps/desktop/src/registry/toolRegistry.ts`, add contextual controls in `ToolOptionsBar.tsx`, and handle pointer events in `AnnotationLayer.tsx`.
- **Add a new PDF Operation**: Implement a pure core function in `engine/vellum_engine/core/`, expose a typed Pydantic route under `engine/vellum_engine/routers/`, mirror the contract in `apps/desktop/src/types/pdf.ts` + `engineClient.ts`, and add pytest coverage in `engine/tests/`.
