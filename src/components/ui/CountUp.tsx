import { useEffect, useRef, useState, type ReactElement, type RefObject } from 'react';

const fmt = new Intl.NumberFormat('en-US');

/** True when the browser can animate and the person has not asked for less motion. False in unit tests. */
export const CAN_MOVE = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  && typeof IntersectionObserver !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * True from the moment the element first comes on screen, so a number or a share line far down the
 * page moves when the person gets there, not before (client review, 16 Dec 2026).
 */
export function useSeen<T extends HTMLElement>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(!CAN_MOVE);
  useEffect(() => {
    if (seen || !ref.current) return;
    const watch = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setSeen(true); watch.disconnect(); } });
    watch.observe(ref.current);
    return () => watch.disconnect();
  });
  return [ref, seen];
}

/**
 * A whole number that counts up from 0 to its value when it first shows (Praneeth, 14 Dec 2026),
 * in about 0.7s, fast first and slowing at the end. The real number is what screen readers get
 * from the start, and with reduced motion it simply shows.
 */
export function CountUp({ value }: { value: number }): ReactElement {
  const [ref, seen] = useSeen<HTMLSpanElement>();
  return <span ref={ref} aria-label={fmt.format(value)}>{fmt.format(useCountUp(value, seen))}</span>;
}

/** The number on its way from 0 to `value`, for anything that grows with it (a count, a share line). It waits at 0 until `start`. */
export function useCountUp(value: number, start = true): number {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!CAN_MOVE || !start) return;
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
  }, [value, start]);
  return CAN_MOVE ? shown : value;
}
