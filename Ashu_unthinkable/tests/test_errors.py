"""Every failure path answers with a string `detail` the UI can show."""

import pytest

from conftest import payload


def _detail(response):
    body = response.json()
    assert isinstance(body["detail"], str), "detail must be a string, not a list"
    assert body["detail"].strip()
    return body["detail"]


def test_thin_text_is_422(client):
    response = client.post("/api/summarize", json=payload(text="too short"))
    assert response.status_code == 422
    assert "readable text" in _detail(response)


def test_missing_field_is_400_with_a_string_detail(client):
    response = client.post("/api/summarize", json={})
    assert response.status_code == 400
    assert "text" in _detail(response)


def test_bad_enum_is_400(client):
    response = client.post("/api/summarize", json=payload(source="elsewhere"))
    assert response.status_code == 400
    _detail(response)


def test_negative_pages_rejected(client):
    response = client.post("/api/summarize", json=payload(pages=-1))
    assert response.status_code == 400


def test_unconfigured_key_is_502_without_naming_the_variable(client):
    response = client.post("/api/summarize", json=payload())
    assert response.status_code == 502
    detail = _detail(response)
    assert "GROQ_API_KEY" not in detail
    assert "not configured" in detail


@pytest.mark.parametrize(
    "reply",
    ["not json at all", '{"summary": ""}', '{"key_points": []}', '{"summary": 5}'],
)
def test_unusable_model_output_is_502(client, fake_groq, reply):
    fake_groq["content"] = reply
    response = client.post("/api/summarize", json=payload())
    assert response.status_code == 502
    _detail(response)


def test_upstream_failure_detail_hides_the_cause(client, fake_groq):
    fake_groq["raise"] = RuntimeError(
        "connection to https://api.groq.com failed with key sk-test-abcdef"
    )
    response = client.post("/api/summarize", json=payload())
    assert response.status_code == 502
    detail = _detail(response)
    assert "sk-test" not in detail
    assert "api.groq.com" not in detail
    assert "RuntimeError" not in detail


def test_unhandled_exception_detail_hides_the_cause(client, fake_groq, monkeypatch):
    from backend.app import main

    def boom(*args, **kwargs):
        raise ValueError("internal path /var/task/backend/app/main.py exploded")

    monkeypatch.setattr(main, "summarize_text", boom)
    response = client.post("/api/summarize", json=payload())
    assert response.status_code == 500
    detail = _detail(response)
    assert "/var/task" not in detail
    assert "ValueError" not in detail


def test_malformed_json_body_is_400_with_a_string_detail(client):
    response = client.post(
        "/api/summarize",
        content=b"{not json",
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 400
    _detail(response)


def test_empty_body_is_400(client):
    response = client.post(
        "/api/summarize", content=b"", headers={"Content-Type": "application/json"}
    )
    assert response.status_code == 400
    _detail(response)


def _groq_error(kind):
    """Builds a real Groq SDK exception, since the code branches on its type."""
    import httpx
    from groq import APIStatusError

    status = {"not_found": 404, "auth": 401, "rate_limit": 429}[kind]
    request = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    response = httpx.Response(status_code=status, request=request, json={"error": {}})
    cls = {
        "not_found": __import__("groq").NotFoundError,
        "auth": __import__("groq").AuthenticationError,
        "rate_limit": __import__("groq").RateLimitError,
    }[kind]
    assert issubclass(cls, APIStatusError)
    return cls("boom", response=response, body=None)


def test_missing_model_falls_back_to_another(client, fake_groq):
    """A 404 on the configured model must not fail the request outright."""
    from conftest import VALID_REPLY
    from backend.app.services import llm

    calls = []

    def create(**kwargs):
        calls.append(kwargs["model"])
        if kwargs["model"] == llm.settings.groq_model:
            raise _groq_error("not_found")
        fake_groq["captured"] = kwargs
        return fake_groq["completion_factory"](VALID_REPLY)

    fake_groq["create"] = create
    response = client.post("/api/summarize", json=payload())

    assert response.status_code == 200
    assert calls[0] == llm.settings.groq_model
    assert calls[1] == llm.FALLBACK_MODELS[0]


def test_no_available_model_says_so_instead_of_suggesting_a_retry(client, fake_groq):
    def create(**kwargs):
        raise _groq_error("not_found")

    fake_groq["create"] = create
    response = client.post("/api/summarize", json=payload())

    assert response.status_code == 502
    detail = _detail(response)
    assert "No summarization model is available" in detail
    # A 404 never heals on its own, so the message must not promise otherwise.
    assert "Try again in a moment" not in detail


def test_rejected_credentials_are_502_without_naming_the_key(client, fake_groq):
    def create(**kwargs):
        raise _groq_error("auth")

    fake_groq["create"] = create
    response = client.post("/api/summarize", json=payload())
    assert response.status_code == 502
    detail = _detail(response)
    assert "credentials" in detail
    assert "GROQ_API_KEY" not in detail


def test_upstream_rate_limit_surfaces_as_429(client, fake_groq):
    def create(**kwargs):
        raise _groq_error("rate_limit")

    fake_groq["create"] = create
    response = client.post("/api/summarize", json=payload())
    assert response.status_code == 429
    assert "busy" in _detail(response)
