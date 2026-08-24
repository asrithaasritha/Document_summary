"""Route wiring and the request/response contract the frontend codes against."""

from conftest import VALID_REPLY, payload


def test_health_is_wired(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["model"]
    assert body["extraction"]


def test_only_the_two_api_routes_exist(client):
    from backend.app.main import app

    api_routes = {
        (r.path, method)
        for r in app.routes
        if getattr(r, "path", "").startswith("/api")
        and getattr(r, "path", "") not in ("/api/docs", "/api/openapi.json")
        for method in getattr(r, "methods", set()) - {"HEAD", "OPTIONS"}
    }
    assert api_routes == {("/api/health", "GET"), ("/api/summarize", "POST")}


def test_unknown_route_is_404(client):
    assert client.get("/api/nope").status_code == 404


def test_wrong_method_is_405(client):
    assert client.get("/api/summarize").status_code == 405


def test_summarize_returns_the_full_contract(client, fake_groq):
    fake_groq["content"] = VALID_REPLY
    response = client.post("/api/summarize", json=payload())

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {
        "filename", "source", "pages", "words", "chars", "elapsed_ms",
        "summary", "key_points", "suggestions", "preview",
    }
    assert body["filename"] == "q3.pdf"
    assert body["source"] == "pdf_text"
    assert body["pages"] == 4
    assert body["key_points"] == ["Point one", "Point two"]
    assert body["suggestions"] == ["Add a summary section"]
    assert body["words"] == len(payload()["text"].split())
    assert body["preview"].startswith("Quarterly revenue")


def test_length_choice_reaches_the_model(client, fake_groq):
    fake_groq["content"] = VALID_REPLY
    client.post("/api/summarize", json=payload(length="long"))
    system_prompt = fake_groq["captured"]["messages"][0]["content"]
    assert "450-600 words" in system_prompt


def test_each_source_kind_round_trips(client, fake_groq):
    fake_groq["content"] = VALID_REPLY
    for source in ("pdf_text", "pdf_ocr", "image_ocr"):
        response = client.post("/api/summarize", json=payload(source=source))
        assert response.status_code == 200
        assert response.json()["source"] == source


def test_health_reports_whether_a_key_is_configured(client, monkeypatch):
    assert client.get("/api/health").json()["configured"] is False

    from backend.app.config import settings

    monkeypatch.setattr(settings, "groq_api_key", "gsk_test")
    body = client.get("/api/health").json()
    assert body["configured"] is True
    # The value itself must never appear.
    assert "gsk_test" not in str(body)
