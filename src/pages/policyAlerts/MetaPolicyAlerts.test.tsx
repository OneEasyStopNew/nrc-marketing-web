// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { http as mock, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { configureHttp } from '@/api/http';
import fx from '@/api/__fixtures__/policyAlerts.nrc70.json';
import { MetaPolicyAlerts } from './MetaPolicyAlerts';

/**
 * NRC-70 against the API's own sample responses (PR #126, contracts/examples/policy_alerts.json).
 * Home only reads the server's alerts and reminder and records dismissals: it never asks Meta.
 */

const BASE = 'http://api.test/v1/marketing';
const listed = fx.list_with_open_resolved_and_dismissed_alerts.body;
// GET without include_dismissed: the server leaves dismissed alerts out.
const openList = { ...listed, items: listed.items.filter((a) => a.dismissed_at === null) };

let roles: string[] = ['admin'];
vi.mock('@/auth/AuthProvider', () => ({
  useSession: () => ({ me: { user_id: 'user-1' }, context: { roles, tenant: { tenant_id: 'tenant-1', name: 'Synthetic org' } } }),
  useAuth: () => ({ can: () => true, mode: 'cognito' }),
}));
const toast = vi.fn();
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast }) }));

const server = setupServer();
const seen: string[] = [];
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
  server.events.on('request:start', ({ request }) => {
    const u = new URL(request.url);
    seen.push(`${request.method} ${u.pathname.replace('/v1/marketing', '')}${u.search}`);
  });
  configureHttp({ baseUrl: BASE, fetch: (...a) => fetch(...a), tokens: null, tenantId: null });
});
afterAll(() => server.close());

let current = openList;
beforeEach(() => {
  roles = ['admin']; seen.length = 0; toast.mockClear(); current = openList;
  server.use(
    mock.get(`${BASE}/policy-alerts`, () => HttpResponse.json(current)),
    mock.post(`${BASE}/policy-alerts/:id/dismiss`, ({ params }) => {
      current = { ...current, items: current.items.filter((a) => a.id !== params.id) };
      return HttpResponse.json(fx.dismissed_alert.body);
    }),
    mock.post(`${BASE}/policy-review-reminder/dismiss`, () => {
      current = { ...current, reminder: fx.reminder_after_dismissal.body };
      return HttpResponse.json(fx.reminder_after_dismissal.body);
    }),
  );
});
afterEach(() => { server.resetHandlers(); cleanup(); });

const view = () => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter><MetaPolicyAlerts /></MemoryRouter></QueryClientProvider>,
);

describe('Meta policy alerts (NRC-70, API #126)', () => {
  it("shows each open alert with Meta's reasons, and the weekly reminder when it is due", async () => {
    view();
    const open = listed.items[0];
    expect(await screen.findByText(`Meta rejected the ad "${open.ad_name}"`)).toBeTruthy();
    for (const reason of open.reasons) expect(screen.getByText(reason)).toBeTruthy();
    expect(screen.getByText(`Meta accepts "${listed.items[1].ad_name}" again`)).toBeTruthy();
    expect(screen.queryByText(new RegExp(listed.items[2].ad_name))).toBeNull();
    expect(screen.getByText("Weekly check: Meta's ad rules")).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /Review the rules/ })[0].getAttribute('href')).toBe(listed.review_links[0].url);
  });

  it('only reads from the API: no Meta check, whatever happens on the page', async () => {
    view();
    await screen.findByText("Weekly check: Meta's ad rules");
    expect(seen).toEqual(['GET /policy-alerts?limit=20']);
  });

  it('dismissing an alert records it on the server and the list reloads without it', async () => {
    view();
    const open = listed.items[0];
    await screen.findByText(`Meta rejected the ad "${open.ad_name}"`);
    fireEvent.click(screen.getAllByRole('button', { name: 'Dismiss' })[0]);
    await waitFor(() => expect(screen.queryByText(`Meta rejected the ad "${open.ad_name}"`)).toBeNull());
    expect(seen).toContain(`POST /policy-alerts/${open.id}/dismiss`);
  });

  it('"Done for this week" is saved per login on the server, so it holds across reloads and devices', async () => {
    view();
    fireEvent.click(await screen.findByRole('button', { name: 'Done for this week' }));
    await waitFor(() => expect(screen.queryByText("Weekly check: Meta's ad rules")).toBeNull());
    expect(seen).toContain('POST /policy-review-reminder/dismiss');
    cleanup();
    view();
    await screen.findByText(`Meta rejected the ad "${listed.items[0].ad_name}"`);
    expect(screen.queryByText("Weekly check: Meta's ad rules")).toBeNull();
  });

  it.each([404, 501])('shows nothing while the API does not have the endpoint yet (%i)', async (status) => {
    server.use(mock.get(`${BASE}/policy-alerts`, () => HttpResponse.json({ code: 'NOT_FOUND', message: 'Not available', request_id: 'r' }, { status })));
    const { container } = view();
    await waitFor(() => expect(seen).toEqual(['GET /policy-alerts?limit=20']));
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe('');
  });

  it('says so when the alerts fail to load for another reason', async () => {
    server.use(mock.get(`${BASE}/policy-alerts`, () => HttpResponse.json({ code: 'INTERNAL', message: 'x', request_id: 'r' }, { status: 500 })));
    view();
    expect(await screen.findByText('Meta policy alerts could not be loaded')).toBeTruthy();
  });

  it('gives a policy administrator the same alerts', async () => {
    roles = ['policy_admin'];
    view();
    expect(await screen.findByText("Weekly check: Meta's ad rules")).toBeTruthy();
  });

  it('shows nothing and asks nothing for a creator', () => {
    roles = ['creator'];
    const { container } = view();
    expect(container.textContent).toBe('');
    expect(seen).toEqual([]);
  });
});
