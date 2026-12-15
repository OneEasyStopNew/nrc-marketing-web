// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useUrlList } from '@/lib/listState';
import { ListPager } from './Misc';

/**
 * Astryx's Pagination reports a new page size and then, in the same click, page 1. A stand-in that
 * does exactly that, so the test needs no popover (jsdom opens none).
 */
vi.mock('@astryxdesign/core/Pagination', () => ({
  Pagination: ({ onPageSizeChange, onChange }: { onPageSizeChange?: (n: number) => void; onChange: (p: number) => void }) => (
    <button type="button" onClick={() => { onPageSizeChange?.(10); onChange(1); }}>Show 10 a page</button>
  ),
}));

afterEach(cleanup);

function List(): React.ReactElement {
  const list = useUrlList({ filters: [] as const, sorts: ['name'] as const, defaultSort: { sortKey: 'name', direction: 'ascending' } });
  return (
    <>
      <output aria-label="size">{list.pageSize}</output>
      <ListPager page={list.page} pageSize={list.pageSize} total={14} what="people" onPage={list.setPage} onPageSize={list.setPageSize} />
    </>
  );
}

describe('ListPager', () => {
  it('keeps the page size chosen, though page 1 is reported in the same click', async () => {
    render(<MemoryRouter initialEntries={['/marketing/team']}><List /></MemoryRouter>);
    expect(screen.getByLabelText('size').textContent).toBe('20');
    fireEvent.click(screen.getByRole('button', { name: 'Show 10 a page' }));
    await screen.findByText('Showing 1–10 of 14 people');
    expect(screen.getByLabelText('size').textContent).toBe('10');
  });
});
