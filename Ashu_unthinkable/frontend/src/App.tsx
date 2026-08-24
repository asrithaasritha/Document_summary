import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, ScanLine, Sparkles } from "lucide-react";
import {
  ApiError,
  summarizeText,
  validateFile,
  type SourceKind,
  type SummaryLength,
  type SummaryResult,
} from "./api";
// Type-only: pdf.js and tesseract.js weigh ~600 kB and are pulled in on demand
// by the dynamic import inside run(), so the first paint stays light.
import type { ExtractProgress } from "./extract";
import { DropZone } from "./components/DropZone";
import { DocumentCard } from "./components/DocumentCard";
import { ErrorNotice } from "./components/ErrorNotice";
import { HowItWorks } from "./components/HowItWorks";
import { LengthSelector } from "./components/LengthSelector";
import { RegenerateNotice } from "./components/RegenerateNotice";
import { ResultPanel } from "./components/ResultPanel";
import { ResultSkeleton } from "./components/Skeletons";
import { StageProgress, type StageState } from "./components/StageProgress";
import { ThemeToggle } from "./components/ThemeToggle";

type Phase = "idle" | "working" | "done";

interface ErrorState {
  /** Bumped per failure so the notice remounts and restarts its countdown. */
  id: number;
  message: string;
  retryable: boolean;
  retryAfterSeconds?: number;
}

/**
 * The full extracted text, kept after a run so that changing the summary
 * length can re-send it instead of re-reading — or worse, re-OCRing — the
 * file. The server only ever returns a 1200-character preview, so this is the
 * only copy of the whole text once extraction is over.
 */
interface Retained {
  text: string;
  source: SourceKind;
  pages: number;
  filename: string;
}

const IDLE_STAGE: StageState = {
  label: "Choose a document to begin.",
  percent: null,
};
const READY_STAGE: StageState = {
  label: "Ready when you are.",
  percent: null,
};

/**
 * Errors whose text was written for the reader: server `detail` strings and
 * extraction failures. Anything else gets a generic line.
 */
function isReportable(error: unknown): error is Error {
  return (
    error instanceof ApiError ||
    (error instanceof Error && error.name === "ExtractionError")
  );
}

function describeFailure(caught: unknown, id: number): ErrorState {
  return {
    id,
    message: isReportable(caught)
      ? caught.message
      : "Something went wrong while reading that document. Try again.",
    retryable: true,
    retryAfterSeconds:
      caught instanceof ApiError ? caught.retryAfterSeconds : undefined,
  };
}

/** Turns an extraction event into the line the interface shows. */
function describe(progress: ExtractProgress): StageState {
  switch (progress.stage) {
    case "reading":
      return { label: "Reading file", percent: null };
    case "extracting":
      return {
        label:
          progress.page && progress.totalPages
            ? `Extracting text — page ${progress.page} of ${progress.totalPages}`
            : "Extracting text",
        percent: null,
      };
    case "ocr":
      return {
        label:
          progress.detail ??
          (progress.page && progress.totalPages && progress.totalPages > 1
            ? `Running OCR — page ${progress.page} of ${progress.totalPages}`
            : "Running OCR"),
        percent: progress.percent ?? null,
      };
  }
}

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [length, setLength] = useState<SummaryLength>("medium");
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<SummaryResult | null>(null);
  const [resultLength, setResultLength] = useState<SummaryLength>("medium");
  const [reused, setReused] = useState(false);
  const [retained, setRetained] = useState<Retained | null>(null);
  const [error, setError] = useState<ErrorState | null>(null);
  const [stage, setStage] = useState<StageState>(IDLE_STAGE);
  const [runId, setRunId] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const errorSeq = useRef(0);
  const working = phase === "working";

  // The length control moved away from the length on screen, and the text that
  // produced it is still here — so the cheap path is available.
  const canRegenerate =
    phase === "done" && result !== null && retained !== null && length !== resultLength;

  useEffect(() => () => abortRef.current?.abort(), []);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const fail = useCallback((caught: unknown) => {
    errorSeq.current += 1;
    setError(describeFailure(caught, errorSeq.current));
  }, []);

  const selectFile = useCallback(
    (next: File) => {
      cancel();
      const problem = validateFile(next);
      setResult(null);
      setRetained(null);
      setReused(false);
      setPhase("idle");
      if (problem) {
        setFile(null);
        setStage(IDLE_STAGE);
        errorSeq.current += 1;
        setError({ id: errorSeq.current, message: problem, retryable: false });
        return;
      }
      setError(null);
      setFile(next);
      setStage(READY_STAGE);
    },
    [cancel],
  );

  const clearFile = useCallback(() => {
    cancel();
    setFile(null);
    setResult(null);
    setRetained(null);
    setReused(false);
    setError(null);
    setPhase("idle");
    setStage(IDLE_STAGE);
  }, [cancel]);

  const run = useCallback(async () => {
    if (!file) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setResult(null);
    setRetained(null);
    setReused(false);
    setPhase("working");
    setStage({ label: "Reading file", percent: null });

    try {
      const { extractDocument } = await import("./extract");
      const extraction = await extractDocument(
        file,
        (progress) => {
          if (!controller.signal.aborted) setStage(describe(progress));
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;

      const held: Retained = {
        text: extraction.text,
        source: extraction.source,
        pages: extraction.pages,
        filename: file.name,
      };
      setRetained(held);

      setStage({ label: "Summarizing", percent: null });
      const data = await summarizeText({ ...held, length }, controller.signal);
      if (controller.signal.aborted) return;

      setResult(data);
      setResultLength(length);
      setReused(false);
      setRunId((id) => id + 1);
      setPhase("done");
      setStage(READY_STAGE);
    } catch (caught) {
      if (controller.signal.aborted) return;
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      setPhase("idle");
      setStage(READY_STAGE);
      fail(caught);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [fail, file, length]);

  /** Second and later summaries of the same document: text only, no re-read. */
  const regenerate = useCallback(async () => {
    if (!retained) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setPhase("working");
    setStage({ label: "Summarizing from retained text", percent: null });

    try {
      const data = await summarizeText(
        { ...retained, length },
        controller.signal,
      );
      if (controller.signal.aborted) return;

      setResult(data);
      setResultLength(length);
      setReused(true);
      setRunId((id) => id + 1);
      setPhase("done");
      setStage(READY_STAGE);
    } catch (caught) {
      if (controller.signal.aborted) return;
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      // The previous result was never cleared, so it comes back on screen.
      setPhase("done");
      setStage(READY_STAGE);
      fail(caught);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [fail, length, retained]);

  /**
   * Retrying after a failed summarize should not repeat the extraction — if
   * text was already pulled out of this file, that is what gets resent.
   */
  const retry = useCallback(() => {
    if (retained) {
      void regenerate();
      return;
    }
    void run();
  }, [regenerate, retained, run]);

  /** Cancel abandons the run in flight without discarding the document. */
  const stopWork = useCallback(() => {
    cancel();
    setPhase(result ? "done" : "idle");
    setStage(file ? READY_STAGE : IDLE_STAGE);
  }, [cancel, file, result]);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-rule">
        <div className="mx-auto w-full max-w-[86rem] px-5 py-8 sm:px-8 sm:py-12">
          <div className="flex items-start justify-between gap-4 sm:gap-6">
            <div className="max-w-2xl">
              <p className="mono-meta mb-4 flex items-center gap-2">
                <ScanLine className="size-3.5" aria-hidden="true" />
                Document summary assistant
              </p>
              <h1 className="font-display text-display font-medium tracking-[-0.03em]">
                Read the whole thing,
                <br />
                in a fraction of it.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-muted">
                Drop in a PDF or a photo of a printed page. It pulls the text
                out &mdash; text layer or OCR &mdash; then returns a summary,
                the points worth keeping, and where the document could be
                clearer.
              </p>
            </div>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[86rem] flex-1 px-5 py-8 sm:px-8 sm:py-10">
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-12">
          <div className="space-y-6 lg:sticky lg:top-8">
            {file ? (
              <DocumentCard file={file} scanning={working} onClear={clearFile} />
            ) : (
              <DropZone onFile={selectFile} disabled={working} />
            )}

            <p className="text-xs leading-relaxed text-muted">
              Text extraction and OCR run entirely in this browser. Only the
              extracted text is sent for summarizing &mdash; the file itself
              never leaves your device.{" "}
              <a
                href="#how-it-works"
                className="font-medium text-ink underline decoration-rule underline-offset-4 transition-colors hover:decoration-ink"
              >
                How this works
              </a>
            </p>

            <LengthSelector
              value={length}
              onChange={setLength}
              disabled={working}
            />

            {canRegenerate && retained && (
              <RegenerateNotice
                length={length}
                chars={retained.text.length}
                onRegenerate={() => void regenerate()}
                disabled={working}
              />
            )}

            <div className="space-y-3">
              <button
                type="button"
                onClick={() => void run()}
                disabled={!file || working}
                className="flex w-full items-center justify-center gap-2 rounded-[3px] bg-accent px-4 py-3 text-sm font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-rule disabled:text-muted"
              >
                {working ? (
                  <>
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                    Working&hellip;
                  </>
                ) : (
                  <>
                    <Sparkles className="size-4" aria-hidden="true" />
                    {result ? "Read the document again" : "Summarize document"}
                  </>
                )}
              </button>

              <StageProgress stage={stage} />

              {working && (
                <button
                  type="button"
                  onClick={stopWork}
                  className="text-xs font-medium text-muted underline decoration-rule underline-offset-4 transition-colors hover:text-ink"
                >
                  Cancel
                </button>
              )}
            </div>

            {error && (
              <ErrorNotice
                key={error.id}
                message={error.message}
                retryAfterSeconds={error.retryAfterSeconds}
                onRetry={error.retryable && file ? retry : undefined}
              />
            )}
          </div>

          <div className="min-w-0">
            {working ? (
              <ResultSkeleton />
            ) : result ? (
              <ResultPanel
                result={result}
                runId={runId}
                length={resultLength}
                reused={reused}
              />
            ) : (
              <div className="flex min-h-56 flex-col justify-center gap-3 border-t border-rule py-10 lg:border-t-0 lg:border-l lg:pl-10">
                <p className="mono-meta">Results</p>
                <p className="max-w-sm text-sm leading-relaxed text-muted">
                  The summary, key points, and suggestions land here once a
                  document has been read.
                </p>
              </div>
            )}
          </div>
        </div>
      </main>

      <HowItWorks />

      <footer className="border-t border-rule">
        <div className="mx-auto w-full max-w-[86rem] px-5 py-5 sm:px-8">
          <p className="mono-meta">
            pdf.js text layer &middot; Tesseract OCR in-browser &middot; 25 MB
            per file
          </p>
        </div>
      </footer>
    </div>
  );
}
