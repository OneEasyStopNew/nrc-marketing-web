// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { http as mock, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { configureHttp } from '@/api/http';
import fx from '@/api/__fixtures__/metaAdAccounts.nrc51.json';
import { MetaPolicyAlerts } from './MetaPolicyAlerts';

/**
 * NRC-70 against the backend's own sample responses (NRC-51): the health check's rejected ad and
 * Meta's reason reach Home, and the weekly reminder can be put away for the week.
 */

const BASE = 'http://api.test/v1/marketing';
const SET = fx.ad_account_health_with_rejection.body.ad_account.social_set_id;
const OTHER = 'b4f6d8e0-2c3a-4b7d-9f1e-3a5b7d9f1c22';
const set = (id: string, name: string) => ({ id, name, description: null, account_count: 1, permission: null, created_by: 'admin-1', created_at: '2026-12-01T09:30:00Z', updated_at: '2026-12-01T09:30:00Z' });

let roles: string[] = ['admin'];
let caps = new Set(['membership:manage']);
vi.mock('@/auth/AuthProvider', () => ({
  useSession: () => ({ me: { user_id: 'user-1' }, context: { roles, tenant: { tenant_id: 'tenant-1', name: 'Synthetic org' } } }),
  useAuth: () => ({ can: (c: string) => caps.has(c), mode: 'cognito' }),
}));

const server = setupServer();
const seen: string[] = [];
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
  server.events.on('request:start', ({ request }) => { seen.push(`${request.method} ${new URL(request.url).pathname.replace('/v1/marketing', '')}`); });
  configureHttp({ baseUrl: BASE, fetch: (...a) => fetch(...a), tokens: null, tenantId: null });
});
afterAll(() => server.close());

beforeEach(() => {
  roles = ['admin']; caps = new Set(['membership:manage']);
  seen.length = 0; localStorage.clear();
  const disconnected = { ...fx.ad_account_health_with_rejection.body.ad_account, social_set_id: OTHER, state: 'DISCONNECTED' };
  server.use(
    mock.get(`${BASE}/social-sets`, () => HttpResponse.json({ items: [set(SET, 'Brand North'), set(OTHER, 'Brand South')], next_cursor: null })),
    mock.get(`${BASE}/social-sets/${SET}/ad-account`, () => HttpResponse.json(fx.ad_account_health_with_rejection.body.ad_account)),
    mock.get(`${BASE}/social-sets/${OTHER}/ad-account`, () => HttpResponse.json(disconnected)),
    mock.post(`${BASE}/social-sets/${SET}/ad-account/check`, () => HttpResponse.json(fx.ad_account_health_with_rejection.body)),
  );
});
afterEach(() => { server.resetHandlers(); cleanup(); });

const view = (client = new QueryClient()) => render(
  <QueryClientProvider client={client}><MemoryRouter><MetaPolicyAlerts /></MemoryRouter></QueryClientProvider>,
);

describe('Meta policy alerts (NRC-70)', () => {
  it("shows Meta's rejected ad with Meta's reason to an administrator", async () => {
    view();
    expect(await screen.findByText('Meta rejected 1 ad in Brand North')).toBeTruthy();
    const ad = fx.ad_account_health_with_rejection.body.recent_rejections[0];
    expect(screen.getByText(ad.name)).toBeTruthy();
    expect(screen.getByText(ad.reasons[0])).toBeTruthy();
    expect(screen.getByRole('link', { name: /Review the rules/ }).getAttribute('href')).toBe('https://transparency.meta.com/policies/ad-standards/');
  });

  it('does not ask Meta about a disconnected ad account, and checks once per visit window', async () => {
    const client = new QueryClient();
    view(client);
    await screen.findByText('Meta rejected 1 ad in Brand North');
    expect(seen.filter((r) => r.startsWith('POST'))).toEqual([`POST /social-sets/${SET}/ad-account/check`]);
    cleanup();
    view(client);
    await screen.findByText('Meta rejected 1 ad in Brand North');
    expect(seen.filter((r) => r.startsWith('POST'))).toHaveLength(1);
  });

  it('raises nothing when Meta reports no rejections', async () => {
    server.use(mock.post(`${BASE}/social-sets/${SET}/ad-account/check`, () => HttpResponse.json({ ...fx.ad_account_health_with_rejection.body, recent_rejections: [] })));
    view();
    await waitFor(() => expect(seen).toContain(`POST /social-sets/${SET}/ad-account/check`));
    expect(screen.queryByText(/Meta rejected/)).toBeNull();
    expect(screen.getByText("Weekly check: Meta's ad rules")).toBeTruthy();
  });

  it('gives a policy administrator the weekly reminder only, without calling the admin-only check', async () => {
    roles = ['policy_admin']; caps = new Set(['policy:manage']);
    view();
    expect(screen.getByText("Weekly check: Meta's ad rules")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toEqual([]);
  });

  it('hides the weekly reminder until next week once done', () => {
    roles = ['policy_admin']; caps = new Set();
    view();
    fireEvent.click(screen.getByRole('button', { name: 'Done for this week' }));
    expect(screen.queryByText("Weekly check: Meta's ad rules")).toBeNull();
    cleanup();
    view();
    expect(screen.queryByText("Weekly check: Meta's ad rules")).toBeNull();
  });

  it('shows nothing to a creator', () => {
    roles = ['creator']; caps = new Set(['creative:write']);
    const { container } = view();
    expect(container.textContent).toBe('');
    expect(seen).toEqual([]);
  });
});
