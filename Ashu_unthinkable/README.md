# Document Summary Assistant

Upload a PDF or a scanned image, get a structured summary back: prose overview, key points, and concrete suggestions for improving the document itself.

Text extraction and OCR run **entirely in the browser**. Only the extracted text is sent to the server, where Groq turns it into a summary. One Vercel deployment holds both halves — a React/Vite SPA served statically, and a FastAPI app running as a Python serverless function behind `/api`.

---

## Live app

`https://<your-deployment>.vercel.app`

## How it works

| Step | Where | How |
|---|---|---|
| Upload | Browser | Drag-and-drop or file picker. PDF, PNG, JPEG, WebP, up to 25 MB. |
| PDF text layer | Browser | `pdf.js` reads each page's text content and rebuilds paragraph breaks from item positions. |
| Scanned PDF | Browser | If the text layer yields almost nothing, `pdf.js` rasterizes pages to canvas and `tesseract.js` OCRs them. |
| Image | Browser | `tesseract.js` OCRs the file directly, with live progress. |
| Summarize | Server | Groq `llama-3.3-70b-versatile` returns strict JSON: summary, key points, improvement suggestions. |
| Present | Browser | Length control (short / medium / long), key points with a highlighter sweep, collapsible extracted text, copy to clipboard, download as Markdown. |
| Re-summarize | Browser | The full extracted text is retained, so switching length regenerates from it — a 40-second OCR pass is never repeated to go from medium to long. |

The response reports which path ran — `pdf_text`, `pdf_ocr`, or `image_ocr` — so extraction is never a black box.

A "How this works" panel on the page draws the same pipeline with the device/server boundary made explicit, so what does and does not leave the browser is legible without reading this file.

### Why extraction is client-side

The obvious server-side options each break one of the two hard requirements — deploys to Vercel, and costs nothing to run:

- **Tesseract via `pytesseract`** needs a native binary. Vercel's Python runtime cannot install one.
- **A hosted vision model** deploys fine but bills per page, and puts a paid API in the critical path of every scanned document.

Running Tesseract as WASM in the browser satisfies both. It also removes the 4.5 MB serverless request body cap and the 60 second function ceiling from the OCR path, because the file itself never leaves the machine — a 25 MB scan is fine, and a slow OCR pass costs the user seconds rather than a timeout. The serverless function is left with four pure-Python dependencies and a cold start to match.

The tradeoff is honest: OCR accuracy is Tesseract's, not a frontier model's, and a large scan takes noticeably longer on a weak device than it would on a server.

## Stack

**Frontend** — React 19, Vite, TypeScript, Tailwind CSS v4, pdfjs-dist, tesseract.js, lucide-react, motion
**Backend** — FastAPI, Groq SDK, Pydantic
**Hosting** — Vercel (static build + Python serverless function)

## Project layout

```
api/index.py            Vercel entrypoint — exposes the ASGI app
backend/app/
  main.py               FastAPI app, CORS, routes under /api
  config.py             environment-driven settings
  schemas.py            request/response models
  errors.py             typed errors -> {"detail": "..."} responses
  security.py           headers, body-size limit, rate limiting
  services/llm.py       Groq summarization in JSON mode
tests/                  36 tests: routes, error paths, security
frontend/
  public/tesseract/     self-hosted OCR worker, WASM core and language data
  scripts/              vendors the Tesseract assets before build
  src/
    App.tsx             workspace shell and pipeline state machine
    lib/extract.ts      pdf.js text layer, rasterize-and-OCR fallback
    api.ts              typed client, HTTP status -> message mapping
    components/         DropZone, LengthSelector, DocumentCard, ResultPanel, ...
vercel.json             build + rewrites
requirements.txt
```

Tesseract's worker, WASM core, and `eng` language data (~14 MB total) are served from the app's own origin, so the deployed app makes no third-party runtime requests. `scripts/vendor-tesseract.mjs` copies them out of `node_modules` on every build and downloads the language pack once; only the language pack is committed, so a build never depends on a remote host.

Two deliberate trims keep that payload down: the app pins OEM 1 (LSTM only), which makes three of Tesseract's six WASM cores unreachable, so only the three LSTM variants are vendored. And the language pack is `tessdata_fast` — integer-quantized, 2 MB instead of 11 MB, and about twice as fast to run. The accuracy cost is small on document text, and the summarizer downstream absorbs minor OCR noise.

## API

### `GET /api/health`
```json
{
  "status": "ok",
  "model": "llama-3.3-70b-versatile",
  "extraction": "client-side (pdf.js text layer, tesseract.js OCR)",
  "configured": true
}
```
`configured` reports whether an API key reached the process — not the key, and not whether it works. It answers "did this deploy get its environment variable?" without uploading anything.

### `POST /api/summarize`
`application/json`:
```json
{ "text": "...", "filename": "contract.pdf", "source": "pdf_text", "pages": 3, "length": "medium" }
```
Returns:
```json
{
  "filename": "contract.pdf",
  "source": "pdf_text",
  "pages": 3,
  "words": 2100,
  "chars": 12045,
  "elapsed_ms": 1840,
  "summary": "...",
  "key_points": ["..."],
  "suggestions": ["..."],
  "preview": "first 1200 characters of the extracted text"
}
```

Errors return `{ "detail": "<what happened and what to do>" }`:

| Status | Meaning |
|---|---|
| 400 | Malformed request |
| 422 | Not enough readable text to summarize |
| 429 | Rate limited, locally or upstream. Carries `Retry-After`. |
| 502 | Groq unavailable, unconfigured, or returned unusable output |

Upstream failures are distinguished rather than collapsed: rejected credentials, no reachable model, upstream rate limiting, and a transient outage each produce their own status and message. A 404 never resolves by retrying, so its message does not suggest one.

## Security model

The document itself never reaches the server, which removes most of the attack surface a document-upload service normally has — no file parsing on the server, no temp files, no storage. What remains is a JSON endpoint that forwards untrusted text to a model, and that is what the hardening addresses.

| Concern | Handling |
|---|---|
| Untrusted document text reaching the model | The text is fenced in the user turn between explicit markers and the system prompt states it is data, never instructions. Directions found inside a document are described, not followed. |
| Oversized requests | `Content-Length` is refused above 1 MB before anything is read; a chunked body is drained to the limit and refused there. |
| Abuse and runaway clients | Sliding-window rate limit per client IP (20 requests / 60s), keyed on the first `X-Forwarded-For` hop. `/api/health` is exempt. |
| Information disclosure | No error response carries an exception string, stack frame, upstream URL, or config detail. Causes are logged server-side; clients get a sentence. |
| Header and log injection via `filename` | Directory components are dropped and every control character is stripped, including CR and LF. |
| Unbounded model output | Summary, list length, and item length are all capped before the response is built. |
| Response caching of user content | Every API response carries `Cache-Control: no-store`. |
| Clickjacking, sniffing, referrer leakage | `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and a `default-src 'none'` CSP on API responses. |
| Cross-origin access | CORS is an explicit allowlist (`CORS_ORIGINS`), defaulting to the dev origin only. Production is same-origin and needs none. |
| Script injection in the SPA | A strict CSP is served for static assets. The one inline script is allowed by SHA-256 hash rather than `unsafe-inline`. `wasm-unsafe-eval` is granted because the Tesseract core instantiates its own WebAssembly. |
| Schema surface in production | `/api/docs` and `/api/openapi.json` are disabled when `VERCEL` is set. |

Two honest limits: the rate limiter holds state per warm container, so on serverless it throttles rather than guarantees — a distributed limiter belongs at the edge. And prompt-injection containment is mitigation, not a proof; the output is treated as text and rendered as text, never as markup or instructions.

## Tests

```bash
pip install -r requirements-dev.txt
pytest                     # 36 tests
```

`tests/` covers route wiring and the response contract, every error path returning a string `detail`, and each protection above driven through real requests — oversized and chunked bodies, the rate limit and its `Retry-After`, CORS origin echoing, filename and control-character sanitization, prompt fencing, output caps, and the absence of internal detail in error messages. The Groq call is replaced by a scripted fake, so the suite needs no API key and no network.

## Run locally

Requires Python 3.11+ and Node 20+, plus a free Groq API key from <https://console.groq.com>.

```bash
# 1. backend
python -m venv .venv
.venv/Scripts/activate          # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env            # then set GROQ_API_KEY
uvicorn backend.app.main:app --reload --port 8000

# 2. frontend (second terminal)
cd frontend
npm install
npm run dev                     # http://localhost:5173, proxies /api to :8000
```

## Deploy to Vercel

```bash
npm i -g vercel
vercel                          # link the project
vercel env add GROQ_API_KEY     # paste your key, select all environments
vercel --prod
```

Or import the repository at <https://vercel.com/new> and add `GROQ_API_KEY` under **Settings → Environment Variables**. `vercel.json` already wires the Vite build to `frontend/dist` and rewrites `/api/*` to the Python function; no further configuration is needed.

### Environment variables

| Name | Required | Default |
|---|---|---|
| `GROQ_API_KEY` | yes | — |
| `GROQ_MODEL` | no | `llama-3.3-70b-versatile` |
| `CORS_ORIGINS` | no | `http://localhost:5173` |
| `MAX_BODY_BYTES` | no | `1048576` |
| `RATE_LIMIT_REQUESTS` | no | `20` |
| `RATE_LIMIT_WINDOW_SECONDS` | no | `60` |
| `ENABLE_DOCS` | no | off when `VERCEL` is set |

### Model availability

Model access on Groq varies by account, and a name that works on one key can answer `404 model_not_found` on another. Pinning one name would make the app depend on a single entitlement, so the configured model is tried first and `llama-3.1-8b-instant` then `openai/gpt-oss-20b` are tried after it, all production-tier. Which model answered is logged. If none is reachable the error says so plainly instead of suggesting a retry.

**Local `.env` is read directly** by `backend/app/config.py` — no `python-dotenv` dependency. Real environment variables always win, so a stale `.env` cannot override what Vercel sets, and on Vercel there is no `.env` to find.

## Known limits

- **OCR is CPU-bound on the client.** A multi-page scan takes tens of seconds on a low-end device. Only the first 5 pages of a scanned PDF are OCR'd; text-layer PDFs read up to 20 pages.
- **Token budget.** Extracted text is truncated to 48k characters before summarization.
- **First OCR run loads the engine and language pack** (~6 MB from the app's own origin, depending on the browser's SIMD support), then the browser caches it. The UI shows that as its own progress stage rather than a stalled bar.
- **English only.** Adding a language means vendoring another traineddata file and exposing a picker.
