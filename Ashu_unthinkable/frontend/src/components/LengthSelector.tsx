import type { SummaryLength } from "../api";

interface Option {
  value: SummaryLength;
  label: string;
  caption: string;
}

const OPTIONS: readonly Option[] = [
  { value: "short", label: "Short", caption: "~3 sentences" },
  { value: "medium", label: "Medium", caption: "~2 paragraphs" },
  { value: "long", label: "Long", caption: "~5 paragraphs" },
];

interface LengthSelectorProps {
  value: SummaryLength;
  onChange: (value: SummaryLength) => void;
  disabled?: boolean;
}

export function LengthSelector({
  value,
  onChange,
  disabled = false,
}: LengthSelectorProps) {
  const active = OPTIONS.find((option) => option.value === value) ?? OPTIONS[1];

  /** Arrow keys move between radios, as a native radio group would. */
  function moveFocus(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = OPTIONS[(index + step + OPTIONS.length) % OPTIONS.length];
    onChange(next.value);
    const group = event.currentTarget.parentElement;
    const buttons = group?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    buttons?.[(index + step + OPTIONS.length) % OPTIONS.length]?.focus();
  }

  return (
    <fieldset disabled={disabled} className="min-w-0 disabled:opacity-55">
      <legend className="mono-meta mb-2">Summary length</legend>
      <div
        role="radiogroup"
        aria-label="Summary length"
        className="grid grid-cols-3 gap-px overflow-hidden rounded-[3px] border border-rule bg-rule"
      >
        {OPTIONS.map((option, index) => {
          const selected = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              disabled={disabled}
              onKeyDown={(event) => moveFocus(event, index)}
              onClick={() => onChange(option.value)}
              className={[
                "px-2 py-2.5 text-sm font-medium transition-colors duration-150",
                "focus-visible:relative focus-visible:z-10",
                selected
                  ? "bg-accent text-on-accent"
                  : "bg-panel text-muted hover:bg-sunk hover:text-ink",
              ].join(" ")}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      <p className="mono-data mt-2">
        Target length: {active.caption}
      </p>
    </fieldset>
  );
}
