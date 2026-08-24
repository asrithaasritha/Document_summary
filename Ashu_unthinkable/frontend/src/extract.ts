/**
 * Client-side text extraction.
 *
 * Everything here runs in the browser: pdf.js reads the text layer, and when a
 * PDF turns out to be a scan (or the file is an image) tesseract.js does OCR.
 * Only the resulting text is ever sent to the server.
 *
 * Both libraries run in their own workers, and their assets are served from
 * this origin — see scripts/vendor-tesseract.mjs.
 */

import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { createWorker, type Worker as TesseractWorker } from "tesseract.js";
import { isPdf, type SourceKind } from "./api";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** Pages read for their text layer. Beyond this the summary gains nothing. */
const MAX_TEXT_PAGES = 20;
/** Pages rasterized for OCR. OCR is slow; this keeps the wait bounded. */
const MAX_OCR_PAGES = 5;
/** Below this much text, a PDF is treated as a scan rather than a text PDF. */
const SCAN_THRESHOLD_CHARS = 100;
const RASTER_SCALE = 2.0;

export type ExtractStage = "reading" | "extracting" | "ocr";

export interface ExtractProgress {
  stage: ExtractStage;
  /** 1-based page being worked on, when the stage is per-page. */
  page?: number;
  totalPages?: number;
  /** 0..1, only meaningful for the OCR stage. */
  percent?: number;
  /** Overrides the page label, e.g. while the OCR engine is still loading. */
  detail?: string;
}

export interface Extraction {
  text: string;
  source: SourceKind;
  pages: number;
}

export class ExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExtractionError";
  }
}

const NO_TEXT_MESSAGE =
  "No text could be read from this document. Try a clearer scan.";

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Extraction cancelled", "AbortError");
  }
}

// --- PDF text layer ---------------------------------------------------------

interface PositionedItem {
  str: string;
  width?: number;
  transform: number[];
}

function isPositionedItem(item: unknown): item is PositionedItem {
  return (
    typeof item === "object" &&
    item !== null &&
    typeof (item as PositionedItem).str === "string" &&
    Array.isArray((item as PositionedItem).transform)
  );
}

/**
 * Joins a page's text runs back into prose. pdf.js hands back positioned
 * fragments with no structure, so line and paragraph breaks are reconstructed
 * from the geometry: a large drop in y is a paragraph, a small one is a line
 * break, and a horizontal gap on the same line is a space.
 */
async function readPageText(page: PDFPageProxy): Promise<string> {
  const content = await page.getTextContent();
  let text = "";
  let lastY: number | null = null;
  let lastEndX: number | null = null;

  for (const item of content.items) {
    if (!isPositionedItem(item)) continue;
    const x = item.transform[4];
    const y = item.transform[5];

    if (lastY !== null) {
      const dy = lastY - y;
      if (dy > 14) {
        text += "\n\n";
      } else if (Math.abs(dy) > 2) {
        text += "\n";
      } else if (lastEndX !== null && x - lastEndX > 1) {
        text += " ";
      }
    }

    text += item.str;
    lastY = y;
    lastEndX = x + (item.width ?? 0);
  }

  return text;
}

// --- Rasterizing for OCR ----------------------------------------------------

async function renderPageToCanvas(page: PDFPageProxy): Promise<HTMLCanvasElement> {
  const viewport = page.getViewport({ scale: RASTER_SCALE });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);

  const context = canvas.getContext("2d");
  if (!context) {
    throw new ExtractionError(
      "This browser wouldn't provide a canvas to render the page onto.",
    );
  }
  // A white ground matters: OCR on a transparent background reads as noise.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvas, canvasContext: context, viewport }).promise;
  return canvas;
}

// --- OCR --------------------------------------------------------------------

/** Created only when OCR is actually needed, and terminated as soon as it is done. */
async function withOcrWorker<T>(
  onLog: (status: string, fraction: number) => void,
  run: (worker: TesseractWorker) => Promise<T>,
): Promise<T> {
  let worker: TesseractWorker | null = null;
  try {
    worker = await createWorker("eng", 1, {
      workerPath: "/tesseract/worker.min.js",
      corePath: "/tesseract/core",
      langPath: "/tesseract/lang",
      gzip: true,
      logger: (message) => {
        if (
          typeof message.status === "string" &&
          typeof message.progress === "number"
        ) {
          onLog(message.status, message.progress);
        }
      },
    });
    return await run(worker);
  } finally {
    // Terminate even on abort, so a cancelled run leaves no worker behind.
    await worker?.terminate().catch(() => undefined);
  }
}

const RECOGNIZING = "recognizing text";

function humanizeStatus(status: string): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

async function ocrImages(
  images: (HTMLCanvasElement | File)[],
  onProgress: (progress: ExtractProgress) => void,
  signal?: AbortSignal,
): Promise<string> {
  const total = images.length;
  let pageProgress = 0;
  let index = 0;
  // The engine and the language pack are fetched on first use (~17 MB), which
  // is a real wait — report it rather than sitting at "page 1 of 1, 0%".
  let loading: string | null = "Starting the OCR engine";
  let loadProgress = 0;

  const report = () =>
    onProgress(
      loading
        ? { stage: "ocr", detail: loading, percent: loadProgress }
        : {
            stage: "ocr",
            page: Math.min(index + 1, total),
            totalPages: total,
            percent: (index + pageProgress) / total,
          },
    );

  report();

  return withOcrWorker(
    (status, fraction) => {
      if (status === RECOGNIZING) {
        loading = null;
        pageProgress = fraction;
      } else {
        loading = humanizeStatus(status);
        loadProgress = fraction;
      }
      report();
    },
    async (worker) => {
      const pages: string[] = [];
      for (; index < total; index += 1) {
        throwIfAborted(signal);
        loading = null;
        pageProgress = 0;
        report();
        const { data } = await worker.recognize(images[index]);
        pages.push(data.text);
        pageProgress = 1;
        report();
      }
      return pages.join("\n\n");
    },
  );
}

// --- Entry point ------------------------------------------------------------

async function extractPdf(
  file: File,
  onProgress: (progress: ExtractProgress) => void,
  signal?: AbortSignal,
): Promise<Extraction> {
  onProgress({ stage: "reading" });
  const data = await file.arrayBuffer();
  throwIfAborted(signal);

  // The loading task owns the pdf.js worker; destroying it is what frees it.
  const loadingTask = pdfjs.getDocument({ data });
  let doc: PDFDocumentProxy;
  try {
    doc = await loadingTask.promise;
  } catch (error) {
    await loadingTask.destroy().catch(() => undefined);
    throw new ExtractionError(describePdfFailure(error));
  }

  try {
    const textPages = Math.min(doc.numPages, MAX_TEXT_PAGES);
    const chunks: string[] = [];

    for (let n = 1; n <= textPages; n += 1) {
      throwIfAborted(signal);
      onProgress({ stage: "extracting", page: n, totalPages: textPages });
      const page = await doc.getPage(n);
      try {
        chunks.push(await readPageText(page));
      } finally {
        page.cleanup();
      }
    }

    const text = chunks.join("\n\n").trim();
    if (text.length >= SCAN_THRESHOLD_CHARS) {
      return { text, source: "pdf_text", pages: doc.numPages };
    }

    // Too little text to be a real text layer — treat it as a scan.
    const ocrPages = Math.min(doc.numPages, MAX_OCR_PAGES);
    const canvases: HTMLCanvasElement[] = [];
    for (let n = 1; n <= ocrPages; n += 1) {
      throwIfAborted(signal);
      onProgress({ stage: "extracting", page: n, totalPages: ocrPages });
      const page = await doc.getPage(n);
      try {
        canvases.push(await renderPageToCanvas(page));
      } finally {
        page.cleanup();
      }
    }

    const ocrText = (await ocrImages(canvases, onProgress, signal)).trim();
    if (!ocrText) {
      throw new ExtractionError(NO_TEXT_MESSAGE);
    }
    return { text: ocrText, source: "pdf_ocr", pages: doc.numPages };
  } finally {
    await loadingTask.destroy().catch(() => undefined);
  }
}

function describePdfFailure(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "PasswordException") {
    return "This PDF is password protected. Remove the password and try again.";
  }
  if (name === "InvalidPDFException") {
    return "This file couldn't be opened as a PDF. It may be corrupt — try re-exporting it.";
  }
  return "This PDF couldn't be read. Try re-exporting it, or upload a different file.";
}

async function extractImage(
  file: File,
  onProgress: (progress: ExtractProgress) => void,
  signal?: AbortSignal,
): Promise<Extraction> {
  onProgress({ stage: "reading" });
  throwIfAborted(signal);

  const text = (await ocrImages([file], onProgress, signal)).trim();
  if (!text) {
    throw new ExtractionError(NO_TEXT_MESSAGE);
  }
  return { text, source: "image_ocr", pages: 0 };
}

export async function extractDocument(
  file: File,
  onProgress: (progress: ExtractProgress) => void,
  signal?: AbortSignal,
): Promise<Extraction> {
  return isPdf(file)
    ? extractPdf(file, onProgress, signal)
    : extractImage(file, onProgress, signal);
}
