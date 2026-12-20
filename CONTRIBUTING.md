# Contributing to Vellum PDF

Thanks for your interest in contributing to **Vellum PDF**! We welcome bug reports, feature suggestions, documentation improvements, and pull requests.

## Ways to Contribute

| Contribution | How |
|---|---|
| **Report a bug** | Open a [Bug Report](https://github.com/eliasdon/vellum-pdf/issues/new?template=bug_report.md) with reproduction steps and OS/app version |
| **Suggest a feature** | Open a [Feature Request](https://github.com/eliasdon/vellum-pdf/issues/new?template=feature_request.md) describing the workflow |
| **Submit code / docs** | Fork the repo, create a branch from `main`, run all checks, and open a Pull Request |

## Development Setup (Windows 10/11 x64)

Prerequisites: **Node.js 20+**, **Python 3.11–3.13**, and **Git**.

```powershell
# 1. Clone and bootstrap Python venv + npm dependencies
git clone https://github.com/eliasdon/vellum-pdf.git
cd vellum-pdf
.\scripts\setup.ps1

# 2. Launch the desktop app in development mode (Vite + Electron + local Python engine)
npm run dev
```

## Coding & Architecture Standards

- **100% Offline-First**: Never introduce telemetry, external API calls, or cloud uploads for user documents, OCR, or PII detection.
- **Layered Separation**:
  - Put PDF manipulation logic in pure modules under `engine/vellum_engine/core/`.
  - Expose typed FastAPI endpoints with Pydantic schemas under `engine/vellum_engine/routers/`.
  - Mirror engine types in `apps/desktop/src/types/pdf.ts` and client calls in `apps/desktop/src/api/engineClient.ts`.
  - Keep desktop window/OS integration in `apps/desktop/electron/` behind the `contextIsolation: true` preload bridge.
- **No Personal Data in Tests**: Use strictly fictional/synthetic fixtures (RFC 2606 `@example.com` emails, `555` phone numbers, synthetic PDFs generated in `tmp_path`). Never commit personal documents or real PII.

## Required Checks Before Opening a PR

All of the following must pass with zero errors:

```powershell
# Python engine unit & regression tests
npm run test:engine

# Python linter (Ruff)
npm run lint:engine

# Frontend unit tests (Vitest)
npm run test:ui

# TypeScript strict type-checking (Renderer + Electron Main/Preload)
npm run typecheck

# Full Electron desktop end-to-end test (uses synthetic fixture by default)
npm run test:e2e
```

## Pull Request Guidelines

1. Keep PRs focused on a single bug fix or feature.
2. Add or update unit/E2E regression tests for behavior changes.
3. Update `README.md` or `docs/` if you add files, shortcuts, or architecture components.
4. Use clear, imperative commit messages (e.g., `fix(editor): prevent group drag overlap loss`, `feat(ocr): add DPI selector`).
5. By submitting a pull request, you agree that your contributions will be licensed under the project's [MIT License](LICENSE).
