import logging
import os
from pathlib import Path

logger = logging.getLogger("document_summary_assistant")


def _load_dotenv() -> None:
    """Read a local `.env` into the process environment.

    Local development only. On Vercel the variables come from the platform and
    no `.env` is deployed, so this finds nothing and does nothing. Real
    environment variables always win — a stale `.env` must never override what
    the host actually set.
    """
    path = Path(__file__).resolve().parents[2] / ".env"
    try:
        raw = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return

    for line in raw.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_dotenv()


def _flag(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


class Settings:
    """Plain env-based settings (kept dependency-light for Vercel)."""

    groq_api_key: str = os.getenv("GROQ_API_KEY", "")
    groq_model: str = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")

    # Text extraction and OCR run in the browser, so the only payload that
    # reaches this service is extracted text.
    max_text_chars: int = 200_000
    min_text_chars: int = 40

    # Hard ceiling on the raw request body, enforced before parsing. Sits well
    # above max_text_chars so legitimate requests are never caught by it.
    max_body_bytes: int = int(os.getenv("MAX_BODY_BYTES", 1 * 1024 * 1024))

    rate_limit_requests: int = int(os.getenv("RATE_LIMIT_REQUESTS", 20))
    rate_limit_window_seconds: int = int(os.getenv("RATE_LIMIT_WINDOW_SECONDS", 60))

    # The SPA is served from the same origin in production, so cross-origin
    # access is not needed there. Dev runs through the Vite proxy, which is
    # server-to-server and also needs no CORS. Anything else is opt-in.
    cors_origins: list[str] = [
        o.strip()
        for o in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",")
        if o.strip()
    ]

    # Schema docs are useful locally and are noise-plus-surface in production.
    enable_docs: bool = _flag("ENABLE_DOCS", os.getenv("VERCEL") is None)


settings = Settings()

# Say so at boot rather than at the first failed request: a missing key is a
# setup problem, and finding out from a 502 mid-upload is a bad way to learn it.
if not settings.groq_api_key:
    logger.warning(
        "GROQ_API_KEY is not set. /api/summarize will answer 502 until it is. "
        "Set it in .env for local runs, or in the Vercel project settings."
    )
