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
): CursorList<T> {
  const [cursors, setCursors] = useState<(C | null)[]>([null]);
  const [limit, setLimit] = useState<number>(firstLimit);
  const cursor = cursors[cursors.length - 1];
  const query = useQuery({ queryKey: [...key, cursor, limit], queryFn: ({ signal }) => fetch({ cursor: cursor ?? undefined, limit }, signal) });
  const next = query.data?.next_cursor ?? null;
  return {
    query, items: query.data?.items ?? [], page: cursors.length, limit, hasMore: next !== null,
    toPage: (n: number) => { if (n > cursors.length) { if (next !== null) setCursors([...cursors, next]); } else setCursors(cursors.slice(0, Math.max(1, n))); },
    setLimit: (n: number) => { setLimit(n); setCursors([null]); },
    restart: () => setCursors([null]),
  };
}
