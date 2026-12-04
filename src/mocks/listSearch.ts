import { PAGE_SIZES, pageOf, type Page } from '@/lib/listState';

/** What every list search sends (docs/contracts/workspace.md, "Paging, filters and sort"). */
export interface ListQuery {
  q?: string;
  sort: string;
  direction: 'asc' | 'desc';
  page: number;
  page_size: number;
}

/** The day part of a date and time, for date filters that include both ends. */
const day = (iso: string | null | undefined): string => (iso ?? '').slice(0, 10);

/** A date filter with both ends included; a row with no date matches only when no range is set. */
export const within = (iso: string | null | undefined, from?: string, to?: string): boolean =>
  (!from && !to) || (!!iso && (!from || day(iso) >= from) && (!to || day(iso) <= to));

/** Why a list search cannot be answered, or null when its paging and sort are fine. */
export function listQueryProblem(body: Partial<ListQuery>, sorts: readonly string[]): { loc: string[]; msg: string; type: string } | null {
  if (!body.sort || !sorts.includes(body.sort) || (body.direction !== 'asc' && body.direction !== 'desc')) {
    return { loc: ['body', 'sort'], msg: `Sort by one of ${sorts.join(', ')}, asc or desc.`, type: 'value_error' };
  }
  if (!Number.isInteger(body.page) || body.page! < 1 || !(PAGE_SIZES as readonly number[]).includes(body.page_size ?? 0)) {
    return { loc: ['body', 'page_size'], msg: `Ask for page 1 or later, with ${PAGE_SIZES.join(', ')} rows a page.`, type: 'value_error' };
  }
  return null;
}

/**
 * A list search in the test API, the way the backend is asked to do it:
 * keep the rows that match every filter, count them by `group` (the tab
 * numbers, before the tab narrows them), keep the chosen groups, sort with
 * the id as the tiebreak, and cut one page.
 */
export function searchList<T, G extends string = never>(rows: readonly T[], query: ListQuery, o: {
  id: (r: T) => string;
  /** The words a search looks in. */
  text: (r: T) => string;
  /** Every filter except the group one. */
  keep?: (r: T) => boolean;
  /** The group (or groups: a row can be in more than one tab) of a row, for the counts, and the groups to show (empty: all). */
  group?: { of: (r: T) => G | readonly G[]; show?: readonly G[] };
  /** The value a column sorts by. */
  sortValue: (r: T, key: string) => string | number | null | undefined;
}): Page<T> & { counts: Partial<Record<G, number>> } {
  const text = query.q?.trim().toLowerCase();
  const matching = rows.filter((r) => (!o.keep || o.keep(r)) && (!text || o.text(r).toLowerCase().includes(text)));
  const counts: Partial<Record<G, number>> = {};
  const g = o.group;
  const groupsOf = (r: T): readonly G[] => { const v = g!.of(r); return typeof v === 'string' ? [v] : v; };
  if (g) for (const r of matching) for (const k of groupsOf(r)) counts[k] = (counts[k] ?? 0) + 1;
  const shown = g?.show?.length ? matching.filter((r) => groupsOf(r).some((k) => g.show!.includes(k))) : matching;
  const sign = query.direction === 'asc' ? 1 : -1;
  const value = (r: T) => o.sortValue(r, query.sort);
  const sorted = [...shown].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''));
    return sign * c || o.id(a).localeCompare(o.id(b));
  });
  return { ...pageOf(sorted, query.page, query.page_size), counts };
}
