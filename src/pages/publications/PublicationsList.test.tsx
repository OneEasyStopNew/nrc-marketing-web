// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link as RouterLink, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { http as mock, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { configureHttp } from '@/api/http';
import type { PublicationSummary } from '@/api/publications';
import samples from '@/api/__fixtures__/publications.nrc49.json';
import accountSamples from '@/api/__fixtures__/channelAccounts.nrc13.json';
import PublicationsList from './PublicationsList';

/**
 * The Publications list on GET /publications (API main e51d4a8), against the backend's own samples:
 * what each row shows, the filters sent to the backend and kept in the address, and keyset pages.
 */

const BASE = 'http://api.test/v1/marketing';
let canManage = true;
vi.mock('@/auth/AuthProvider', () => ({
  useSession: () => ({ context: { tenant: { tenant_id: 'tenant-1', name: 'Synthetic org' }, post_formats: [] } }),
  useAuth: () => ({ can: (c: string) => c === 'creative:read' || canManage }),
}));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/pages/shared/ui', async (orig) => ({ ...(await orig<typeof import('@/pages/shared/ui')>()), useIsSimulation: () => false }));

const server = setupServer();
beforeAll(() => { server.listen({ onUnhandledRequest: 'error' }); configureHttp({ baseUrl: BASE, fetch: (...a) => fetch(...a), tokens: null, tenantId: null }); });
afterEach(() => { server.resetHandlers(); cleanup(); });
afterAll(() => server.close());

const one = samples.publication_scheduled.body as unknown as PublicationSummary;
const ACCOUNTS = accountSamples.channel_accounts.body as { items: { id: string; name: string }[] };
const PAGE_ID = ACCOUNTS.items[0].id;
const row = (n: number, over: Partial<PublicationSummary> = {}): PublicationSummary => ({
  ...one, publication_id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, creative_id: `post-${n}`, channel_account_id: PAGE_ID, ...over,
});
const SET = {
  id: 'set-1', name: 'Synthetic region', description: null, account_count: 1, permission: null,
  created_by: 'synthetic-user', created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z',
};
const asked: URL[] = [];

beforeEach(() => {
  asked.length = 0;
  canManage = true;
  server.use(
    mock.get(`${BASE}/publications`, ({ request }) => {
      const u = new URL(request.url);
      asked.push(u);
      // Page 1 points to page 2 with next_before; page 2 is the last.
      if (u.searchParams.get('state') === 'CANCELLED') return HttpResponse.json({ items: [], next_before: null });
      return u.searchParams.get('before')
        ? HttpResponse.json({ items: [row(3, { state: 'BLOCKED', state_code: 'APPROVAL_NOT_FRESH' })], next_before: null })
        : HttpResponse.json({ items: [row(1), row(2)], next_before: '2026-12-04T10:00:00Z' });
    }),
    // A post whose brief cannot be read keeps its kind and short id.
    mock.get(`${BASE}/creatives/:id`, () => HttpResponse.json({ type: 'about:blank', title: 'Not found', status: 404 }, { status: 404 })),
    mock.get(`${BASE}/social-sets`, () => HttpResponse.json({ items: [SET], next_cursor: null })),
    mock.get(`${BASE}/social-sets/:id/accounts`, () => HttpResponse.json({ ...accountSamples.channel_accounts.body, next_cursor: null })),
    mock.get(`${BASE}/members`, () => HttpResponse.json([])),
    mock.get(`${BASE}/channel-accounts`, () => HttpResponse.json(accountSamples.channel_accounts.body)),
    mock.post(`${BASE}/approvals/search`, () => HttpResponse.json({ items: [], total: 0, page: 1, page_size: 20, counts: {} })),
    mock.get(`${BASE}/publishing-controls`, () => HttpResponse.json({ ...samples.publishing_paused.body, tenant_paused: false, reason: null, publishing_mode: 'live' })),
  );
});

/** The address's query, shown so a test can read it. */
function Where() { return <output data-testid="where">{useLocation().search}</output>; }
const where = () => screen.getByTestId('where').textContent;

function show(path = '/marketing/publications') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        {children}<Where />
        {/* Changes the address the way a filter does, without opening the selector. */}
        <RouterLink to="/marketing/publications?state=FAILED">Only failed</RouterLink>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return render(<Routes><Route path="/marketing/publications" element={<PublicationsList />} /></Routes>, { wrapper });
}

describe('PublicationsList', () => {
  it('lists the newest page, each row with its Page name, status word and a link to the publication', async () => {
    show();
    const link = await screen.findByRole('link', { name: 'Image post post-1 · version 3' });
    expect(link.getAttribute('href')).toBe(`/marketing/publications/item/${row(1).publication_id}`);
    expect(screen.getAllByText(ACCOUNTS.items[0].name).length).toBeGreaterThan(0);
    expect(asked[0].searchParams.get('limit')).toBe('10');
    expect(asked[0].searchParams.has('before')).toBe(false);
  });

  it('leads a publisher to the approved posts, so no one pastes a publish address by hand', async () => {
    show();
    expect(await screen.findByRole('region', { name: 'Approved, ready to publish' })).toBeTruthy();
    expect(await screen.findByText('No approved posts waiting')).toBeTruthy();
  });

  it('says account, not Facebook Page, because Instagram and other networks publish too', async () => {
    show();
    await screen.findByRole('link', { name: 'Image post post-1 · version 3' });
    expect(screen.getByRole('columnheader', { name: 'Account' })).toBeTruthy();
    expect(screen.getByText('Posts sent to your connected accounts or waiting to be sent, newest first.')).toBeTruthy();
    expect(screen.queryByText(/Facebook Page/)).toBeNull();
  });

  it('steps to the older page with next_before, and back to the newest', async () => {
    show();
    await screen.findByRole('link', { name: 'Image post post-1 · version 3' });
    // Next turns on once the next page has been read ahead and has rows.
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: /next page/i }).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: /next page/i }));
    await screen.findByRole('link', { name: 'Image post post-3 · version 3' });
    expect(asked.at(-1)?.searchParams.get('before')).toBe('2026-12-04T10:00:00Z');
    // A blocked row says why once it is opened (option 7C); its status word shows at once.
    const results = within(screen.getByRole('region', { name: 'Publications' }));
    expect(results.getByText('Blocked')).toBeTruthy();
    const why = 'The approval has expired. Nothing was sent to Meta. Get a new approval.';
    expect(results.queryByText(why, { exact: false })).toBeNull();
    fireEvent.click(results.getByText('Blocked'));
    expect(results.getByText(why, { exact: false })).toBeTruthy();
    fireEvent.click(results.getByText('Blocked'));
    expect(results.queryByText(why, { exact: false })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /previous page/i }));
    await screen.findByRole('link', { name: 'Image post post-1 · version 3' });
  });

  it('names the social set under the account, and the account opens Connected accounts with it marked', async () => {
    show();
    await screen.findByRole('link', { name: 'Image post post-1 · version 3' });
    expect((await screen.findAllByText('Synthetic region set')).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: ACCOUNTS.items[0].name })[0].getAttribute('href')).toBe(`/marketing/integrations?account=${encodeURIComponent(PAGE_ID)}`);
  });

  it('never says "As soon as possible" for a post that already went out or was tried', async () => {
    server.use(mock.get(`${BASE}/publications`, () => HttpResponse.json({
      items: [
        row(1, { state: 'PUBLISHED', publish_now: true, scheduled_local_time: null, timezone: null, published_at: '2026-12-15T10:00:00Z' }),
        row(2, { state: 'FAILED', publish_now: true, scheduled_local_time: null, timezone: null, published_at: null }),
      ], next_before: null,
    })));
    show();
    await screen.findByRole('link', { name: 'Image post post-1 · version 3' });
    expect(screen.queryByText('As soon as possible')).toBeNull();
    expect(screen.getAllByText(/2026/).length).toBeGreaterThan(1);
  });

  it('pauses from a red button in the page header', async () => {
    show();
    expect(await screen.findByRole('button', { name: 'Pause publishing' })).toBeTruthy();
    // Nothing to say while publishing runs as usual.
    expect(screen.queryByRole('region', { name: 'Publishing controls' })).toBeNull();
  });

  it('sends the filters from the address and keeps a valid one only', async () => {
    show(`/marketing/publications?state=FAILED&account=${PAGE_ID}&post=post-1&junk=1`);
    await waitFor(() => expect(asked.length).toBeGreaterThan(0));
    const u = asked[0];
    expect(u.searchParams.get('state')).toBe('FAILED');
    expect(u.searchParams.get('channel_account_id')).toBe(PAGE_ID);
    expect(u.searchParams.get('creative_id')).toBe('post-1');
  });

  it('never sends a status the backend does not have', async () => {
    show('/marketing/publications?state=DELETED');
    await waitFor(() => expect(asked.length).toBeGreaterThan(0));
    expect(asked[0].searchParams.has('state')).toBe(false);
  });

  it('a filter that matches nothing says so and clears back to the full list', async () => {
    show('/marketing/publications?state=CANCELLED');
    await screen.findByText('No publications match');
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
    await screen.findByRole('link', { name: 'Image post post-1 · version 3' });
    expect(where()).toBe('');
  });

  it('a new filter starts again at the newest page, never asking with the old page cursor', async () => {
    show();
    await screen.findByRole('link', { name: 'Image post post-1 · version 3' });
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: /next page/i }).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: /next page/i }));
    await screen.findByRole('link', { name: 'Image post post-3 · version 3' });
    // Awaited: page 2 may still be drawing, and a plain click would leave the new filter's effects waiting.
    await act(async () => { fireEvent.click(screen.getByRole('link', { name: 'Only failed' })); await Promise.resolve(); });
    await waitFor(() => expect(asked.some((u) => u.searchParams.get('state') === 'FAILED')).toBe(true));
    // The failed filter's page is asked for from its newest page, never with the old page's cursor. The only
    // later ask is the read-ahead of its own next page (this mock hands the same next cursor to every filter).
    expect(asked.filter((u) => u.searchParams.get('state') === 'FAILED').map((u) => u.searchParams.get('before'))[0]).toBeNull();
  });

  it('shows the pause control only to people who manage publishing', async () => {
    canManage = false;
    show();
    await screen.findByRole('link', { name: 'Image post post-1 · version 3' });
    expect(screen.queryByRole('button', { name: 'Pause publishing' })).toBeNull();
  });
});
