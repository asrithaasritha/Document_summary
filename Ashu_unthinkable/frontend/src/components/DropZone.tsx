import { useCallback, useRef, useState } from "react";
import { ScanLine } from "lucide-react";
import { ACCEPT_ATTRIBUTE } from "../api";

interface DropZoneProps {
  onFile: (file: File) => void;
  disabled?: boolean;
}

/** L-shaped registration mark; slides outward while a file is over the bed. */
function CornerMark({
  corner,
  active,
}: {
  corner: "tl" | "tr" | "bl" | "br";
  active: boolean;
}) {
  const edges = {
    tl: "top-3 left-3 border-t-2 border-l-2",
    tr: "top-3 right-3 border-t-2 border-r-2",
    bl: "bottom-3 left-3 border-b-2 border-l-2",
    br: "bottom-3 right-3 border-b-2 border-r-2",
  } as const;

  const shift = {
    tl: "-translate-x-1.5 -translate-y-1.5",
    tr: "translate-x-1.5 -translate-y-1.5",
    bl: "-translate-x-1.5 translate-y-1.5",
    br: "translate-x-1.5 translate-y-1.5",
  } as const;

  return (
    <span
      aria-hidden="true"
      className={[
        "pointer-events-none absolute size-5 transition-all duration-200 ease-out",
        edges[corner],
        active
          ? `${shift[corner]} border-[color:var(--c-highlight)] size-7`
          : "border-rule",
      ].join(" ")}
    />
  );
}

export function DropZone({ onFile, disabled = false }: DropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);

  const openPicker = useCallback(() => {
    inputRef.current?.click();
  }, []);

  const handleFiles = useCallback(
    (files: FileList | null) => {
      const file = files?.[0];
      if (file) onFile(file);
    },
    [onFile],
  );

  const onDragEnter = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      if (disabled) return;
      event.preventDefault();
      dragDepth.current += 1;
      setDragging(true);
    },
    [disabled],
  );

  const onDragLeave = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  }, []);

  const onDragOver = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      if (disabled) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    },
    [disabled],
  );

  const onDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      if (disabled) return;
      handleFiles(event.dataTransfer.files);
    },
    [disabled, handleFiles],
  );

  return (
    <div
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onClick={disabled ? undefined : openPicker}
      data-dragging={dragging || undefined}
      className={[
        "panel relative flex min-h-56 flex-col items-center justify-center gap-4 px-6 py-10 text-center transition-colors duration-200",
        disabled
          ? "cursor-not-allowed opacity-60"
          : "cursor-pointer hover:border-ink/35",
        dragging
          ? "border-[color:var(--c-highlight)] bg-[color-mix(in_oklab,var(--c-highlight)_9%,var(--c-panel))]"
          : "",
      ].join(" ")}
    >
      <CornerMark corner="tl" active={dragging} />
      <CornerMark corner="tr" active={dragging} />
      <CornerMark corner="bl" active={dragging} />
      <CornerMark corner="br" active={dragging} />

      <ScanLine
        className="size-7 text-muted"
        strokeWidth={1.25}
        aria-hidden="true"
      />

      <div className="space-y-1">
        <p className="text-base font-medium">
          {dragging ? "Release to place on the bed" : "Drop a document here"}
        </p>
        <p className="text-sm text-muted">
          A PDF, or a photo or scan of a printed page.
        </p>
      </div>

      <button
        type="button"
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation();
          openPicker();
        }}
        className="rounded-[3px] border border-rule bg-panel px-3.5 py-2 text-sm font-medium transition-colors hover:border-ink/40 hover:bg-sunk disabled:cursor-not-allowed"
      >
        Choose a file
      </button>

      <p className="mono-meta">PDF · PNG · JPEG · WEBP — 25 MB max</p>

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT_ATTRIBUTE}
        className="sr-only"
        aria-label="Choose a document to summarize"
        onChange={(event) => {
          handleFiles(event.target.files);
          event.target.value = "";
        }}
      />
    </div>
  );
}
