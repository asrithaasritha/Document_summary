import { useEffect, useState } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface ErrorNoticeProps {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  /**
   * Seconds from a 429's `Retry-After`. While it counts down the retry control
   * stays disabled — retrying sooner only earns another 429.
   */
  retryAfterSeconds?: number;
}

/**
 * Counts down to zero from a `Retry-After` value. It works from a deadline
 * rather than by decrementing, so a backgrounded tab that throttles timers
 * still lands on the right number when it comes back.
 */
function useCountdown(seconds: number | undefined): number {
  const [remaining, setRemaining] = useState(() => seconds ?? 0);

  useEffect(() => {
    if (!seconds) {
      setRemaining(0);
      return;
    }
    const deadline = Date.now() + seconds * 1000;
    let timer = 0;
    const tick = () => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0) window.clearInterval(timer);
    };
    tick();
    timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [seconds]);

  return remaining;
}

export function ErrorNotice({
  message,
  onRetry,
  retryLabel = "Try again",
  retryAfterSeconds,
}: ErrorNoticeProps) {
  const remaining = useCountdown(retryAfterSeconds);
  const waiting = remaining > 0;

  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-[3px] border border-danger/45 bg-danger-surface p-3.5"
    >
      <AlertTriangle
        className="mt-0.5 size-4 shrink-0 text-danger"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm leading-relaxed text-ink">{message}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            disabled={waiting}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-accent underline decoration-accent/35 underline-offset-4 transition-colors hover:decoration-accent disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
          >
            <RotateCcw
              className={waiting ? "size-3.5 opacity-60" : "size-3.5"}
              aria-hidden="true"
            />
            {/*
              This sits inside role="alert", which is an assertive live region:
              without switching the subtree off, every tick of the countdown
              would be announced again.
            */}
            <span aria-live="off">
              {waiting ? (
                <>
                  Try again in{" "}
                  <span className="font-mono tabular-nums">{remaining}s</span>
                </>
              ) : (
                retryLabel
              )}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
