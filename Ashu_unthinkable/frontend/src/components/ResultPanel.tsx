import { useCallback, useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Check, ChevronRight, Copy, Download, Lightbulb, Recycle } from "lucide-react";
import {
  formatElapsed,
  LENGTH_LABELS,
  SOURCE_LABELS,
  type SummaryLength,
  type SummaryResult,
} from "../api";
import { KeyPoints } from "./KeyPoints";

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="mono-meta rounded-[2px] border border-rule bg-sunk px-2 py-1 whitespace-nowrap">
      {children}
    </span>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mono-meta flex items-center gap-3 before:hidden after:h-px after:flex-1 after:bg-rule after:content-['']">
      <span>{children}</span>
    </h3>
  );
}

const ACTION_CLASS =
  "inline-flex items-center gap-1.5 rounded-[3px] border border-rule bg-panel px-2.5 py-1.5 text-xs font-medium transition-colors hover:border-ink/40 hover:bg-sunk";

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = useCallback(async () => {
    setFailed(false);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setFailed(true);
    }
  }, [text]);

  return (
    <>
      <button type="button" onClick={() => void copy()} className={ACTION_CLASS}>
        {copied ? (
          <Check className="size-3.5 text-accent" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" aria-hidden="true" />
        )}
        {copied ? "Copied" : "Copy summary"}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {copied ? "Summary copied to clipboard" : ""}
      </span>
      {failed && (
        <span className="mono-data">
          Copying was blocked — select the text instead.
        </span>
      )}
    </>
  );
}

/** `Quarterly report (final).pdf` becomes `Quarterly-report-final`. */
function sanitizeFilename(name: string): string {
  const base = name.replace(/\.[^./\\]+$/, "");
  const cleaned = base
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 80);
  return cleaned || "document";
}

function buildMarkdown(result: SummaryResult): string {
  const lines: string[] = [
    `# Summary of ${result.filename}`,
    "",
    `${SOURCE_LABELS[result.source]} · ${result.words.toLocaleString()} words${
      result.pages > 0
        ? ` · ${result.pages} ${result.pages === 1 ? "page" : "pages"}`
        : ""
    }`,
    "",
    result.summary.trim(),
    "",
  ];

  if (result.key_points.length > 0) {
    lines.push("## Key points", "");
    for (const point of result.key_points) lines.push(`- ${point}`);
    lines.push("");
  }

  if (result.suggestions.length > 0) {
    lines.push("## Suggestions", "");
    for (const suggestion of result.suggestions) lines.push(`- ${suggestion}`);
    lines.push("");
  }

  return lines.join("\n");
}

/**
 * Writes the Markdown out of an object URL. The URL is revoked on the next
 * task rather than immediately, so the click has already been handed to the
 * browser's download machinery by the time the blob goes away.
 */
function DownloadButton({ result }: { result: SummaryResult }) {
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(false), 2000);
    return () => window.clearTimeout(timer);
  }, [saved]);

  const filename = `${sanitizeFilename(result.filename)}-summary.md`;

  const download = useCallback(() => {
    const blob = new Blob([buildMarkdown(result)], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    setSaved(true);
  }, [filename, result]);

  return (
    <>
      <button
        type="button"
        onClick={download}
        title={filename}
        aria-label={`Download the summary as ${filename}`}
        className={ACTION_CLASS}
      >
        {saved ? (
          <Check className="size-3.5 text-accent" aria-hidden="true" />
        ) : (
          <Download className="size-3.5" aria-hidden="true" />
        )}
        {saved ? "Downloaded" : "Download .md"}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {saved ? `Saved as ${filename}` : ""}
      </span>
    </>
  );
}

interface ResultPanelProps {
  result: SummaryResult;
  runId: number;
  /** The length this summary was generated at. */
  length: SummaryLength;
  /** True when it was regenerated from retained text, with no second read. */
  reused: boolean;
}

export function ResultPanel({ result, runId, length, reused }: ResultPanelProps) {
  const reduceMotion = useReducedMotion();
  const paragraphs = result.summary
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  return (
    <motion.div
      key={runId}
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="space-y-9"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Chip>{SOURCE_LABELS[result.source]}</Chip>
        {result.pages > 0 && (
          <Chip>
            {result.pages} {result.pages === 1 ? "page" : "pages"}
          </Chip>
        )}
        <Chip>{result.words.toLocaleString()} words</Chip>
        <Chip>{LENGTH_LABELS[length]} length</Chip>
        <Chip>{formatElapsed(result.elapsed_ms)}</Chip>
        {reused && (
          <span className="mono-meta inline-flex items-center gap-1.5 rounded-[2px] border border-dashed border-ink/35 px-2 py-1 whitespace-nowrap text-ink">
            <Recycle className="size-3" strokeWidth={1.75} aria-hidden="true" />
            Reused extracted text
          </span>
        )}
      </div>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionLabel>Summary</SectionLabel>
          <div className="flex flex-wrap items-center gap-2">
            <CopyButton text={result.summary} />
            <DownloadButton result={result} />
          </div>
        </div>
        <div className="space-y-4">
          {paragraphs.map((paragraph, index) => (
            <p
              key={index}
              className="text-[0.9375rem] leading-[1.72] text-ink/90"
            >
              {paragraph}
            </p>
          ))}
        </div>
      </section>

      {result.key_points.length > 0 && (
        <section className="space-y-4">
          <SectionLabel>Key points</SectionLabel>
          <KeyPoints points={result.key_points} runId={runId} />
        </section>
      )}

      {result.suggestions.length > 0 && (
        <section className="space-y-4">
          <SectionLabel>Suggestions</SectionLabel>
          <ul className="space-y-3">
            {result.suggestions.map((suggestion, index) => (
              <li key={index} className="flex gap-3">
                <Lightbulb
                  className="mt-0.5 size-4 shrink-0 text-muted"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span className="text-[0.9375rem] leading-relaxed text-ink/90">
                  {suggestion}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {result.preview && (
        <details className="group border-t border-rule pt-4">
          <summary className="mono-meta flex cursor-pointer list-none items-center gap-1.5 transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
            <ChevronRight
              className="size-3.5 transition-transform duration-200 group-open:rotate-90"
              aria-hidden="true"
            />
            Extracted text
          </summary>
          <pre className="mt-3 max-h-72 overflow-auto rounded-[3px] border border-rule bg-sunk p-3.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted">
            {result.preview}
          </pre>
          <p className="mono-data mt-2">
            First {result.preview.length.toLocaleString()} of{" "}
            {result.chars.toLocaleString()} characters
          </p>
        </details>
      )}
    </motion.div>
  );
}
