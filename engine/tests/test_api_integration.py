"""End-to-end FastAPI HTTP integration tests including token authentication."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from vellum_engine.config import config


def test_health_and_token_security(api_client: TestClient, pii_pdf_path: Path):
    config.auth_token = "super-secret-session-token"

    # Health is always accessible for sidecar readiness probe
    h = api_client.get("/health")
    assert h.status_code == 200
    assert h.json()["status"] == "ok"

    # Protected route without token must fail 401
    unauth = api_client.get("/api/documents")
    assert unauth.status_code == 401

    headers = {"X-Vellum-Token": "super-secret-session-token"}
    opened = api_client.post("/api/documents/open", json={"file_path": str(pii_pdf_path)}, headers=headers)
    assert opened.status_code == 200
    doc_id = opened.json()["doc_id"]

    # Page render works via query param token (for <img> tags)
    rendered = api_client.get(
        f"/api/documents/{doc_id}/pages/0/render?zoom=1.0&token=super-secret-session-token"
    )
    assert rendered.status_code == 200
    assert rendered.headers["content-type"] == "image/png"
    assert rendered.content[:8] == b"\x89PNG\r\n\x1a\n"

    # Search works
    search = api_client.get(f"/api/documents/{doc_id}/search?q=Sarah", headers=headers)
    assert search.status_code == 200
    assert search.json()["total_matches"] >= 2

    # One-click auto PII redact via API
    redacted = api_client.post(
        f"/api/documents/{doc_id}/redact/auto-pii",
        json={"enable_ocr_fallback": False, "sanitize_metadata": True},
        headers=headers,
    )
    assert redacted.status_code == 200
    body = redacted.json()
    assert body["verified_unsearchable"] is True
    assert body["redacted_count"] >= 10

    # Confirm search for Sarah now finds 0 matches!
    search_after = api_client.get(f"/api/documents/{doc_id}/search?q=Sarah", headers=headers)
    assert search_after.json()["total_matches"] == 0
