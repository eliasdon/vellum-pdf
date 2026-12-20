"""FastAPI application entrypoint and CLI sidecar runner for Vellum PDF Engine."""

from __future__ import annotations

import argparse
from contextlib import asynccontextmanager

import pymupdf
import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from vellum_engine import __version__
from vellum_engine.config import config
from vellum_engine.core.session import session_manager
from vellum_engine.routers import annotations, convert, documents, edit, ocr, pages, redaction


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    session_manager.close_all()


def create_app() -> FastAPI:
    app = FastAPI(
        title="Vellum PDF Engine",
        version=__version__,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://127.0.0.1:5173",
            "http://localhost:5173",
            "null",
            "file://",
        ],
        allow_origin_regex=r"^(http://127\.0\.0\.1:\d+|http://localhost:\d+|file://.*)$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health")
    def health() -> dict[str, object]:
        return {
            "status": "ok",
            "version": __version__,
            "pymupdf": pymupdf.__version__,
            "open_documents": len(session_manager.list_all()),
        }

    app.include_router(documents.router)
    app.include_router(pages.router)
    app.include_router(edit.router)
    app.include_router(annotations.router)
    app.include_router(redaction.router)
    app.include_router(ocr.router)
    app.include_router(convert.router)
    return app


app = create_app()


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the Vellum PDF local engine server.")
    parser.add_argument("--host", default=config.host)
    parser.add_argument("--port", type=int, default=config.port)
    parser.add_argument("--token", default=config.auth_token)
    args = parser.parse_args()

    config.host = args.host
    config.port = args.port
    config.auth_token = args.token

    uvicorn.run(
        app,
        host=config.host,
        port=config.port,
        log_level="warning",
        access_log=False,
    )


if __name__ == "__main__":
    main()
