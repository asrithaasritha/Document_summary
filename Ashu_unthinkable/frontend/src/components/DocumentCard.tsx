import { FileText, Image as ImageIcon, X } from "lucide-react";
import { formatBytes, isPdf } from "../api";

interface DocumentCardProps {
  file: File;
  scanning: boolean;
  onClear: () => void;
}

export function DocumentCard({ file, scanning, onClear }: DocumentCardProps) {
  const pdf = isPdf(file);
  const Icon = pdf ? FileText : ImageIcon;

  return (
    <div className="panel relative overflow-hidden">
      {scanning && (
        <span
          aria-hidden="true"
          className="dsa-scanline pointer-events-none absolute inset-x-0 top-0 h-px bg-[color:var(--c-highlight)] shadow-[0_0_10px_2px_color-mix(in_oklab,var(--c-highlight)_60%,transparent)]"
        />
      )}

      <div className="flex items-start gap-3 p-4">
        <span
          className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[3px] border border-rule bg-sunk text-muted"
          aria-hidden="true"
        >
          <Icon className="size-4" strokeWidth={1.5} />
        </span>

        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium" title={file.name}>
            {file.name}
          </p>
          <p className="mono-meta mt-1.5">
            {pdf ? "PDF" : "Image"} · {formatBytes(file.size)}
          </p>
        </div>

        <button
          type="button"
          onClick={onClear}
          aria-label={`Remove ${file.name}`}
          className="-m-1 shrink-0 rounded-[3px] p-1 text-muted transition-colors hover:bg-sunk hover:text-ink"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
