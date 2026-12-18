import { useState, type ReactElement, type ReactNode } from 'react';
import { VStack } from '@astryxdesign/core/Layout';
import { ListPager } from './Misc';

/**
 * Part of a list that can grow without end: `size` rows at a time with a page control, so the card
 * keeps its size however many rows there are (client review, 16 Dec 2026). For rows that are already
 * loaded; a list the API pages uses `ListArea` and `ListPager` itself. A short list shows no control.
 */
export function PagedRows<T>({ rows, what, size = 5, children }: {
  rows: readonly T[];
  /** The rows, in the plural: "accounts", "decisions". */
  what: string;
  size?: number;
  children: (shown: T[]) => ReactNode;
}): ReactElement {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(size);
  const at = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  return (
    <VStack gap={3}>
      {/* The empty spans keep an Astryx table in its own place, as in ListArea. */}
      <span hidden />
      {children(rows.slice((at - 1) * pageSize, at * pageSize))}
      <span hidden />
      {rows.length > size && (
        <ListPager page={at} pageSize={pageSize} total={rows.length} sizes={[size, size * 2, size * 4]} what={what}
          onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} />
      )}
    </VStack>
  );
}
