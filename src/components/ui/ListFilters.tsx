import { Children, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import type { DateRange, ISODateString } from '@astryxdesign/core/utils';
import { useDebounced } from '@/lib/useDebounced';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Button } from './Button';
import { useT } from '@/context/LanguageContext';

/**
 * The filter bar above every long list. From a laptop up, every filter and Clear
 * filters share one row (client review, 16 Dec 2026); on a tablet they wrap. On a phone only the search shows, with a Filters button
 * that opens the rest, so the rows stay near the top of the screen.
 */
export function ListFilters({ search, active, onClear, children, 'data-tour': tour }: {
  /** The search box, always shown. */
  search: ReactNode;
  /** How many filters other than the search are set; shown on the phone button. */
  active: number;
  /** Clears the search and every filter. Shown while anything is set. */
  onClear?: () => void;
  /** The other filters: selectors and date ranges, each `width="100%"`. */
  children: ReactNode;
  'data-tour'?: string;
}): ReactElement {
  const t = useT();
  const narrow = useMediaQuery('(max-width: 640px)');
  const [open, setOpen] = useState(false);
  const wide = useMediaQuery('(min-width: 1200px)');
  const showAll = !narrow || open;
  // Up to four fit at their own width; five or more share the row equally so none wraps.
  const count = Children.toArray([search, children].flat()).length;
  return (
    <VStack gap={3} data-tour={tour}>
      {narrow ? (
        <VStack gap={2}>
          {search}
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Button variant="secondary" size="sm" icon="filter" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              {active ? `${t('Filters')} · ${active}` : 'Filters'}
            </Button>
            {onClear && <Button variant="ghost" size="sm" icon="x" onClick={onClear}>Clear filters</Button>}
          </HStack>
        </VStack>
      ) : null}
      {showAll && (
        <HStack gap={3} vAlign="end">
          <StackItem size="fill">
            <Grid columns={wide && count > 4 ? count : { minWidth: 180, repeat: 'fill' }} gap={3}>
              {!narrow && search}
              {children}
            </Grid>
          </StackItem>
          {!narrow && onClear && <StackItem><Button variant="ghost" size="sm" icon="x" onClick={onClear}>Clear filters</Button></StackItem>}
        </HStack>
      )}
    </VStack>
  );
}

/**
 * A list's search box. The typed words stay on the page, never in the address
 * (they can hold words of a prompt, OR-102). The server is asked once typing
 * pauses, and a new search starts again at page 1.
 */
export function useListSearch(setPage: (page: number) => void): { search: string; setSearch: (v: string) => void; settled: string } {
  const [search, setSearch] = useState('');
  const settled = useDebounced(search);
  // Opening the page keeps the page number in the address; only a changed search goes back to page 1.
  // Compared with the last search, not "the first run", because React runs effects twice in development.
  const last = useRef(settled);
  useEffect(() => {
    if (last.current === settled) return;
    last.current = settled;
    setPage(1);
  }, [settled, setPage]);
  return { search, setSearch, settled };
}

/** A date range from the address, or none when either end is missing. */
export const rangeOf = (start?: string, end?: string): DateRange | null =>
  start && end ? { start: start as ISODateString, end: end as ISODateString } : null;

/** Today minus `days`, as YYYY-MM-DD in the person's time zone. */
const daysAgo = (days: number): ISODateString => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` as ISODateString;
};

/** The quick choices of every date filter. */
export const DATE_PRESETS: { label: string; getRange: () => DateRange }[] = [
  { label: 'Last 7 days', getRange: () => ({ start: daysAgo(6), end: daysAgo(0) }) },
  { label: 'Last 30 days', getRange: () => ({ start: daysAgo(29), end: daysAgo(0) }) },
  { label: 'Last 90 days', getRange: () => ({ start: daysAgo(89), end: daysAgo(0) }) },
];
