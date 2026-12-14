// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { http as mock, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { configureHttp } from '@/api/http';
import type { PublicationRead } from '@/api/publications';
import samples from '@/api/__fixtures__/publications.nrc49.json';
import { BLOCKED_EXPIRED } from './publishRules';
import PublicationDetail from './PublicationDetail';

/**
 * One publication (NRC-14, NRC-49) against the backend's own samples: the words for each state, the
 * one action each state calls for, and what is sent with it (If-Match, Idempotency-Key).
 */

const BASE = 'http://api.test/v1/marketing';
const toast = vi.fn();
vi.mock('@/auth/AuthProvider', () => ({
  useSession: () => ({ context: { tenant: { tenant_id: 'tenant-1', name: 'Synthetic org' }, post_formats: [] } }),
  useAuth: () => ({ can: () => true }),
}));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast }) }));

// jsdom has no <dialog> methods; the dialogs of the page need them.
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };

const server = setupServer();
beforeAll(() => { server.listen({ onUnhandledRequest: 'error' }); configureHttp({ baseUrl: BASE, fetch: (...a) => fetch(...a), tokens: null, tenantId: null }); });
afterEach(() => { server.resetHandlers(); cleanup(); toast.mockClear(); });
afterAll(() => server.close());

type Pub = PublicationRead;
/** The samples predate #93's batch_id; the app reads a missing one as null. */
const asPub = (body: unknown): Pub => ({ ...(body as Omit<Pub, 'batch_id'>), batch_id: null });
const scheduled = asPub(samples.publication_scheduled.body);
const blocked: Pub = {
  ...scheduled, state: 'BLOCKED', state_code: 'APPROVAL_NOT_FRESH', state_message: 'The approval is no longer fresh (EXPIRED).', version: 2,
  attempts: [{ ...scheduled.attempts[0], state: 'BLOCKED', failure_code: 'APPROVAL_NOT_FRESH', failure_message: 'The approval is no longer fresh (EXPIRED).' }],
};
const failed: Pub = { ...blocked, state_code: 'PROVIDER_REJECTED', state_message: 'Meta refused the post.', state: 'FAILED' };
const unknown = asPub(samples.publication_unknown.body);
const simulated = asPub(samples.publication_published_simulated.body);
const live = asPub(samples.publication_published.body);

const PUB = scheduled.publication_id;
const CONTROLS = { ...samples.publishing_paused.body, tenant_paused: false, reason: null, publishing_mode: 'live' };
const calls: { path: string; body: unknown; ifMatch: string | null; key: string | null }[] = [];
let current: unknown = scheduled;
let gets = 0;
let answer: { status: number; body: unknown } | null = null;

beforeEach(() => {
  calls.length = 0; gets = 0; answer = null; current = scheduled;
  server.use(
    mock.get(`${BASE}/publications/:id`, () => { gets += 1; return HttpResponse.json(current as Record<string, unknown>); }),
    mock.get(`${BASE}/publishing-controls`, () => HttpResponse.json(CONTROLS)),
    mock.post(`${BASE}/publications/:id/:action`, async ({ request, params }) => {
      const text = await request.text();
      calls.push({ path: String(params.action), body: text ? JSON.parse(text) : undefined, ifMatch: request.headers.get('If-Match'), key: request.headers.get('Idempotency-Key') });
      return HttpResponse.json((answer?.body ?? current) as Record<string, unknown>, { status: answer?.status ?? 200 });
    }),
  );
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}><MemoryRouter initialEntries={[`/marketing/publications/item/${PUB}`]}>
      <Routes><Route path="/marketing/publications/item/:publicationId" element={children} /></Routes>
    </MemoryRouter></QueryClientProvider>
  );
  render(<PublicationDetail />, { wrapper });
}

describe('a BLOCKED publication with APPROVAL_NOT_FRESH', () => {
  it('says the approval has expired in the agreed words, links to the review page and offers Retry', async () => {
    current = blocked;
    show();
    expect(await screen.findByText(BLOCKED_EXPIRED)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the review page' }).getAttribute('href')).toBe(`/marketing/approvals/post/${scheduled.creative_id}`);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reconcile' })).toBeNull();
    expect(screen.getAllByText('Blocked').length).toBeGreaterThan(0);
  });

  it('retries with If-Match "<version>" and an Idempotency-Key', async () => {
    current = blocked;
    answer = { status: 202, body: { ...blocked, state: 'QUEUED', state_code: null, version: 3 } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ path: 'retry', ifMatch: '"2"' });
    expect(calls[0].key).toMatch(/^publish_/);
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Retry queued', 'done', expect.anything()));
  });

  it('on 412 VERSION_CONFLICT says someone changed it first, shows the reference and loads the publication again', async () => {
    current = blocked;
    answer = { status: 412, body: { code: 'VERSION_CONFLICT', message: 'Version changed.', request_id: 'req-412', details: { current_version: 4 }, retryable: false } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/Someone changed this publication first/)).toBeTruthy();
    expect(screen.getByText('Reference req-412')).toBeTruthy();
    await waitFor(() => expect(gets).toBeGreaterThan(1));
  });

  it('on a retry refused because the approval has expired, shows the same words', async () => {
    current = blocked;
    answer = { status: 409, body: { ...samples.error_stale_approval.body, details: { reason: 'APPROVAL_NOT_FRESH', stale_reasons: ['EXPIRED'] } } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getAllByText(BLOCKED_EXPIRED).length).toBeGreaterThan(1));
  });
});

describe('a FAILED publication', () => {
  it('shows why and offers Retry', async () => {
    current = failed;
    show();
    expect(await screen.findByText(/Meta refused the post/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});

describe('an UNKNOWN publication', () => {
  it('may already be live: it offers Reconcile, never Retry, and says so with the risk', async () => {
    current = unknown;
    show();
    expect(await screen.findByText(/may already be on the Page/)).toBeTruthy();
    expect(screen.getByText(/remove it on the Facebook Page if needed/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reconcile' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel publication' })).toBeNull();
  });

  it('asks what was checked before a person confirms an outcome, then sends the resolution', async () => {
    current = unknown;
    answer = { status: 202, body: { ...unknown, state: 'FAILED', version: 5 } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Reconcile' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'I checked the Page and the post is not there' }));
    fireEvent.click(screen.getByRole('button', { name: 'Record outcome' }));
    expect(await screen.findByText('Say what you checked, in 10 to 500 characters.')).toBeTruthy();
    expect(calls).toHaveLength(0);
    fireEvent.change(screen.getByRole('textbox', { name: /What you checked/ }), { target: { value: 'Checked the Page: it is not there.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record outcome' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ path: 'reconcile', ifMatch: null, body: { resolution: 'confirmed_not_published', provider_post_id: null, note: 'Checked the Page: it is not there.' } });
    expect(calls[0].key).toMatch(/^publish_/);
  });

  it('a lookup with no Meta id on record tells the person to check the Page', async () => {
    current = unknown;
    answer = { status: 409, body: { code: 'RECONCILE_NEEDS_REVIEW', message: 'No id.', request_id: 'req-rn', details: null, retryable: false } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Reconcile' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Record outcome' }));
    expect(await screen.findByText(/Check the Facebook Page yourself/)).toBeTruthy();
    expect(screen.getByText('Reference req-rn')).toBeTruthy();
  });
});

describe('a SCHEDULED publication', () => {
  it('offers Reschedule as the main action and Cancel, and nothing else', async () => {
    show();
    expect(await screen.findByRole('button', { name: 'Reschedule' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel publication' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reconcile' })).toBeNull();
  });

  it('cancels after a confirmation, with If-Match "<version>"', async () => {
    answer = { status: 200, body: { ...scheduled, state: 'CANCELLED', version: 2 } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel publication' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/It will not be sent/)).toBeTruthy();
    expect(calls).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel publication' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ path: 'cancel', ifMatch: '"1"' });
  });

  it('shows the time as chosen with its zone, and the first attempt', async () => {
    show();
    expect(await screen.findByText(/2026-12-10 09:30 \(America\/New_York\)/)).toBeTruthy();
    const attempts = screen.getByRole('region', { name: 'Attempts' });
    expect(within(attempts).getByText('Attempt 1')).toBeTruthy();
    expect(within(attempts).getByText('Scheduled')).toBeTruthy();
  });
});

describe('a PUBLISHED publication', () => {
  it('a simulated one says nothing was posted and offers no link', async () => {
    current = simulated;
    show();
    expect(await screen.findByText(/Nothing was posted to Facebook/)).toBeTruthy();
    expect(screen.getAllByText('Published in the simulator').length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Open the post on Facebook' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Retry|Reconcile|Reschedule|Cancel publication/ })).toBeNull();
  });

  it('a real one links to the post on Facebook', async () => {
    current = live;
    show();
    const link = await screen.findByRole('link', { name: 'Open the post on Facebook' });
    expect(link.getAttribute('href')).toBe(live.permalink_url);
  });

  it('an image post offers Run as ad', async () => {
    current = { ...live, content_type: 'image' };
    show();
    await screen.findByRole('link', { name: 'Open the post on Facebook' });
    expect(screen.getByText('Run as ad')).toBeTruthy();
  });

  it('a text post does not offer Run as ad', async () => {
    current = { ...live, content_type: 'text', asset_id: null };
    show();
    await screen.findByRole('link', { name: 'Open the post on Facebook' });
    expect(screen.queryByText('Run as ad')).toBeNull();
  });
});

describe('a publication that is not there', () => {
  it('is said to be not found', async () => {
    server.use(mock.get(`${BASE}/publications/:id`, () => HttpResponse.json({ code: 'NOT_FOUND', message: 'No.', request_id: 'r', details: null, retryable: false }, { status: 404 })));
    show();
    expect(await screen.findByText('Publication not found')).toBeTruthy();
  });
});
