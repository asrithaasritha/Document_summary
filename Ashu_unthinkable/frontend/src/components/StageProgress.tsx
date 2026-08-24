export interface StageState {
  label: string;
  /** 0..1 when the stage reports real progress; null when it is indeterminate. */
  percent: number | null;
}

/**
 * Honest progress for the work happening in this tab: a label for the current
 * stage, plus a determinate bar during OCR, which is the only stage that can
 * report a real fraction.
 */
export function StageProgress({ stage }: { stage: StageState }) {
  const pct = stage.percent === null ? null : Math.round(stage.percent * 100);

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <p className="mono-data" aria-live="polite">
          {stage.label}
        </p>
        {pct !== null && (
          <p className="mono-data tabular-nums">{pct}%</p>
        )}
      </div>

      {pct !== null && (
        <div
          role="progressbar"
          aria-label={stage.label}
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-0.5 w-full overflow-hidden bg-rule"
        >
          <div
            className="h-full bg-accent transition-[width] duration-200 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
  );
}
