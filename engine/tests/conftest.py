"""Shared pytest fixtures generating realistic multi-page PDFs with PII, images, and scans."""

from __future__ import annotations

import base64
import io
from pathlib import Path

import pymupdf
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from vellum_engine.config import config
from vellum_engine.core.session import session_manager
from vellum_engine.main import app


@pytest.fixture(autouse=True)
def reset_engine_state():
    """Ensure every test starts with a clean session manager and no leaked auth state."""
    prev_token = config.auth_token
    config.auth_token = ""
    session_manager.close_all()
    yield
    session_manager.close_all()
    config.auth_token = prev_token


@pytest.fixture
def sample_png_base64() -> str:
    img = Image.new("RGBA", (180, 60), (255, 255, 255, 0))
    draw = ImageDraw.Draw(img)
    draw.line([(12, 42), (45, 16), (80, 44), (125, 18), (168, 36)], fill=(15, 23, 42, 255), width=4)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


@pytest.fixture
def pii_pdf_path(tmp_path: Path, sample_png_base64: str) -> Path:
    """Create a realistic 2-page PDF containing diverse Canadian/US PII and an embedded image."""
    pdf_path = tmp_path / "employee_record.pdf"
    doc = pymupdf.open()
    doc.set_metadata(
        {
            "title": "Confidential Record - Sarah Jenkins",
            "author": "Sarah Jenkins",
            "subject": "HR Onboarding",
            "keywords": "SIN, personal",
        }
    )

    p1 = doc.new_page(width=612, height=792)
    lines_p1 = [
        ("EMPLOYEE CONFIDENTIAL RECORD", 72, 68, 16),
        ("Full Name: Sarah Jenkins", 72, 110, 12),
        ("Email: sarah.jenkins@example.com", 72, 134, 12),
        ("Phone: (902) 555-0194", 72, 158, 12),
        ("Social Insurance Number: 046-454-286", 72, 182, 12),
        ("Address: 1455 Spring Garden Road, Apt 402, Halifax, NS B3J 1X9", 72, 206, 12),
        ("Student ID: A00451829", 72, 230, 12),
        ("Passport No: GA482910", 72, 254, 12),
        ("Date of Birth: 1994-08-22", 72, 278, 12),
        ("Notes: Public annual policy compliance verified for FY2026.", 72, 330, 11),
    ]
    for text, x, y, size in lines_p1:
        p1.insert_text((x, y), text, fontsize=size, fontname="helv", color=(0.07, 0.09, 0.14))

    # Embed a small raster image on page 1 for inline image editing tests
    raw_png = base64.b64decode(sample_png_base64.split(",", 1)[1])
    p1.insert_image(pymupdf.Rect(72, 420, 220, 470), stream=raw_png)

    p2 = doc.new_page(width=612, height=792)
    p2.insert_text(
        (72, 80),
        "Page 2 Summary: On March 15, Sarah Jenkins confirmed relocation to 780 Robie Street.",
        fontsize=12,
        fontname="helv",
    )
    p2.insert_text(
        (72, 112),
        "Emergency contact: Dr. Michael Carter at michael.carter@clinic.org or 416-555-8210.",
        fontsize=12,
        fontname="helv",
    )
    p2.insert_text(
        (72, 144),
        "Public Reference Code: POLICY-OPEN-2026.",
        fontsize=12,
        fontname="helv",
    )

    doc.save(str(pdf_path))
    doc.close()
    return pdf_path


@pytest.fixture
def second_pdf_path(tmp_path: Path) -> Path:
    pdf_path = tmp_path / "appendix.pdf"
    doc = pymupdf.open()
    for i in range(2):
        p = doc.new_page(width=612, height=792)
        p.insert_text((72, 90), f"Appendix Page {i + 1}", fontsize=15, fontname="helv")
    doc.save(str(pdf_path))
    doc.close()
    return pdf_path


@pytest.fixture
def api_client() -> TestClient:
    return TestClient(app)
