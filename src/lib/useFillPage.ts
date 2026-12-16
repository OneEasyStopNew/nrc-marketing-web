import { useLayoutEffect, useState, type RefObject } from 'react';

/** Marks a list area, so only the last one on a page fills it. */
export const LIST_AREA = 'data-list-area';

/**
 * The height that takes a list down to the bottom of the page area, just above the footer (client
 * review, 16 Dec 2026). Zero when the page is already that tall, so the page control follows the
 * last row. Only the last list of a page fills it: two would keep pushing each other.
 * Outside the page area (a dialog, a test) it is always 0.
 */
export function useFillPage(ref: RefObject<HTMLElement | null>, enabled: boolean): number {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const area = ref.current;
    const scroller = area?.closest<HTMLElement>('[data-page-scroll]');
    const page = scroller?.firstElementChild;
    if (!enabled || !area || !scroller || !page || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const lists = page.querySelectorAll(`[${LIST_AREA}]`);
      if (lists[lists.length - 1] !== area) { setHeight(0); return; }
      const free = scroller.clientHeight - page.getBoundingClientRect().height;
      setHeight(Math.max(0, Math.floor(area.getBoundingClientRect().height + free)));
    };
    const watch = new ResizeObserver(measure);
    watch.observe(scroller);
    watch.observe(page);
    measure();
    return () => watch.disconnect();
  }, [ref, enabled]);
  return enabled ? height : 0;
}
