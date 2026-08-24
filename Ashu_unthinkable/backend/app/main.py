import logging
import time

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool

from .config import settings
from .errors import AppError, register_exception_handlers
from .schemas import HealthResponse, SummarizeRequest, SummarizeResponse
from .security import (
    BodySizeLimitMiddleware,
    RateLimitMiddleware,
    SecurityHeadersMiddleware,
)
from .services.llm import summarize_text

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("document_summary_assistant")

app = FastAPI(
    title="Document Summary Assistant API",
    docs_url="/api/docs" if settings.enable_docs else None,
    redoc_url=None,
    openapi_url="/api/openapi.json" if settings.enable_docs else None,
)

# Starlette applies middleware outermost-last, so this list runs top-down:
# headers wrap everything (including rejections), then the size limit refuses
# oversized bodies before the rate limiter spends a slot on them.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
    max_age=600,
)
app.add_middleware(
    RateLimitMiddleware,
    max_requests=settings.rate_limit_requests,
    window_seconds=settings.rate_limit_window_seconds,
)
app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_body_bytes)
app.add_middleware(SecurityHeadersMiddleware)

register_exception_handlers(app)


@app.get("/api/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        model=settings.groq_model,
        extraction="client-side (pdf.js text layer, tesseract.js OCR)",
        configured=bool(settings.groq_api_key),
    )


@app.post("/api/summarize", response_model=SummarizeResponse)
async def summarize(payload: SummarizeRequest) -> SummarizeResponse:
    start = time.monotonic()

    text = payload.text.strip()
    if len(text) < settings.min_text_chars:
        raise AppError(
            422,
            "Not enough readable text to summarize. Try a clearer scan or a "
            "document with more content.",
        )

    text = text[: settings.max_text_chars]
    logger.info(
        "summarizing source=%s pages=%d chars=%d", payload.source, payload.pages, len(text)
    )

    result = await run_in_threadpool(summarize_text, text, payload.length)

    return SummarizeResponse(
        filename=payload.filename,
        source=payload.source,
        pages=payload.pages,
        words=len(text.split()),
        chars=len(text),
        elapsed_ms=int((time.monotonic() - start) * 1000),
        summary=result["summary"],
        key_points=result["key_points"],
        suggestions=result["suggestions"],
        preview=text[:1200],
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("backend.app.main:app", host="0.0.0.0", port=8000, reload=True)
