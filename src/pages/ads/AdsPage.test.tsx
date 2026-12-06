// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { http as mock, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { configureHttp } from '@/api/http';
import fx from '@/api/__fixtures__/metaAdAccounts.nrc51.json';
import AdsPage from './AdsPage';

/**
 * The Ads page in a real build (not the simulation), against the backend's own sample responses
 * (API PR #55): the ad account is live; Run as ad and campaigns are labelled "Available Dec 15"
 * and never call /ads/*. Every request the page makes must be one listed here.
 */

const BASE = 'http://api.test/v1/marketing';
const SET = '0e4c2a18-7d6b-4f3e-9a8c-5b1d2e3f4a6b';
const CID = fx.meta_ads_connect_started.body.connection_id;
const SETS = {
  items: [
    { id: SET, name: 'Brand North', description: null, account_count: 2, permission: null, created_by: 'admin-1', created_at: '2026-12-01T09:30:00Z', updated_at: '2026-12-01T09:30:00Z' },
    { id: 'b4f6d8e0-2c3a-4b7d-9f1e-3a5b7d9f1c22', name: 'Brand South', description: null, account_count: 1, permission: null, created_by: 'admin-1', created_at: '2026-12-01T09:30:00Z', updated_at: '2026-12-01T09:30:00Z' },
  ],
  next_cursor: null,
};

const toast = vi.fn();
const goToMeta = vi.fn();
let caps = new Set(['publication:manage', 'membership:manage']);
vi.mock('@/auth/AuthProvider', () => ({
  useSession: () => ({ context: { tenant: { tenant_id: 'tenant-1', name: 'Synthetic org' }, studies: [] } }),
  // A real build: not the simulation, so config/inDevelopment.ts applies.
  useAuth: () => ({ can: (c: string) => caps.has(c), mode: 'cognito' }),
}));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/lib/metaReturn', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/metaReturn')>()), goToMeta: (a: string): void => { goToMeta(a); } }));

// jsdom has no modal dialog; Astryx opens its Modal with showModal.
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };

const server = setupServer();
const seen: string[] = [];
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
  server.events.on('request:start', ({ request }) => { seen.push(`${request.method} ${new URL(request.url).pathname}`); });
  configureHttp({ baseUrl: BASE, fetch: (...a) => fetch(...a), tokens: null, tenantId: null });
});
afterEach(() => { server.resetHandlers(); cleanup(); toast.mockClear(); goToMeta.mockClear(); });
afterAll(() => server.close());

type Body = Record<string, unknown>;
const sent: { method: string; path: string; body: unknown; key: string | null }[] = [];
let account: { status: number; body: unknown } = { status: 404, body: fx.ad_account_none.body };
beforeEach(() => {
  caps = new Set(['publication:manage', 'membership:manage']);
  seen.length = 0; sent.length = 0;
  account = { status: 404, body: fx.ad_account_none.body };
  const record = async (request: Request) => {
    const text = await request.text();
    sent.push({ method: request.method, path: new URL(request.url).pathname, body: text ? JSON.parse(text) : undefined, key: request.headers.get('Idempotency-Key') });
  };
  server.use(
    mock.get(`${BASE}/social-sets`, () => HttpResponse.json(SETS)),
    mock.get(`${BASE}/social-sets/:id/ad-account`, () => HttpResponse.json(account.body as Body, { status: account.status })),
    mock.post(`${BASE}/integrations/meta/ads/connect`, async ({ request }) => { await record(request); return HttpResponse.json(fx.meta_ads_connect_started.body, { status: 201 }); }),
    mock.get(`${BASE}/integrations/meta/ads/connections/:id`, ({ params }) => HttpResponse.json(
      (params.id === CID ? fx.meta_ads_connection_awaiting_selection.body : fx.meta_ads_connection_no_ad_accounts.body) as Body)),
    mock.put(`${BASE}/social-sets/:id/ad-account`, async ({ request }) => { await record(request); return HttpResponse.json(fx.ad_account_bound_test_only.body); }),
    mock.post(`${BASE}/social-sets/:id/ad-account/check`, async ({ request }) => { await record(request); return HttpResponse.json(fx.ad_account_health_with_rejection.body); }),
  );
});

function show(path = '/marketing/ads') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/marketing/ads/*" element={children} /></Routes>
    </MemoryRouter></QueryClientProvider>
  );
  render(<AdsPage />, { wrapper });
  return client;
}
const noAdsCalls = () => expect(seen.filter((s) => / \/v1\/marketing\/ads(\/|$)/.test(s))).toEqual([]);

describe('Ads page in a real build', () => {
  it('shows the live ad account and labels Run as ad and campaigns "Available Dec 15", without calling /ads/*', async () => {
    show();
    expect(await screen.findByText(/No ad account is connected to Brand North/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect ad account' })).toBeTruthy();
    expect(screen.getByText('Run as ad and campaigns')).toBeTruthy();
    expect(screen.getByText('Available Dec 15')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: /Social set/ })).toBeTruthy();
    noAdsCalls();
  });

  it('Connect starts the ads login with the set page as return path and sends the browser to Meta', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Connect ad account' }));
    // loginTarget (accounts/accountRules) passes on the address as a parsed https URL.
    await waitFor(() => expect(goToMeta).toHaveBeenCalledWith(new URL(fx.meta_ads_connect_started.body.authorization_url).toString()));
    expect(sent[0]).toMatchObject({ method: 'POST', path: '/v1/marketing/integrations/meta/ads/connect', body: { return_path: `/marketing/ads/sets/${SET}` } });
    expect(sent[0].key).toMatch(/^meta_[0-9a-f]{32}$/);
  });

  it('says the server cannot connect ad accounts yet when PR #55 is not deployed', async () => {
    server.use(mock.post(`${BASE}/integrations/meta/ads/connect`, () => HttpResponse.json({ code: 'NOT_FOUND', message: 'Not Found' }, { status: 404 })));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Connect ad account' }));
    expect(await screen.findByText('This server cannot connect ad accounts yet. Nothing was changed.')).toBeTruthy();
    expect(goToMeta).not.toHaveBeenCalled();
  });

  it('a connected ad account shows its state, details, and the rejected ads the health check found', async () => {
    account = { status: 200, body: fx.ad_account_bound_test_only.body };
    show();
    expect(await screen.findByText('NRC Staging Sandbox')).toBeTruthy();
    expect(screen.getByText('Test only')).toBeTruthy();
    expect(screen.getByText(/The Meta app is in development mode/)).toBeTruthy();
    expect(screen.getByText('$0.00 spent · no spending cap')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    expect(await screen.findByText('Meta rejected 1 ad recently')).toBeTruthy();
    expect(screen.getByText('Sleep study recruitment - draft A')).toBeTruthy();
    expect(sent.at(-1)).toMatchObject({ method: 'POST', path: `/v1/marketing/social-sets/${SET}/ad-account/check` });
    noAdsCalls();
  });

  it('back from Meta, the administrator picks the ad account and it is bound to the set in the address', async () => {
    show(`/marketing/ads/sets/${SET}?meta_connection=${CID}&meta_connect=select_accounts`);
    const dialog = await screen.findByRole('dialog', { name: /Choose the ad account/ });
    expect(within(dialog).getByText('NRC Staging Sandbox')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect this ad account' }));
    await waitFor(() => expect(sent.find((s) => s.method === 'PUT')).toMatchObject({
      path: `/v1/marketing/social-sets/${SET}/ad-account`, body: { connection_id: CID, ad_account_id: '100000000000051' },
    }));
    expect(await screen.findByText('Test only')).toBeTruthy();
    expect(toast).toHaveBeenCalledWith('Ad account connected', 'done', 'NRC Staging Sandbox · Test only.');
  });

  it("keeps what the Meta login offers under the organisation's own cache key", async () => {
    const client = show(`/marketing/ads/sets/${SET}?meta_connection=${CID}&meta_connect=select_accounts`);
    await screen.findByRole('dialog', { name: /Choose the ad account/ });
    expect(client.getQueryCache().find({ queryKey: ['ads', 'tenant-1', 'ads-connection', CID], exact: true })).toBeTruthy();
  });

  it('a failed ads login says what happened and what to do', async () => {
    show(`/marketing/ads/sets/${SET}?meta_connection=6b2e8d4f-3c5a-4f9b-8d7e-1a2b3c4d5e6f&meta_connect=failed`);
    expect(await screen.findByText(/Meta found no ad account for that login/)).toBeTruthy();
  });

  it('other roles see a note, and nothing is asked of the API', async () => {
    caps = new Set(['publication:manage']);
    show();
    expect(await screen.findByText(/An administrator connects NRC's Meta ad account here/)).toBeTruthy();
    expect(screen.getByText('Available Dec 15')).toBeTruthy();
    expect(seen).toEqual([]);
  });

  it('the Run a post as an ad address opens cleanly with the same label', async () => {
    show('/marketing/ads/new');
    expect(await screen.findByRole('heading', { level: 1, name: 'Run a post as an ad' })).toBeTruthy();
    expect(screen.getByText('Available Dec 15')).toBeTruthy();
    expect(seen).toEqual([]);
  });

  it('keeps the card a labelled region', async () => {
    show();
    await screen.findByText(/No ad account is connected/);
    expect(screen.getByLabelText('Ad account')).toBeTruthy();
  });
});
