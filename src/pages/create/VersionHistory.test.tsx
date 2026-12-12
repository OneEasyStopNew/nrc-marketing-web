// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { http as mock, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { configureHttp } from '@/api/http';
import type { Creative } from '@/api/creatives';
import { VersionHistory } from './revisions';

/**
 * The Versions card (3 Dec 2026): folded to the latest version; opened, 5 versions a page with
 * page numbers, and one filter box whose kind is chosen beside it. The whole history is loaded
 * page by page, because the API has no search of its own.
 */

const BASE = 'http://api.test/v1/marketing';
vi.mock('@/auth/AuthProvider', () => ({ useSession: () => ({ context: { tenant: { tenant_id: 'tenant-1' } } }) }));

const creative: Creative = {
  headline: null, call_to_action: null, destination_url: null, site: null, audience: null, visual_instructions: null,
  id: 'cccccccc-0000-4000-8000-000000000001', study_id: 'ssssssss-0000-4000-8000-000000000001', version: 12, current_version: 12,
  original_prompt: 'Synthetic prompt', current_prompt: 'Synthetic prompt', caption: null, language: 'en', channel: 'facebook',
  post_format: 'feed_image', study_snapshot_id: 'snap-0001', study_snapshot_version: 2, asset_id: null, created_by: 'user-1',
  created_at: '2026-11-12T09:00:00Z', updated_at: '2026-11-12T09:30:00Z', validation_runs: [],
};
const version = (n: number) => ({
  headline: null, call_to_action: null, destination_url: null, site: null, audience: null, visual_instructions: null, image_text: null,
  version: n, current_prompt: `Synthetic brief ${n}`, caption: null, study_snapshot_id: 'snap-0001', language: 'en', channel: 'facebook',
  post_format: 'feed_image', asset_id: null, created_by: 'user-1', created_by_name: 'Synthetic Person',
  created_at: n > 10 ? `2026-12-03T1${n - 10}:00:00Z` : `2026-11-${String(10 + n).padStart(2, '0')}T10:00:00Z`,
});

const server = setupServer();
const abortReason = (signal: AbortSignal): Error => (signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError'));
const fetchHonouringJsdomSignal: typeof fetch = (input, init) => {
  const { signal, ...rest } = init ?? {};
  return new Promise<Response>((resolve, reject) => {
    if (signal?.aborted) return reject(abortReason(signal));
    signal?.addEventListener('abort', () => reject(abortReason(signal)));
    fetch(input, rest).then(resolve, reject);
  });
};
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
  configureHttp({ baseUrl: BASE, fetch: fetchHonouringJsdomSignal });
});
afterEach(() => { server.resetHandlers(); cleanup(); });
afterAll(() => server.close());

function show() {
  // Two pages from the API, newest first: 12..5, then 4..1.
  server.use(mock.get(`${BASE}/creatives/:id/versions`, ({ request }) => {
    const cursor = new URL(request.url).searchParams.get('cursor');
    return cursor
      ? HttpResponse.json({ items: [4, 3, 2, 1].map(version), next_cursor: null })
      : HttpResponse.json({ items: [12, 11, 10, 9, 8, 7, 6, 5].map(version), next_cursor: 5 });
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>
  );
  render(<VersionHistory creative={creative} current={{ prompt: 'x', caption: '', imageText: '' }} readOnly={false} onRestore={vi.fn()} />, { wrapper });
}
const rows = () => within(screen.getByRole('list', { name: /^Saved versions/ })).getAllByRole('listitem')
  .map((li) => li.textContent?.match(/Version (\d+)/)?.[1]);
const open = async () => {
  fireEvent.click(screen.getByRole('button', { name: /Versions/ }));
  await screen.findByText('1–5 of 12 versions');
};

describe('VersionHistory', () => {
  it('is folded to the latest version at first', () => {
    show();
    expect(screen.getByText('Latest: Version 12')).toBeTruthy();
    expect(screen.queryByRole('list', { name: /^Saved versions/ })).toBeNull();
  });

  it('opened, shows 5 versions a page from the whole history, with page numbers', async () => {
    show();
    await open();
    expect(rows()).toEqual(['12', '11', '10', '9', '8']);
    fireEvent.click(screen.getByRole('button', { name: /page 3/i }));
    expect(rows()).toEqual(['2', '1']);
  });

  it('searches by the version name', async () => {
    show();
    await open();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search versions' }), { target: { value: 'version 3' } });
    expect(rows()).toEqual(['3']);
    expect(screen.getByText('1–1 of 1 matching version')).toBeTruthy();
  });

  it('the filter type turns the box into the order choice', async () => {
    show();
    await open();
    fireEvent.click(screen.getByRole('combobox', { name: 'Filter by' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Order' }));
    expect(screen.queryByRole('searchbox', { name: 'Search versions' })).toBeNull();
    fireEvent.click(screen.getByRole('combobox', { name: 'Order' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Oldest first' }));
    expect(rows()).toEqual(['1', '2', '3', '4', '5']);
  });
});
