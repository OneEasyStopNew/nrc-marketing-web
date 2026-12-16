import { useLayoutEffect, useRef, type ReactElement, type ReactNode } from 'react';

/** The page's own space above and below the card (AppLayout, padding 6). */
const EDGE = 24;
/** Less room than this is not worth a scroll area of its own (a phone on its side): the page scrolls as usual. */
const LEAST = 200;

/**
 * A table in a card that takes the height of the screen (client review, 16 Dec 2026). The page scrolls
 * down to the card first; from then on only the rows move, while the tabs, the filters, the column names and
 * the page control stay. The rows get what the rest of the card leaves free. Fewer rows than that:
 * nothing scrolls. Styles: [data-fixed-rows] in src/index.css.
 */
export function FixedRows({ children }: { children: ReactNode }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const rows = ref.current;
    const card = rows?.closest<HTMLElement>('[data-card]');
    const page = rows?.closest<HTMLElement>('[data-page-scroll]');
    if (!rows || !card || !page || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const free = Math.floor(page.clientHeight - EDGE * 2 - (card.offsetHeight - rows.offsetHeight));
      rows.style.setProperty('--rows-max', free >= LEAST ? `${free}px` : 'none');
      follow();
    };
    // Until the page is all the way down, the wheel moves the page, not the rows.
    const follow = () => {
      const down = page.scrollTop + page.clientHeight >= page.scrollHeight - 2;
      rows.setAttribute('data-fixed-rows', down ? 'on' : '');
    };
    const watch = new ResizeObserver(measure);
    watch.observe(page);
    watch.observe(card);
    page.addEventListener('scroll', follow, { passive: true });
    measure();
    return () => { watch.disconnect(); page.removeEventListener('scroll', follow); };
  }, []);
  // The empty spans keep an Astryx table from stretching over the filters and the page control (see ListArea).
  return <div ref={ref} data-fixed-rows=""><span hidden />{children}<span hidden /></div>;
}
