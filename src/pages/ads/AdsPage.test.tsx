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
import runs from '@/api/__fixtures__/adRuns.nrc52.json';
import spend from '@/api/__fixtures__/adSpend.nrc54.json';
import recruitment from '@/api/__fixtures__/adSpend.nrc54-recruitment.json';
import AdsPage from './AdsPage';

/**
 * The Ads page against the backend's own sample responses (NRC-51 ad account, NRC-52 ad runs and the
 * emergency stop, NRC-54 spend). Every request the page makes must be one listed here.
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
let caps = new Set(['publication:manage', 'membership:manage', 'approval:decide']);
vi.mock('@/auth/AuthProvider', () => ({
  useSession: () => ({
    me: { user_id: 'reviewer-sub-2c91' },
    context: { tenant: { tenant_id: 'tenant-1', name: 'Synthetic org' }, studies: [{ study_id: runs.study_ad_settings.body.study_id, study_title: 'Synthetic study' }] },
  }),
  useAuth: () => ({ can: (c: string) => caps.has(c), mode: 'cognito' }),
}));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast }) }));
// The optional IRB number waits for API #90 in real builds (config/inDevelopment.ts); the other flags stay real.
const flags = vi.hoisted(() => ({ optionalIrbInDev: true }));
vi.mock('@/pages/shared/ui', async (orig) => {
  const real = await orig<typeof import('@/pages/shared/ui')>();
  return { ...real, useInDevelopment: (f: Parameters<typeof real.useInDevelopment>[0]) => (f === 'optionalIrb' ? flags.optionalIrbInDev : real.useInDevelopment(f)) };
});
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
let controls: Body = { ads_mode: 'live', stopped: false, reason: null, changed_by: null, changed_at: null, pause_results: [] };
beforeEach(() => {
  flags.optionalIrbInDev = true;
  caps = new Set(['publication:manage', 'membership:manage', 'approval:decide']);
  seen.length = 0; sent.length = 0;
  account = { status: 404, body: fx.ad_account_none.body };
  controls = { ads_mode: 'live', stopped: false, reason: null, changed_by: null, changed_at: null, pause_results: [] };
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
    mock.get(`${BASE}/ad-controls`, () => HttpResponse.json(controls)),
    mock.post(`${BASE}/ad-controls/stop`, async ({ request }) => { await record(request); return HttpResponse.json(runs.ad_controls_after_emergency_stop.body); }),
    mock.get(`${BASE}/ad-runs`, () => HttpResponse.json(runs.ad_run_page.body)),
    mock.get(`${BASE}/studies/:id/ad-settings`, () => HttpResponse.json(runs.study_ad_settings.body)),
    mock.get(`${BASE}/social-sets/:id/ad-spend`, () => HttpResponse.json(spend.ad_spend_summary_with_a_pacing_alert.body)),
    mock.get(`${BASE}/social-sets/:id/ad-campaigns`, () => HttpResponse.json(spend.ad_campaigns_page.body)),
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

describe('Ads page in a real build', () => {
  it('shows the emergency stop button beside Run a post as an ad, and every ad run with its state', async () => {
    show();
    expect(await screen.findByRole('button', { name: 'Emergency stop' })).toBeTruthy();
    const list = await screen.findByLabelText('Ad runs');
    expect((await within(list).findAllByText('Running')).length).toBeGreaterThan(0);
    expect(within(list).getAllByText('Outcome not known').length).toBeGreaterThan(0);
    expect(within(list).getAllByText((_t, el) => el?.textContent === 'Budget change to $30.00 waiting for approval').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Run a post as an ad' })).toBeTruthy();
  });

  it('the emergency stop asks for a reason and sends it', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Emergency stop' }));
    const dialog = await screen.findByRole('dialog', { name: /Stop every ad now/ });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Reason/ }), { target: { value: 'Site asked us to stop' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop every ad' }));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ method: 'POST', path: '/v1/marketing/ad-controls/stop', body: { reason: 'Site asked us to stop' } }));
  });

  it('has no Emergency stop card: the button sits in the header next to Run a post as an ad', async () => {
    show();
    const stop = await screen.findByRole('button', { name: 'Emergency stop' });
    expect(screen.queryByLabelText('Emergency stop')).toBeNull();
    const run = screen.getByRole('link', { name: 'Run a post as an ad' });
    expect(stop.parentElement).toBe(run.parentElement);
  });

  it('while a stop is on, the button is gone and the page offers to lift it', async () => {
    controls = { ...controls, stopped: true, reason: 'Site asked us to stop', changed_by: 'admin-1', changed_at: '2026-12-14T10:00:00Z' };
    show();
    expect(await screen.findByRole('button', { name: 'Lift the stop' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Emergency stop' })).toBeNull();
  });

  it('with ads switched off it says so and offers no ad action', async () => {
    controls = { ...controls, ads_mode: 'off' };
    show();
    await waitFor(() => expect(document.querySelector('[data-toast-id]')?.textContent).toContain('Ads are switched off here'));
    // A card at the bottom-left, not a box in the page.
    expect(screen.queryAllByText('Ads are switched off here').filter((el) => !el.closest('[data-toast-id], [data-astryx-live-region]'))).toHaveLength(0);
    await screen.findByLabelText('Ad runs');
    expect(screen.queryByRole('link', { name: 'Run a post as an ad' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Emergency stop' })).toBeNull();
  });

  it('an administrator sees the spend of the set with its pacing alert, and the study ad settings', async () => {
    account = { status: 200, body: fx.ad_account_bound_test_only.body };
    show();
    expect(await screen.findByText(/Knee OA study - awareness - Dec is spending ahead of budget/)).toBeTruthy();
    expect(screen.getAllByText('$212.35').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Not available yet: Comes after 15 Dec/).length).toBeGreaterThan(0);
    cleanup();
    show('/marketing/ads/accounts');
    const settings = await screen.findByLabelText('Study ad settings');
    expect(await within(settings).findByDisplayValue('IRB-2026-0417')).toBeTruthy();
    expect(within(settings).getByDisplayValue('1500.00')).toBeTruthy();
  });

  it('says enrolled people come once recruitment is live: NOT_REPORTED from NRC-54, and nothing from an older API', async () => {
    account = { status: 200, body: fx.ad_account_bound_test_only.body };
    show();
    const totals = await screen.findByLabelText('Other figures');
    expect(within(totals).getByText('Enrolled')).toBeTruthy();
    expect(within(totals).getByText('Shown once recruitment is live')).toBeTruthy();
    cleanup();
    server.use(mock.get(`${BASE}/social-sets/:id/ad-spend`, () => HttpResponse.json(recruitment.ad_spend_summary_stale_after_a_failed_sync.body)));
    show();
    expect(within(await screen.findByLabelText('Other figures')).getByText('Shown once recruitment is live')).toBeTruthy();
    expect(screen.getAllByText('$212.35').length).toBeGreaterThan(0);
  });

  it('with API #90, saves the cap with an empty IRB number, sent as null (NRC-65)', async () => {
    flags.optionalIrbInDev = false;
    account = { status: 200, body: fx.ad_account_bound_test_only.body };
    server.use(mock.put(`${BASE}/studies/:id/ad-settings`, async ({ request }) => {
      sent.push({ method: 'PUT', path: new URL(request.url).pathname, body: await request.json(), key: null });
      return HttpResponse.json({ ...runs.study_ad_settings.body, irb_number: null, version: 3 });
    }));
    show('/marketing/ads/accounts');
    const settings = screen.getByLabelText('Study ad settings');
    expect(within(settings).getByText(/The IRB number is optional/)).toBeTruthy();
    const irb = await within(settings).findByDisplayValue('IRB-2026-0417');
    fireEvent.change(irb, { target: { value: '' } });
    fireEvent.click(within(settings).getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ irb_number: null, monthly_spend_cap: 150000 }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Study ad settings saved', 'done', expect.any(String)));
  });

  // Vishnu's review of web PR #27: until API #90 ships, a real build never sends a blank IRB number.
  it('before API #90, keeps the IRB number required and never sends it blank', async () => {
    account = { status: 200, body: fx.ad_account_bound_test_only.body };
    show('/marketing/ads/accounts');
    const settings = screen.getByLabelText('Study ad settings');
    expect(within(settings).queryByText(/The IRB number is optional/)).toBeNull();
    const irb = await within(settings).findByDisplayValue('IRB-2026-0417');
    expect(within(settings).queryByLabelText(/IRB number \(optional\)/)).toBeNull();
    fireEvent.change(irb, { target: { value: '' } });
    fireEvent.change(within(settings).getByDisplayValue('1500.00'), { target: { value: '1600.00' } });
    const saveButton = within(settings).getByRole('button', { name: 'Save settings' });
    expect(saveButton.hasAttribute('disabled') || saveButton.getAttribute('aria-disabled') === 'true').toBe(true);
    fireEvent.click(saveButton);
    expect(sent.find((s) => s.method === 'PUT')).toBeUndefined();
  });

  // If the flag is turned off against an API before #90: its refusal shows, and nothing says saved.
  it('an API before #90 refusing a cap without an IRB number shows the refusal and no saved message', async () => {
    flags.optionalIrbInDev = false;
    account = { status: 200, body: fx.ad_account_bound_test_only.body };
    server.use(mock.put(`${BASE}/studies/:id/ad-settings`, async ({ request }) => {
      sent.push({ method: 'PUT', path: new URL(request.url).pathname, body: await request.json(), key: null });
      // The API's ErrorBody shape; the words are an example, not the old API's exact text.
      return HttpResponse.json({ code: 'VALIDATION_ERROR', message: 'irb_number: Input should be a valid string.', request_id: 'req-test-irb', details: null, retryable: false }, { status: 422 });
    }));
    show('/marketing/ads/accounts');
    const settings = screen.getByLabelText('Study ad settings');
    fireEvent.change(await within(settings).findByDisplayValue('IRB-2026-0417'), { target: { value: '' } });
    fireEvent.click(within(settings).getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ irb_number: null }));
    // The refusal is a toast (14 Dec 2026), with the API's reference.
    expect(await within(screen.getByRole('region', { name: 'Notifications' })).findByText(/Reference: req-test-irb/)).toBeTruthy();
    expect(toast).not.toHaveBeenCalledWith('Study ad settings saved', expect.anything(), expect.anything());
  });

  it('Connect starts the ads login with the set page as return path and sends the browser to Meta', async () => {
    show('/marketing/ads/accounts');
    fireEvent.click(await screen.findByRole('button', { name: 'Connect ad account' }));
    // loginTarget (accounts/accountRules) passes on the address as a parsed https URL.
    await waitFor(() => expect(goToMeta).toHaveBeenCalledWith(new URL(fx.meta_ads_connect_started.body.authorization_url).toString()));
    expect(sent[0]).toMatchObject({ method: 'POST', path: '/v1/marketing/integrations/meta/ads/connect', body: { return_path: `/marketing/ads/sets/${SET}` } });
    expect(sent[0].key).toMatch(/^meta_[0-9a-f]{32}$/);
  });

  it('says the server cannot connect ad accounts yet when PR #55 is not deployed', async () => {
    server.use(mock.post(`${BASE}/integrations/meta/ads/connect`, () => HttpResponse.json({ code: 'NOT_FOUND', message: 'Not Found' }, { status: 404 })));
    show('/marketing/ads/accounts');
    fireEvent.click(await screen.findByRole('button', { name: 'Connect ad account' }));
    expect(await screen.findByText('This server cannot connect ad accounts yet. Nothing was changed.')).toBeTruthy();
    expect(goToMeta).not.toHaveBeenCalled();
  });

  it('a connected ad account shows its state, details, and the rejected ads the health check found', async () => {
    account = { status: 200, body: fx.ad_account_bound_test_only.body };
    show('/marketing/ads/accounts');
    expect(await screen.findByText('NRC Staging Sandbox')).toBeTruthy();
    expect(screen.getByText('Test only')).toBeTruthy();
    expect(screen.getByText(/The Meta app is in development mode/)).toBeTruthy();
    expect(screen.getByText('$0.00 spent · no spending cap')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    expect(await screen.findByText('Meta rejected 1 ad recently')).toBeTruthy();
    expect(screen.getByText('Sleep study recruitment - draft A')).toBeTruthy();
    expect(sent.at(-1)).toMatchObject({ method: 'POST', path: `/v1/marketing/social-sets/${SET}/ad-account/check` });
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

  it('other roles see a note instead of the ad account, and no administrator figures are asked for', async () => {
    caps = new Set(['publication:manage']);
    show();
    await screen.findByLabelText('Ad runs');
    cleanup();
    show('/marketing/ads/accounts');
    expect(await screen.findByText(/An administrator connects NRC's Meta ad account here/)).toBeTruthy();
    expect(seen.filter((s) => /ad-account|ad-spend|ad-campaigns|ad-settings|social-sets/.test(s))).toEqual([]);
  });

  it('another approver activates a paused ad with If-Match "<version>"; the history says who did what', async () => {
    const run = runs.ad_run_created_paused.body;
    server.use(
      mock.get(`${BASE}/ad-runs/:id`, () => HttpResponse.json(run)),
      mock.get(`${BASE}/ad-runs/:id/events`, () => HttpResponse.json(runs.ad_run_events.body)),
      mock.post(`${BASE}/ad-runs/:id/activate`, ({ request }) => {
        sent.push({ method: 'POST', path: new URL(request.url).pathname, body: request.headers.get('If-Match'), key: null });
        return HttpResponse.json({ ...run, state: 'ACTIVE', version: run.version + 1, activated_by: 'reviewer-sub-2c91', activated_at: '2026-12-15T13:55:42Z' });
      }),
    );
    show(`/marketing/ads/runs/${run.ad_run_id}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Activate' }));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ path: `/v1/marketing/ad-runs/${run.ad_run_id}/activate`, body: `"${run.version}"` }));
    expect(toast).toHaveBeenCalledWith('Ad activated', 'done', expect.any(String));
    expect((await screen.findAllByText('System')).length).toBeGreaterThan(0);
  });

  it('the person who created the ad is not offered Activate', async () => {
    const run = { ...runs.ad_run_created_paused.body, created_by: 'reviewer-sub-2c91' };
    server.use(
      mock.get(`${BASE}/ad-runs/:id`, () => HttpResponse.json(run)),
      mock.get(`${BASE}/ad-runs/:id/events`, () => HttpResponse.json({ items: [] })),
    );
    show(`/marketing/ads/runs/${run.ad_run_id}`);
    // A toast at the bottom-right (PageNotice): its title, with the rest behind Read more.
    await waitFor(() => expect([...document.querySelectorAll('[data-toast-id]')].map((el) => el.textContent).join(' ')).toContain('Waiting for a second person'));
    expect(screen.queryByRole('button', { name: 'Activate' })).toBeNull();
  });

  it('keeps the card a labelled region', async () => {
    show('/marketing/ads/accounts');
    await screen.findByText(/No ad account is connected/);
    expect(screen.getByLabelText('Ad account')).toBeTruthy();
    expect(screen.getByText(/No ad account is connected to Brand North/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect ad account' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: /Social set/ })).toBeTruthy();
  });
});
