# Security Policy

## Privacy & Offline Architecture Guarantees

Vellum PDF is built with a strict **100% local, offline-first** security model:

- **Zero Network Exfiltration**: All PDF rendering, OCR (`RapidOCR`), NER PII detection (`spaCy`), inline editing, and redaction happen locally on your machine. No document bytes or text are ever sent to external servers.
- **Authenticated Ephemeral Loopback IPC**: On launch, Electron spawns the local Python engine on `127.0.0.1` with a random free port and a per-session 48-character cryptographic token (`X-Vellum-Token`). Every document endpoint rejects unauthenticated requests with `401 Unauthorized`.
- **Sandboxed Renderer**: Electron runs with `contextIsolation: true` and `nodeIntegration: false`, exposing a minimal typed bridge via `preload.ts`.
- **True Irreversible Redaction**: Redaction physically strips PDF text operators (`PDF_REDACT_TEXT_REMOVE`) and raster image pixels (`PDF_REDACT_IMAGE_PIXELS`), clears document & XMP metadata, and verifies zero redacted strings remain searchable.

## Supported Versions

| Version | Supported |
|---|---|
| `1.x` (latest release) | Yes |
| `< 1.0` | No |

## Reporting a Vulnerability

If you discover a security issue — especially any redaction bypass (text or pixel leakage after redaction), local privilege escalation, IPC token leak, or Electron sandbox escape:

1. **Do not** open a public GitHub issue with exploit details.
2. Report it privately using GitHub's **Security Advisories** tab (`Security` → `Report a vulnerability`) on [github.com/eliasdon/vellum-pdf/security](https://github.com/eliasdon/vellum-pdf/security).
3. Include affected version, minimal reproduction steps (using synthetic data only — never real sensitive PDFs), and impact assessment.

We will acknowledge reports within 72 hours and coordinate a fix and release prior to public disclosure.
