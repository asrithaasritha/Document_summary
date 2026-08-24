# Approach

The brief names Tesseract, and the deployment target is a free Vercel project.
Those constraints fight: `pytesseract` needs a native binary Vercel's Python
runtime cannot install, and a hosted vision model deploys cleanly but bills per
page.

So extraction moved to the browser. `pdf.js` reads a PDF's text layer and
rebuilds paragraph breaks from item positions; if a document returns almost no
characters it is a scan, so the pages are rasterized to canvas and run through
`tesseract.js`, the real Tesseract compiled to WASM. Images take the same path.
The worker, WASM core, and language data are served from the app's own origin,
so the deployed app makes no third-party runtime requests.

That leaves the server doing one job: turning text into a summary. It asks Groq
for a strict JSON object — summary, key points, document improvement
suggestions — with targets driven by the length control, and defensive parsing
so a malformed reply becomes a clean 502.

The payoff is structural. The file never leaves the machine, so the 4.5 MB
serverless body cap and the 60 second function ceiling stop applying to OCR,
uploads go to 25 MB, and the function ships four pure-Python dependencies.
