# Backend — Document Summary Assistant API

FastAPI service with two routes, both under `/api`. It does **not** handle
files: PDF parsing and OCR run in the browser, and only the extracted text is
posted here for summarization. That keeps the serverless bundle to four pure
Python dependencies and removes any per-page OCR cost.

## Run locally

```bash
python -m venv .venv
.venv/Scripts/activate        # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # set GROQ_API_KEY
uvicorn backend.app.main:app --reload --port 8000
```

Interactive docs at <http://localhost:8000/docs>.

## Routes

- `GET  /api/health` — model and extraction strategy in use
- `POST /api/summarize` — JSON `{ text, filename, source, pages, length }`
