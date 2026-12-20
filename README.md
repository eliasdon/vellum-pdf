<div align="center">

<img src="docs/assets/logo.png" alt="Vellum PDF Logo" width="96" height="96" />

# Vellum PDF

**Open-source, 100% offline Windows desktop PDF studio** — edit, OCR, annotate, sign, and permanently redact PII with zero cloud uploads.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform: Windows x64](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078D4.svg)](#installation-windows)
[![Release](https://img.shields.io/github/v/release/eliasdon/vellum-pdf?label=Download)](https://github.com/eliasdon/vellum-pdf/releases/latest)
[![100% Offline](https://img.shields.io/badge/Privacy-100%25%20Offline-16A34A.svg)](SECURITY.md)

[Download for Windows](#installation-windows) · [Features](#features) · [How It Works](#how-it-works) · [Developer Setup](#developer-setup) · [Repo Map](#repository-structure)

<br />

<img src="docs/assets/preview-studio.png" alt="Vellum PDF Studio — Offline 1-Click PII Review in Dark Mode" width="100%" />

</div>

---

## Installation (Windows)

No Python, Node.js, or technical setup required.

1. Go to the [**Latest GitHub Release**](https://github.com/eliasdon/vellum-pdf/releases/latest).
2. Download and run one of the Windows builds:
   - [**`Vellum.PDF-Setup-1.0.0.exe`**](https://github.com/eliasdon/vellum-pdf/releases/download/v1.0.0/Vellum.PDF-Setup-1.0.0.exe) *(Recommended)* — Standard installer with Start Menu, Desktop shortcut, and `.pdf` right-click **"Open with"** support.
   - [**`Vellum.PDF-Portable-1.0.0.exe`**](https://github.com/eliasdon/vellum-pdf/releases/download/v1.0.0/Vellum.PDF-Portable-1.0.0.exe) — Single-file portable app; double-click to run with zero installation.

> **Windows SmartScreen:** Because this community open-source build is unsigned, Windows Defender SmartScreen may show *"Windows protected your PC"* on first launch. Click **More info** → **Run anyway**, and optionally verify the SHA-256 checksum in the release notes.

---

## Features

| Area | Capabilities |
|---|---|
| **Browse & Workspace** | Multi-tab studio, frameless Windows titlebar, Dark & Light themes (auto-follows Windows OS), Continuous / Single / Spread views, thumbnails, bookmarks, `Ctrl+F` search, `Ctrl+K` Command Palette, right-click context menu & `.pdf` file association |
| **1-Click PII Redaction** | Local `spaCy` NER + Luhn/mod-97 checksums + regex + `RapidOCR` scan fallback detects Names, SIN, SSN, Credit Cards, Emails, Phones, Addresses, Postal/ZIP, Gov/Student/Health IDs, DOB, IBAN & IPs. Interactive **Review & Redact** (`×` dismiss) or instant blackout that physically strips text, pixels & metadata |
| **Offline OCR** | Local `RapidOCR` (ONNX) embeds an invisible, pixel-aligned text layer (`render_mode=3`) over scanned PDFs and embedded images (150–300 DPI) so scans become selectable, searchable & redactable |
| **Inline Edit PDF** | Click any text block or embedded image to edit wording, font, size, style, color, or alignment; drag directly to move; marquee multi-select & batch move/delete with bystander preservation |
| **Blank PDF, Pen & Sign** | Plain / Ruled / Grid / Dot-Grid PDFs, drag-bounded Add Text boxes, smooth vector Pen, Highlight / Underline / Strikethrough, threaded Sticky Notes, Shapes, Stamps & Signature Studio (Draw / Type / Upload + local vault) |
| **Organize & Convert** | Merge PDFs, Organize Pages (reorder, rotate, split, duplicate, delete, insert), Export to Images (`PNG`/`JPEG`/`WebP`/`TIFF`), Images to PDF, Export Text/Markdown, Watermarks, Page Numbers, Compress & AES-256 Encryption |

<p align="center">
  <img src="docs/assets/preview-modes.png" alt="Vellum PDF — Inline Edit PDF in Dark Studio and Permanently Redacted PDF in Light Studio" width="100%" />
</p>

---

## How It Works

```mermaid
flowchart LR
    UI["Electron + React 19 Studio\n(Sandboxed Renderer · Dark/Light UI)"]
    IPC["Authenticated Loopback\n127.0.0.1 · X-Vellum-Token"]
    ENG["Local Python PDF Engine\nPyMuPDF · spaCy NER · RapidOCR"]
    UI <--> IPC <--> ENG
```

- **Zero Cloud Uploads:** Every render, OCR pass, NER scan, inline edit, and redaction runs locally on your machine via an ephemeral loopback sidecar protected by a per-session 48-character token.
- **True Irreversible Redaction:** Unlike basic tools that draw black boxes over hidden text, Vellum physically removes underlying PDF text operators (`PDF_REDACT_TEXT_REMOVE`), raster pixels (`PDF_REDACT_IMAGE_PIXELS`), and document/XMP metadata, then audits the page to confirm zero leaked strings.
- **Safe Editing:** Opened PDFs live in memory with copy-on-write `Ctrl+Z` Undo/Redo and save atomically via `os.replace()` — no Windows file locks or corruption.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for full technical details.

---

## Keyboard Shortcuts

| Shortcut | Action | Shortcut | Action |
|---|---|---|---|
| `Ctrl+O` / `Ctrl+N` | Open PDF / New Blank PDF | `V` / `H` | Select Text / Hand Pan |
| `Ctrl+S` / `Ctrl+Shift+S` | Save / Save As | `E` / `T` | Edit PDF Inline / Add Text |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo | `P` / `M` | Pen / Highlight |
| `Ctrl+F` / `Ctrl+K` | Find / Command Palette | `C` / `R` | Comment / Manual Blackout |
| `Ctrl++` / `Ctrl+-` / `Ctrl+0` | Zoom In / Out / Reset 100% | `Esc` | Return to Select Tool |

---

## Developer Setup

**Prerequisites:** Windows 10/11 (x64), **Node.js 20+**, **Python 3.11–3.13**, and **Git**.

```powershell
# 1. Clone and bootstrap Python venv (PyMuPDF, FastAPI, spaCy, RapidOCR) + npm deps
git clone https://github.com/eliasdon/vellum-pdf.git
cd vellum-pdf
.\scripts\setup.ps1

# 2. Launch Vellum PDF in dev mode (auto-spawns local authenticated engine)
npm run dev

# 3. Run unit tests, Ruff lint, TypeScript strict check & Playwright Electron E2E
npm run test
npm run lint:engine
npm run test:e2e

# 4. Build standalone Windows Setup Installer & Portable EXE (output: apps\desktop\release\)
.\scripts\build-win.ps1
```

To add/remove a local unpacked build in Windows Explorer's `.pdf` **"Open with"** menu (per-user, no admin):

```powershell
.\scripts\register-open-with.ps1
.\scripts\unregister-open-with.ps1
```

---

## Repository Structure

```text
vellum-pdf/                                          # Monorepo root (Electron desktop + Python PDF engine)
├── .github/                                         # GitHub collaboration templates
│   ├── ISSUE_TEMPLATE/                              # Structured issue forms
│   │   ├── bug_report.md                            # Bug report issue template
│   │   └── feature_request.md                       # Feature request issue template
│   └── PULL_REQUEST_TEMPLATE.md                     # PR checklist & verification template
├── apps/                                            # Application frontends
│   └── desktop/                                     # Electron + React 19 Windows desktop studio
│       ├── build/                                   # Native packaging resources
│       │   └── icon.ico                             # Multi-resolution Windows app & installer icon
│       ├── e2e/                                     # Automated end-to-end tests
│       │   └── run-electron-e2e.mjs                 # Playwright 14-check Electron E2E test suite
│       ├── electron/                                # Electron main & preload processes
│       │   ├── engineManager.ts                     # Sidecar lifecycle, ephemeral port & auth token
│       │   ├── main.ts                              # Frameless window, dialogs, theme store & file open
│       │   └── preload.ts                           # Sandboxed contextIsolation IPC bridge
│       ├── public/                                  # Static web/renderer brand icons
│       │   ├── icon.png                             # 512px transparent PNG brand icon
│       │   └── icon.svg                             # Scalable vector brand icon
│       ├── scripts/                                 # Desktop build & dev runners
│       │   ├── build-electron.mjs                   # esbuild bundler for Electron main & preload
│       │   └── dev-runner.mjs                       # Runs Vite dev server alongside Electron shell
│       ├── src/                                     # React 19 + TypeScript renderer source
│       │   ├── __tests__/                           # Frontend unit tests
│       │   │   └── storeAndRegistry.test.ts         # Zustand store & tool registry Vitest suite
│       │   ├── api/                                 # Local engine HTTP layer
│       │   │   └── engineClient.ts                  # Typed FastAPI client with X-Vellum-Token auth
│       │   ├── components/                          # Studio UI components
│       │   │   ├── common/                          # Shared UI chrome & brand primitives
│       │   │   │   ├── ContextMenu.tsx              # Universal right-click context menu
│       │   │   │   ├── FindBar.tsx                  # Ctrl+F search bar & Redact All Matches
│       │   │   │   ├── ToastContainer.tsx           # Toast notification stack
│       │   │   │   └── VellumLogo.tsx               # Crisp vector Vellum brand mark component
│       │   │   ├── layout/                          # Main window layout chrome
│       │   │   │   ├── LeftSidebar.tsx              # Page thumbnails & outline/bookmarks sidebar
│       │   │   │   ├── PrimaryToolbar.tsx           # Top action ribbon (Edit, OCR, Redact PII, Tools)
│       │   │   │   ├── RightSidebar.tsx             # Comments, PII review & properties inspector
│       │   │   │   ├── StatusBar.tsx                # Engine status, page nav, zoom & theme switch
│       │   │   │   ├── TitleBar.tsx                 # Frameless Windows titlebar, tabs & captions
│       │   │   │   └── ToolOptionsBar.tsx           # Contextual active-tool style & action bar
│       │   │   ├── modals/                          # Feature dialogs & welcome view
│       │   │   │   ├── CombinePdfsModal.tsx         # Merge multiple PDFs dialog
│       │   │   │   ├── CommandPalette.tsx           # Ctrl+K quick command launcher
│       │   │   │   ├── ExportImagesModal.tsx        # Export pages to PNG/JPEG/WebP/TIFF dialog
│       │   │   │   ├── ImagesToPdfModal.tsx         # Convert local images to PDF dialog
│       │   │   │   ├── NewBlankPdfModal.tsx         # Create blank/ruled/grid PDF dialog
│       │   │   │   ├── OcrModal.tsx                 # Offline RapidOCR searchable layer dialog
│       │   │   │   ├── PageOrganizerModal.tsx       # Visual page reorder/rotate/split/delete modal
│       │   │   │   ├── SecurityOptimizeModal.tsx    # Watermark, numbering, compress & encrypt modal
│       │   │   │   ├── SignatureModal.tsx           # Draw/type/upload signature studio & vault
│       │   │   │   └── WelcomeScreen.tsx            # Start screen with recent files & quick actions
│       │   │   └── viewer/                          # Interactive PDF rendering & edit layers
│       │   │       ├── AnnotationLayer.tsx          # Pen, highlight, shape, stamp & Add Text canvas
│       │   │       ├── DocumentViewport.tsx         # Scrollable page viewport, zoom & drag-drop
│       │   │       ├── InlineEditLayer.tsx          # Inline text/image edit, marquee & drag-move
│       │   │       ├── PageCanvas.tsx               # High-DPI page raster & interactive overlay host
│       │   │       └── TextSelectionLayer.tsx       # Text selection, search & PII review overlays
│       │   ├── registry/                            # Extensible tool definitions
│       │   │   └── toolRegistry.ts                  # Central canvas tool & keyboard shortcut map
│       │   ├── store/                               # Global frontend state
│       │   │   └── useAppStore.ts                   # Zustand store (tabs, tools, undo, PII, theme)
│       │   ├── styles/                              # Stylesheets & design tokens
│       │   │   └── globals.css                      # Tailwind CSS v4 Dark & Light studio themes
│       │   ├── types/                               # TypeScript data contracts
│       │   │   └── pdf.ts                           # Shared types mirroring engine Pydantic schemas
│       │   ├── App.tsx                              # Root application shell, hotkeys & modal host
│       │   ├── main.tsx                             # React DOM mount entry point
│       │   └── vite-env.d.ts                        # Vite & Electron preload global type definitions
│       ├── electron-builder.yml                     # Windows NSIS installer, portable & .pdf assoc
│       ├── index.html                               # Electron renderer HTML entry & favicon
│       ├── package-lock.json                        # Locked desktop npm dependency tree
│       ├── package.json                             # Desktop scripts, dependencies & metadata
│       ├── tsconfig.electron.json                   # TypeScript config for Electron processes
│       ├── tsconfig.json                            # TypeScript config for React renderer
│       └── vite.config.ts                           # Vite bundler & Vitest test config
├── docs/                                            # Project documentation, visuals & CI reference
│   ├── assets/                                      # README brand artwork & synthetic app previews
│   │   ├── logo.png                                 # 256px transparent Vellum PDF hero logo
│   │   ├── preview-modes.png                        # Side-by-side Dark Edit & Light Redacted preview
│   │   └── preview-studio.png                       # Dark Studio PII Review hero screenshot
│   ├── ARCHITECTURE.md                              # Three-layer design, security & extension guide
│   ├── ROADMAP.md                                   # Post-v1.0 feature roadmap
│   └── ci-workflow.template.yml                     # GitHub Actions CI template for PR checks
├── engine/                                          # Local Python FastAPI + PyMuPDF + NLP/OCR engine
│   ├── tests/                                       # Engine pytest suite (23 automated tests)
│   │   ├── conftest.py                              # Shared pytest fixtures & temp-PDF helpers
│   │   ├── test_annotations_and_signatures.py       # Annotations, ink, comments & signature tests
│   │   ├── test_api_integration.py                  # Auth token & FastAPI endpoint integration tests
│   │   ├── test_inline_editor.py                    # Inline edits, image moves & edge-drag tests
│   │   ├── test_ocr.py                              # RapidOCR text layer & scaleX alignment tests
│   │   ├── test_pages_and_conversion.py             # Blank PDF, merge, split & image export tests
│   │   ├── test_pii_benchmark.py                    # Multi-category PII & zero-leak benchmark
│   │   └── test_redaction_and_pii.py                # 1-click redaction, undo & glyph bbox tests
│   ├── vellum_engine/                               # Engine Python package
│   │   ├── core/                                    # Pure PDF, NLP & OCR operations
│   │   │   ├── __init__.py                          # Core subpackage marker
│   │   │   ├── annotations.py                       # Highlights, ink, notes, shapes, stamps & signs
│   │   │   ├── converter.py                         # Image export, img2pdf, watermark & encryption
│   │   │   ├── editor.py                            # Inline editing, bystander-safe moves & fonts
│   │   │   ├── ocr.py                               # Local RapidOCR & calibrated invisible text layer
│   │   │   ├── pages.py                             # Blank templates, merge, split, rotate & reorder
│   │   │   ├── pii_detector.py                      # Hybrid spaCy NER, regex, checksum & OCR PII scan
│   │   │   ├── pii_lexicons.py                      # Offline given-name, stopword & region lexicons
│   │   │   ├── redaction.py                         # Irreversible text/pixel stripping & leak audit
│   │   │   ├── renderer.py                          # High-DPI rendering, text spans & hyphen search
│   │   │   └── session.py                           # In-memory docs, copy-on-write undo & atomic save
│   │   ├── routers/                                 # Typed FastAPI HTTP route handlers
│   │   │   ├── __init__.py                          # Routers subpackage marker
│   │   │   ├── annotations.py                       # Annotation, comment & signature routes
│   │   │   ├── convert.py                           # Merge, export, watermark & security routes
│   │   │   ├── documents.py                         # Open, create, render, search, undo & save routes
│   │   │   ├── edit.py                              # Inline text/image edit & batch-move routes
│   │   │   ├── ocr.py                               # Offline searchable OCR route
│   │   │   ├── pages.py                             # Page reorder, rotate, split & insert routes
│   │   │   └── redaction.py                         # PII scan, preview & apply-redaction routes
│   │   ├── __init__.py                              # Engine package version & exports
│   │   ├── config.py                                # Runtime host, port, auth & temp-path config
│   │   ├── main.py                                  # FastAPI app, token middleware & Uvicorn entry
│   │   └── schemas.py                               # Pydantic API request & response schemas
│   ├── pyproject.toml                               # Python metadata, pytest & Ruff lint settings
│   └── requirements.txt                             # Pinned Python dependencies
├── scripts/                                         # Windows setup, dev & packaging scripts
│   ├── build-win.ps1                                # Builds PyInstaller engine + Windows installers
│   ├── dev.ps1                                      # PowerShell launcher for dev mode
│   ├── register-open-with.ps1                       # Registers Vellum PDF in Windows "Open with"
│   ├── setup.ps1                                    # One-command dev environment bootstrapper
│   └── unregister-open-with.ps1                     # Removes Windows "Open with" registration
├── .editorconfig                                    # Cross-IDE indentation, charset & EOL rules
├── .gitattributes                                   # Normalized LF/CRLF & binary Git attributes
├── .gitignore                                       # Excludes venvs, builds, releases & user data
├── CHANGELOG.md                                     # Release history (Keep a Changelog)
├── CODE_OF_CONDUCT.md                               # Community Code of Conduct (Contributor Covenant)
├── CONTRIBUTING.md                                  # Contribution workflow, standards & PR guide
├── LICENSE                                          # MIT open-source license
├── README.md                                        # Overview, visuals, install, dev & full repo map
├── SECURITY.md                                      # Offline privacy model & vulnerability policy
└── package.json                                     # Root workspace scripts & open-source metadata
```

---

## Contributing, Security & License

- **Architecture & Roadmap:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/ROADMAP.md](docs/ROADMAP.md)
- **Contributing:** [CONTRIBUTING.md](CONTRIBUTING.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- **Security & Privacy:** [SECURITY.md](SECURITY.md)
- **License:** [MIT License](LICENSE)
