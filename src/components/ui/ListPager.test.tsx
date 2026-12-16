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
  Pagination: ({ onPageSizeChange, onChange, variant }: { onPageSizeChange?: (n: number) => void; onChange: (p: number) => void; variant: string }) => (
    <button type="button" data-variant={variant} onClick={() => { onPageSizeChange?.(20); onChange(1); }}>Show 20 a page</button>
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
    expect(screen.getByLabelText('size').textContent).toBe('10');
    fireEvent.click(screen.getByRole('button', { name: 'Show 20 a page' }));
    await screen.findByText('Showing 1–14 of 14 people');
    expect(screen.getByLabelText('size').textContent).toBe('20');
  });

  it('shows no page number when everything fits on one page', () => {
    const common = { page: 1, pageSize: 10, what: 'people', onPage: () => undefined, onPageSize: () => undefined };
    const variant = () => screen.getByRole('button').getAttribute('data-variant');
    const { rerender } = render(<ListPager {...common} total={14} />);
    expect(variant()).toBe('pages');
    rerender(<ListPager {...common} total={10} />);
    expect(variant()).toBe('none');
    rerender(<ListPager {...common} shown={4} hasMore={false} />);
    expect(screen.getByText('Showing 1–4 people')).toBeTruthy();
    rerender(<ListPager {...common} shown={10} hasMore />);
    expect(screen.getByText('Showing 1–10 people · page 1')).toBeTruthy();
  });
});
