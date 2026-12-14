import { useState } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';

export interface CursorList<T> {
  query: UseQueryResult<{ items: T[] }>;
  items: T[];
  /** 1-based: how many cursors deep the list is. */
  page: number;
  limit: number;
  hasMore: boolean;
  toPage: (n: number) => void;
  setLimit: (n: number) => void;
  restart: () => void;
}

/**
 * A list the API pages with a cursor (a last id, or a version number) and no total: the page
 * number is how many cursors deep we are. Changing the page size or a filter starts again at page 1.
 */
export function useCursorList<T, C extends string | number = string>(
  key: unknown[],
  fetch: (q: { cursor?: C; limit: number }, signal: AbortSignal) => Promise<{ items: T[]; next_cursor: C | null }>,
  firstLimit: number,
  /** Rows the screen shows, when it filters the API's page further; Next needs one of these ahead. */
  keep?: (item: T) => boolean,
): CursorList<T> {
  const [cursors, setCursors] = useState<(C | null)[]>([null]);
  const [limit, setLimit] = useState<number>(firstLimit);
  const cursor = cursors[cursors.length - 1];
  const query = useQuery({ queryKey: [...key, cursor, limit], queryFn: ({ signal }) => fetch({ cursor: cursor ?? undefined, limit }, signal) });
  const next = query.data?.next_cursor ?? null;
  // The API can hand back a next cursor on its last page. The next page is read ahead (with the
  // same key it gets when opened, so opening it costs nothing more) and Next turns on only when
  // that page has rows the screen will show: never an empty page (14 Dec 2026).
  const peek = useQuery({
    queryKey: [...key, next, limit],
    queryFn: ({ signal }) => fetch({ cursor: next ?? undefined, limit }, signal),
    enabled: next !== null,
  });
  const ahead = peek.data?.items ?? [];
  const hasMore = next !== null && (keep ? ahead.some(keep) : ahead.length > 0);
  return {
    query, items: query.data?.items ?? [], page: cursors.length, limit, hasMore,
    toPage: (n: number) => { if (n > cursors.length) { if (hasMore && next !== null) setCursors([...cursors, next]); } else setCursors(cursors.slice(0, Math.max(1, n))); },
    setLimit: (n: number) => { setLimit(n); setCursors([null]); },
    restart: () => setCursors([null]),
  };
}
