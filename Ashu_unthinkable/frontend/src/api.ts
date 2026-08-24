/**
 * Typed client for the summarization endpoint.
 *
 * Text extraction happens in the browser (see extract.ts) — the server only
 * ever receives the extracted text, never the file. It answers every non-2xx
 * with `{ "detail": string }`; that string is written for humans, so it is
 * surfaced verbatim. Anything that never reached the server (offline, DNS,
 * abort) is described here instead.
 */

export type SummaryLength = "short" | "medium" | "long";

export type SourceKind = "pdf_text" | "pdf_ocr" | "image_ocr";

export interface SummaryResult {
  filename: string;
  source: SourceKind;
  pages: number;
  words: number;
  chars: number;
  elapsed_ms: number;
  summary: string;
  key_points: string[];
  suggestions: string[];
  preview: string;
}

/** Nothing is uploaded, so the ceiling is about what the browser can chew through. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export const ACCEPTED_MIME_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export const ACCEPT_ATTRIBUTE = ".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp";

const EXTENSION_TO_MIME: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

export const OVERSIZE_MESSAGE =
  "File is over the 25 MB limit. Try a smaller scan or split the PDF.";

const WRONG_TYPE_MESSAGE =
  "That file type isn't supported. Upload a PDF, PNG, JPEG, or WebP.";

export class ApiError extends Error {
  readonly status: number;
  /** Only set for 429, from the `Retry-After` header. Seconds to wait. */
  readonly retryAfterSeconds?: number;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Best-effort MIME resolution: some drops arrive with an empty `type`. */
export function resolveMimeType(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_TO_MIME[ext] ?? "";
}

export function isPdf(file: File): boolean {
  return resolveMimeType(file) === "application/pdf";
}

/** Returns a human-readable problem, or `null` when the file is fine to send. */
export function validateFile(file: File): string | null {
  const mime = resolveMimeType(file);
  if (!(ACCEPTED_MIME_TYPES as readonly string[]).includes(mime)) {
    return WRONG_TYPE_MESSAGE;
  }
  if (file.size > MAX_FILE_BYTES) {
    return OVERSIZE_MESSAGE;
  }
  if (file.size === 0) {
    return "That file is empty. Pick a document with something on the page.";
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const STATUS_FALLBACKS: Readonly<Record<number, string>> = {
  400: "The summarizer rejected that request. Try again with a different document.",
  413: "That document produced more text than the summarizer accepts. Try a shorter one.",
  422: "There wasn't enough readable text to summarize. A sharper scan usually fixes it.",
  429: "Too many requests from this address. Wait a moment, then try again.",
  502: "The summarization service didn't answer. Wait a moment and try again.",
};

/** One hour is far longer than this API ever asks for; treat more as bogus. */
const MAX_RETRY_AFTER_SECONDS = 3600;

/**
 * `Retry-After` in the delay-seconds form the API sends. An HTTP-date is legal
 * per the spec but never sent here, so anything unparseable is dropped rather
 * than guessed at — the notice then simply offers an immediate retry.
 */
function readRetryAfter(response: Response): number | undefined {
  const raw = response.headers.get("retry-after");
  if (!raw) return undefined;
  const seconds = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
  return Math.min(seconds, MAX_RETRY_AFTER_SECONDS);
}

async function readErrorDetail(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (isRecord(body) && typeof body.detail === "string" && body.detail.trim()) {
      return body.detail;
    }
  } catch {
    /* body was empty or not JSON; fall through to the status fallback */
  }
  return (
    STATUS_FALLBACKS[response.status] ??
    `The server returned an unexpected error (${response.status}).`
  );
}

function isSummaryResult(value: unknown): value is SummaryResult {
  return (
    isRecord(value) &&
    typeof value.summary === "string" &&
    Array.isArray(value.key_points) &&
    Array.isArray(value.suggestions)
  );
}

export interface SummarizeRequest {
  text: string;
  filename: string;
  source: SourceKind;
  pages: number;
  length: SummaryLength;
}

export async function summarizeText(
  request: SummarizeRequest,
  signal?: AbortSignal,
): Promise<SummaryResult> {
  let response: Response;
  try {
    response = await fetch("/api/summarize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(
      "Couldn't reach the server. Check your connection and try again.",
      0,
    );
  }

  if (!response.ok) {
    throw new ApiError(
      await readErrorDetail(response),
      response.status,
      readRetryAfter(response),
    );
  }

  const data: unknown = await response.json();
  if (!isSummaryResult(data)) {
    throw new ApiError(
      "The server sent back a response this page couldn't read.",
      response.status,
    );
  }
  return data;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatElapsed(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export const SOURCE_LABELS: Readonly<Record<SourceKind, string>> = {
  pdf_text: "PDF text layer",
  pdf_ocr: "Scanned PDF · OCR",
  image_ocr: "Image · OCR",
};

export const LENGTH_LABELS: Readonly<Record<SummaryLength, string>> = {
  short: "Short",
  medium: "Medium",
  long: "Long",
};
