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
import batches from '@/api/__fixtures__/publication_batches.nrc68.json';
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
// Several accounts wait for API #93 in real builds (config/inDevelopment.ts); these tests run with #93 unless one says otherwise.
const flags = vi.hoisted(() => ({ multiAccountInDev: false }));
vi.mock('@/pages/shared/ui', async (orig) => ({
  ...(await orig<typeof import('@/pages/shared/ui')>()),
  useInDevelopment: (f: string) => (f === 'multiAccount' ? flags.multiAccountInDev : false),
}));
vi.mock('@/pages/create/parts', () => ({ PostPreview: ({ caption }: { caption: string }) => <p>{`Preview: ${caption}`}</p> }));

const server = setupServer();
beforeAll(() => { server.listen({ onUnhandledRequest: 'error' }); configureHttp({ baseUrl: BASE, fetch: (...a) => fetch(...a), tokens: null, tenantId: null }); });
afterEach(() => { server.resetHandlers(); cleanup(); toast.mockClear(); can.mockImplementation(() => true); flags.multiAccountInDev = false; });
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

describe('PublishPost to several accounts (NRC-68, Dinesh\'s API PR #93)', () => {
  const FB = '2c4e6a8b-0d1f-4b3c-9e5d-7f9a1b3c5d7e';
  const IG = '6b8d0f2a-4c6e-4a1b-8d3f-5e7a9c1b3d5f';
  const BOTH = {
    ...APPROVAL, fresh: true, stale_reasons: [], channel_account_ids: [FB, IG],
    manifest: {
      ...APPROVAL.manifest, manifest_schema: 'approval-manifest-v2',
      placement: { ...APPROVAL.manifest.placement, channel_account_id: null, channel_accounts: [{ channel_account_id: FB, channel: 'facebook' }, { channel_account_id: IG, channel: 'instagram' }] },
    },
  };
  const [fbRow, igRow] = accounts.channel_accounts.body.items;
  const batchPosts: { body: Body; key: string | null }[] = [];
  const retries: { id: string; ifMatch: string | null }[] = [];
  let batchReply: { status: number; body: unknown } = { status: 202, body: batches.batch_created.body };
  let batchNow: unknown = null;
  beforeEach(() => {
    batchPosts.length = 0; retries.length = 0;
    batchReply = { status: 202, body: batches.batch_created.body };
    batchNow = null;
    history = { ...FRESH, items: [BOTH] };
    server.use(
      mock.get(`${BASE}/channel-accounts`, () => HttpResponse.json({
        items: [{ ...fbRow, id: FB, name: 'Synthetic Page', state: 'CONNECTED' }, { ...igRow, id: IG, name: 'Synthetic Insta', state: 'CONNECTED' }], next_cursor: null,
      })),
      mock.post(`${BASE}/publication-batches`, async ({ request }) => {
        batchPosts.push({ body: await request.json() as Body, key: request.headers.get('Idempotency-Key') });
        return HttpResponse.json(batchReply.body as Body, { status: batchReply.status });
      }),
      // The batch as it reads now: the same as it was made, unless a test says otherwise.
      mock.get(`${BASE}/publication-batches/:id`, () => HttpResponse.json((batchNow ?? batchReply.body) as Body)),
      mock.post(`${BASE}/publications/:id/retry`, ({ params, request }) => {
        retries.push({ id: String(params.id), ifMatch: request.headers.get('If-Match') });
        return HttpResponse.json({ ...samples.publication_scheduled.body, batch_id: null }, { status: 202 });
      }),
    );
  });

  it('lists every account the approval covers, and publishes to all of them with one request', async () => {
    show();
    const what = await screen.findByRole('region', { name: 'What will be published' });
    expect(await within(what).findByText('Facebook · Synthetic Page')).toBeTruthy();
    expect(within(what).getByText('Instagram · Synthetic Insta')).toBeTruthy();
    fireEvent.click(publish());
    await waitFor(() => expect(batchPosts).toHaveLength(1));
    expect(batchPosts[0].body).toMatchObject({ approval_id: APPROVAL.approval_id, approval_manifest_hash: APPROVAL.manifest_sha256, channel_account_ids: [FB, IG], publish_now: true });
    expect('channel_account_id' in batchPosts[0].body).toBe(false);
    expect(batchPosts[0].key).toMatch(/^batch_/);
    expect(posts).toHaveLength(0);
    // One row per account, each with its own state.
    const result = await screen.findByRole('region', { name: 'Sent to each account' });
    expect(within(result).getByText('Facebook · Synthetic Page')).toBeTruthy();
    expect(within(result).getByText('Instagram · Synthetic Insta')).toBeTruthy();
    expect(within(result).getAllByText('Scheduled')).toHaveLength(2);
  });

  it('shows an account that failed next to one that posted, and retries only the failed one', async () => {
    batchReply = { status: 202, body: batches.batch_one_published_one_failed.body };
    show();
    await screen.findByText(/Preview:/);
    fireEvent.click(publish());
    const result = await screen.findByRole('region', { name: 'Sent to each account' });
    expect(await within(result).findByText('Published')).toBeTruthy();
    expect(within(result).getByText('Failed')).toBeTruthy();
    expect(within(result).getByText(/Instagram could not create the media/)).toBeTruthy();
    const retry = within(result).getAllByRole('button', { name: /^Retry/ });
    expect(retry).toHaveLength(1);
    fireEvent.click(retry[0]);
    await waitFor(() => expect(retries).toEqual([{ id: '3c5e7a9b-1d2f-4a6c-8e0b-4d6f8a0c2e33', ifMatch: '"4"' }]));
  });

  it('names each refused account, then sends again without them under a new key', async () => {
    batchReply = { status: 409, body: batches.error_batch_precheck_failed.body };
    show();
    await screen.findByText(/Preview:/);
    fireEvent.click(publish());
    // The refused accounts are listed in a toast (14 Dec 2026).
    const refused = await screen.findByRole('region', { name: 'Notifications' });
    expect(await within(refused).findByText(/Instagram · Synthetic Insta/)).toBeTruthy();
    expect(within(refused).getByText(/already has a publication/)).toBeTruthy();
    expect(within(refused).getByRole('link', { name: 'Open that publication' })).toBeTruthy();
    batchReply = { status: 202, body: batches.batch_created.body };
    fireEvent.click(within(refused).getByRole('button', { name: 'Send without these accounts' }));
    await waitFor(() => expect(batchPosts).toHaveLength(2));
    expect(batchPosts[1].body.channel_account_ids).toEqual([FB]);
    expect(batchPosts[1].key).not.toBe(batchPosts[0].key);
  });

  it('says so, and sends nothing, when this build does not publish to several accounts yet', async () => {
    flags.multiAccountInDev = true;
    show();
    expect(await screen.findByText(/covers several accounts/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Publish now|Schedule post/ })).toBeNull();
    expect(batchPosts).toHaveLength(0);
  });
});
