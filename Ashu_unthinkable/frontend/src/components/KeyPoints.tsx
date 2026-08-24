import { motion, useReducedMotion } from "motion/react";

interface KeyPointsProps {
  points: string[];
  /** Changes per result so the swipes replay on a new document. */
  runId: number;
}

export function KeyPoints({ points, runId }: KeyPointsProps) {
  const reduceMotion = useReducedMotion();

  return (
    <ul className="space-y-3.5">
      {points.map((point, index) => (
        <li key={`${runId}-${index}`} className="flex gap-3">
          <span
            aria-hidden="true"
            className="mt-[0.6em] size-1.5 shrink-0 bg-rule"
          />
          <span className="relative block min-w-0 flex-1 py-0.5">
            <motion.span
              aria-hidden="true"
              className="swipe-ink"
              style={{ originX: 0, skewX: "-2.5deg" }}
              initial={{ scaleX: reduceMotion ? 1 : 0 }}
              animate={{ scaleX: 1 }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : {
                      duration: 0.52,
                      delay: 0.12 + index * 0.09,
                      ease: [0.22, 0.61, 0.36, 1],
                    }
              }
            />
            <span className="relative z-10 text-[0.9375rem] leading-relaxed">
              {point}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
