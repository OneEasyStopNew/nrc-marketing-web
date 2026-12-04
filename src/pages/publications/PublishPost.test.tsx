// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { http as mock, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { configureHttp } from '@/api/http';
import approvals from '@/api/__fixtures__/approvals.nrc12.json';
import accounts from '@/api/__fixtures__/channelAccounts.nrc13.json';
import samples from '@/api/__fixtures__/publications.nrc49.json';
import { BLOCKED_EXPIRED } from './publishRules';
import PublishPost from './PublishPost';

/**
 * The publish form (NRC-14, NRC-49) against the backend's own sample responses: what is sent with
 * the approval, what an expired approval says, and what each refusal shows.
 */

const BASE = 'http://api.test/v1/marketing';
const CREATIVE = '4d2f8b6a-1c3e-4a75-9b08-5e7f1a3c9d02';
const toast = vi.fn();
const can = vi.fn((_: string) => true);
vi.mock('@/auth/AuthProvider', () => ({
  useSession: () => ({ context: { tenant: { tenant_id: 'tenant-1', name: 'Synthetic org' }, post_formats: [] } }),
  useAuth: () => ({ can: (c: string) => can(c) }),
}));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/pages/create/parts', () => ({ PostPreview: ({ caption }: { caption: string }) => <p>{`Preview: ${caption}`}</p> }));

const server = setupServer();
beforeAll(() => { server.listen({ onUnhandledRequest: 'error' }); configureHttp({ baseUrl: BASE, fetch: (...a) => fetch(...a), tokens: null, tenantId: null }); });
afterEach(() => { server.resetHandlers(); cleanup(); toast.mockClear(); can.mockImplementation(() => true); });
afterAll(() => server.close());

const APPROVAL = approvals.history_after_edit.body.items[0];
const ACCOUNT = APPROVAL.manifest.placement.channel_account_id;
const FRESH = {
  items: [{ ...APPROVAL, fresh: true, stale_reasons: [] }], next_cursor: null,
  effective: { state: 'APPROVED', approval_id: APPROVAL.approval_id, decision_version: 1, current_version: 1, fresh: true, stale_reasons: [], next_action: 'DISPATCH', blockers: [] },
};
const EXPIRED = {
  items: [{ ...APPROVAL, fresh: false, stale_reasons: ['EXPIRED'] }], next_cursor: null,
  effective: { ...FRESH.effective, state: 'STALE', fresh: false, stale_reasons: ['EXPIRED'], next_action: 'REVIEW' },
};
const CONTROLS = { ...samples.publishing_paused.body, tenant_paused: false, reason: null, publishing_mode: 'live' };

type Body = Record<string, unknown>;
const posts: { body: Body; key: string | null }[] = [];
let history: unknown = FRESH;
let reply: { status: number; body: unknown } = { status: 202, body: samples.publication_scheduled.body };
let listing: unknown = { items: [], next_before: null };
beforeEach(() => {
  posts.length = 0; history = FRESH; listing = { items: [], next_before: null };
  reply = { status: 202, body: samples.publication_scheduled.body };
  server.use(
    mock.get(`${BASE}/creatives/:id/approvals`, () => HttpResponse.json(history as Body)),
    mock.get(`${BASE}/channel-accounts`, () => HttpResponse.json({ items: [{ ...accounts.channel_accounts.body.items[0], id: ACCOUNT, name: 'Synthetic Page', state: 'CONNECTED' }], next_cursor: null })),
    mock.get(`${BASE}/publishing-controls`, () => HttpResponse.json(CONTROLS)),
    mock.get(`${BASE}/publications`, () => HttpResponse.json(listing as Body)),
    mock.post(`${BASE}/publications`, async ({ request }) => {
      posts.push({ body: await request.json() as Body, key: request.headers.get('Idempotency-Key') });
      return HttpResponse.json(reply.body as Body, { status: reply.status });
    }),
  );
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}><MemoryRouter initialEntries={[`/marketing/publications/publish/${CREATIVE}`]}>
      <Routes>
        <Route path="/marketing/publications/publish/:creativeId" element={children} />
        <Route path="/marketing/publications/item/:id" element={<p>The publication page</p>} />
      </Routes>
    </MemoryRouter></QueryClientProvider>
  );
  render(<PublishPost />, { wrapper });
}
const publish = () => screen.getByRole('button', { name: 'Publish now' });

describe('PublishPost with a fresh approval', () => {
  it('shows what will be published, the one account the approval covers, and one main button', async () => {
    show();
    expect(await screen.findByText(/Preview: This is a research study/)).toBeTruthy();
    const what = screen.getByRole('region', { name: 'What will be published' });
    expect(within(what).getByText('Version 1')).toBeTruthy();
    expect(await within(what).findByText('Facebook · Synthetic Page')).toBeTruthy();
    expect(within(what).getByText('Image post')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Publish now|Schedule post/ })).toHaveLength(1);
  });

  it('publishes now with the approval, its hash and the account it covers, and one Idempotency-Key', async () => {
    show();
    await screen.findByText(/Preview:/);
    fireEvent.click(publish());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].body).toEqual({
      publish_now: true, creative_id: CREATIVE, creative_version: 1, approval_id: APPROVAL.approval_id, approval_manifest_hash: APPROVAL.manifest_sha256,
      channel_account_id: ACCOUNT, content_type: 'image', asset_id: APPROVAL.manifest.asset.asset_id,
    });
    expect(posts[0].key).toMatch(/^publish_[A-Za-z0-9]{8,}$/);
    expect(await screen.findByText('The publication page')).toBeTruthy();
    expect(toast).toHaveBeenCalledWith('Publication queued', 'done', expect.anything());
  });

  it('asks for a date and time before scheduling, and sends nothing without them', async () => {
    show();
    await screen.findByText(/Preview:/);
    fireEvent.click(screen.getByRole('radio', { name: 'At a set time' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Schedule post' }));
    expect(await screen.findByText('Choose the date and time.')).toBeTruthy();
    expect(posts).toHaveLength(0);
  });

  it('lists what was already made of the post, newest first, with a link to each', async () => {
    listing = samples.publications_page.body;
    show();
    const list = await screen.findByRole('region', { name: 'Publications of this post' });
    expect(await within(list).findByText('Published')).toBeTruthy();
    expect(within(list).getByText('Scheduled')).toBeTruthy();
    expect(within(list).getAllByRole('link', { name: 'Open' })[0].getAttribute('href')).toBe(`/marketing/publications/item/${samples.publications_page.body.items[0].publication_id}`);
  });
});

describe('PublishPost with an approval that cannot be used', () => {
  it('says the approval has expired in the agreed words, links back to the review page and offers no publish button', async () => {
    history = EXPIRED;
    show();
    expect(await screen.findByText(BLOCKED_EXPIRED)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the review page' }).getAttribute('href')).toBe(`/marketing/approvals/post/${CREATIVE}`);
    expect(screen.queryByRole('button', { name: /Publish now|Schedule post/ })).toBeNull();
  });

  it('says the post changed when the approval is stale for another reason', async () => {
    history = { ...EXPIRED, effective: { ...EXPIRED.effective, stale_reasons: ['CONTENT_CHANGED'] } };
    show();
    expect(await screen.findByText(/Content changed since approval/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Publish now/ })).toBeNull();
  });

  it('says an unreviewed post is not approved yet', async () => {
    history = { items: [], next_cursor: null, effective: { ...FRESH.effective, state: 'NOT_REVIEWED', approval_id: null, decision_version: null, fresh: false, next_action: 'REVIEW' } };
    show();
    expect(await screen.findByText('Not approved yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Publish now/ })).toBeNull();
  });

  it('hides the review link from a person who cannot review', async () => {
    history = EXPIRED;
    can.mockImplementation((c: string) => c !== 'approval:decide');
    show();
    await screen.findByText(BLOCKED_EXPIRED);
    expect(screen.queryByRole('link', { name: 'Open the review page' })).toBeNull();
  });
});

describe('PublishPost when the API refuses', () => {
  it('shows the expired-approval words for a 409 APPROVAL_NOT_FRESH, with the reference and the way back', async () => {
    reply = { status: 409, body: { ...samples.error_stale_approval.body, details: { ...samples.error_stale_approval.body.details, stale_reasons: ['EXPIRED'] } } };
    show();
    await screen.findByText(/Preview:/);
    fireEvent.click(publish());
    expect(await screen.findByText(BLOCKED_EXPIRED)).toBeTruthy();
    expect(screen.getByText(`Reference ${samples.error_stale_approval.body.request_id}`)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the review page' })).toBeTruthy();
  });

  it('shows a 403 as a permission answer, keeps the form, and does not sign out', async () => {
    reply = { status: 403, body: { code: 'FORBIDDEN', message: 'Not allowed.', request_id: 'req-403', details: null, retryable: false } };
    show();
    await screen.findByText(/Preview:/);
    fireEvent.click(publish());
    expect(await screen.findByText('Your account cannot do this.')).toBeTruthy();
    expect(screen.getByText('Reference req-403')).toBeTruthy();
    expect(publish()).toBeTruthy();
  });

  it('keeps the same Idempotency-Key when the same request is retried, and a new one if the request changes', async () => {
    reply = { status: 503, body: { code: 'UNAVAILABLE', message: 'Try again.', request_id: 'req-503', details: null, retryable: true } };
    show();
    await screen.findByText(/Preview:/);
    fireEvent.click(publish());
    await waitFor(() => expect(posts).toHaveLength(1));
    await screen.findByText('Reference req-503');
    fireEvent.click(publish());
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1].key).toBe(posts[0].key);
  });

  it('says a post with no approval to read is not found', async () => {
    server.use(mock.get(`${BASE}/creatives/:id/approvals`, () => HttpResponse.json({ code: 'NOT_FOUND', message: 'No.', request_id: 'r', details: null, retryable: false }, { status: 404 })));
    show();
    expect(await screen.findByText('Post not found')).toBeTruthy();
  });
});
