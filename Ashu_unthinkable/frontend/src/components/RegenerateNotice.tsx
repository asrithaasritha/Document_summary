import { RefreshCw } from "lucide-react";
import { LENGTH_LABELS, type SummaryLength } from "../api";

interface RegenerateNoticeProps {
  /** The length now selected, which the shown result was not generated at. */
  length: SummaryLength;
  /** Characters of extracted text still held in memory. */
  chars: number;
  onRegenerate: () => void;
  disabled?: boolean;
}

/**
 * Offered when the length control moves away from the length the visible
 * result was generated at. The extracted text is still in memory, so the
 * document is not read a second time — which matters most after OCR, where a
 * re-read is the better part of a minute.
 */
export function RegenerateNotice({
  length,
  chars,
  onRegenerate,
  disabled = false,
}: RegenerateNoticeProps) {
  const label = LENGTH_LABELS[length].toLowerCase();

  return (
    <div className="space-y-3 rounded-[3px] border border-dashed border-ink/30 bg-sunk p-3.5">
      <p className="text-sm leading-relaxed">
        The extracted text is still in memory. Regenerate a {label} summary
        without reading the document again.
      </p>
      <button
        type="button"
        onClick={onRegenerate}
        disabled={disabled}
        className="inline-flex items-center gap-1.5 rounded-[3px] border border-rule bg-panel px-3 py-2 text-sm font-medium transition-colors hover:border-ink/40 hover:bg-panel/70 disabled:cursor-not-allowed disabled:opacity-55"
      >
        <RefreshCw className="size-3.5" aria-hidden="true" />
        Regenerate at {label}
      </button>
      <p className="mono-data">
        Reuses {chars.toLocaleString()} characters · no re-extraction
      </p>
    </div>
  );
}
