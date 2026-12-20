# Vellum PDF Roadmap

Vellum PDF v1.0 establishes the core Windows studio, PyMuPDF document engine, 1-click offline PII redaction, offline searchable OCR (`RapidOCR` invisible aligned text layer), inline content editing, annotations, pen, signing, page organization, and image conversions. Planned future iterations build directly on the existing modular engine & tool registry:

## Phase 2 — Interactive Forms & Batch Automation
- Interactive AcroForm filling (text fields, checkboxes, radio buttons, dropdowns, date pickers) and Form Builder studio.
- Multi-language OCR model selector & deskewing presets for skewed camera scans.
- Batch Redaction & Folder Processing queue (redact PII or convert hundreds of PDFs in one job).

## Phase 3 — Cryptographic Signatures & Document Comparison
- PKCS#12 / Windows Certificate Store X.509 cryptographic digital signatures with signature validation banner (`pyHanko`).
- Side-by-side Visual & Text PDF Diff ("Compare Files" like Acrobat Pro).
- Bates numbering presets for legal discovery workflows.

## Phase 4 — Plugin & Automation Ecosystem
- First-class JavaScript/Python plugin hooks registered via the Tool & Command Registry.
- Optional user-configured local LLM / VLM document Q&A and summarization sidecar (100% opt-in, local Ollama/ONNX).
- Office conversion integrations (`DOCX` / `XLSX` / `PPTX` ↔ `PDF`).
