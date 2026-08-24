import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# Pin the environment before anything imports the app. A developer's real .env
# would otherwise decide how these tests behave — a configured GROQ_API_KEY
# makes the "unconfigured" cases pass locally and fail in CI, or the reverse.
# The loader in config.py never overrides an existing variable, so setting them
# here is enough to neutralize whatever .env holds.
os.environ.update(
    {
        "GROQ_API_KEY": "",
        "GROQ_MODEL": "llama-3.3-70b-versatile",
        "CORS_ORIGINS": "http://localhost:5173",
        "MAX_BODY_BYTES": "1048576",
        "RATE_LIMIT_REQUESTS": "20",
        "RATE_LIMIT_WINDOW_SECONDS": "60",
        "ENABLE_DOCS": "true",
    }
)

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client():
    """A fresh app per test, so rate-limiter state never leaks between them."""
    for module in [m for m in list(sys.modules) if m.startswith("backend.")]:
        del sys.modules[module]
    from backend.app.main import app

    return TestClient(app, raise_server_exceptions=False)


@pytest.fixture
def fake_groq(monkeypatch):
    """Replaces the Groq call with a scripted reply.

    Returns a setter so a test can choose what the model 'returns' — including
    malformed output, which is the interesting case.
    """
    from backend.app.config import settings
    from backend.app.services import llm

    monkeypatch.setattr(settings, "groq_api_key", "test-key")

    state = {"content": None, "raise": None, "captured": None, "create": None}

    class _Message:
        def __init__(self, content):
            self.content = content

    class _Choice:
        def __init__(self, content):
            self.message = _Message(content)

    class _Completion:
        def __init__(self, content):
            self.choices = [_Choice(content)]

    class _Completions:
        def create(self, **kwargs):
            # A test can install its own `create` to script per-model behaviour
            # (a 404 on the first candidate, say); otherwise the canned reply.
            if state["create"] is not None:
                return state["create"](**kwargs)
            state["captured"] = kwargs
            if state["raise"] is not None:
                raise state["raise"]
            return _Completion(state["content"])

    class _Chat:
        completions = _Completions()

    class _FakeGroq:
        def __init__(self, api_key=None):
            self.chat = _Chat()

    monkeypatch.setattr(llm, "Groq", _FakeGroq)
    state["completion_factory"] = _Completion
    return state


VALID_REPLY = json.dumps(
    {
        "summary": "First paragraph.\n\nSecond paragraph.",
        "key_points": ["Point one", "Point two"],
        "suggestions": ["Add a summary section"],
    }
)


def payload(**overrides):
    body = {
        "text": "Quarterly revenue rose 14 percent year over year, driven by "
        "enterprise renewals across the EMEA region. Headcount grew from 210 "
        "to 244 people over the same period.",
        "filename": "q3.pdf",
        "source": "pdf_text",
        "pages": 4,
        "length": "medium",
    }
    body.update(overrides)
    return body
