import { useEffect, useState, type ReactElement } from 'react';

const fmt = new Intl.NumberFormat('en-US');

/** True when the browser can animate and the person has not asked for less motion. False in unit tests. */
export const CAN_MOVE = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  && typeof IntersectionObserver !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A whole number that counts up from 0 to its value when it first shows (Praneeth, 14 Dec 2026),
 * in about 0.7s, fast first and slowing at the end. The real number is what screen readers get
 * from the start, and with reduced motion it simply shows.
 */
export function CountUp({ value }: { value: number }): ReactElement {
  return <span aria-label={fmt.format(value)}>{fmt.format(useCountUp(value))}</span>;
}

/** The number on its way from 0 to `value`, for anything that grows with it (a count, a share line). */
export function useCountUp(value: number): number {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!CAN_MOVE) return;
    // The clock starts at the first painted frame, so a busy page load does not eat the count.
    let from = 0;
    let frame = 0;
    const step = (now: number): void => {
      from ||= now;
      const t = Math.min(1, (now - from) / 700);
      setShown(Math.round(value * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return CAN_MOVE ? shown : value;
}
