# Changelog

All notable changes to **Vellum PDF** are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-20

### Added
- **Desktop Studio Shell (Windows x64)**: Frameless Electron + React 19 + TypeScript + Tailwind CSS v4 studio with multi-tab workspace, Dark & Light themes (auto-detecting Windows OS theme with persisted preference), maximized launch, native `.pdf` drag-and-drop, universal right-click context menu, `Ctrl+K` Command Palette, and Windows Explorer **"Open with"** registration.
- **1-Click Offline PII Redaction**: Hybrid offline engine (`spaCy` NER + Luhn/mod-97 checksums + regex + given-name lexicon + cross-page propagation + `RapidOCR` scan fallback) covering personal names, Canadian SIN, US SSN, credit cards, emails, phone numbers, street addresses, postal/ZIP codes, government/student/health IDs, DOBs, bank/IBAN, and IPv4. Supports both 1-click redaction and interactive Review & Redact (with per-match dismiss `×`, pixel-exact `rawdict` glyph boxes, and physical text/pixel/metadata stripping).
- **Offline Searchable OCR**: Local `RapidOCR` ONNX engine embeds an invisible aligned PDF text layer (`render_mode=3`) over scanned PDFs and embedded images (Smart / Scanned-Only / Full-Page modes at 150–300 DPI) with horizontal scaling calibration so selectable text matches rendered glyphs.
- **Acrobat-Style Inline PDF Editing**: Click-to-edit existing text blocks (wording, font family, size, bold/italic, color, alignment), direct body drag-to-move, drag-marquee multi-select, batch move/delete with bystander preservation and edge clamping, unclipped live drag ghost previews, surgical embedded image move/resize/delete, and automatic PII preview resync.
- **Blank PDF Studio, Pen, Annotations & Signing**: Create blank multi-page PDFs (Plain, Ruled, Grid, Dot Grid), drag-to-define bounded Add Text boxes with auto-focus, smooth vector Pen drawing, text-snapped Highlight / Underline / Strikethrough, threaded Sticky Note comments, Shapes, Rubber Stamps, and Signature Studio (Draw / Type / Upload + reusable local vault).
- **Document Assembly, Conversion & Security**: Combine/Merge PDFs, Organize Pages (reorder, rotate, duplicate, delete, split/extract, insert), Export to Images (`PNG`/`JPEG`/`WebP`/`TIFF`), Images to PDF, Export Text/Markdown, Watermarks, Page Numbers, Compress/Optimize, and AES-256 Password Encryption.
- **Standalone Windows Distribution**: One-command build producing NSIS installer (`Vellum PDF-Setup-1.0.0.exe`) and single-file portable executable (`Vellum PDF-Portable-1.0.0.exe`) bundling the PyInstaller PDF/OCR/NLP sidecar.
