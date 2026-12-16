// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { http as mock, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { configureHttp } from '@/api/http';
import samples from '@/api/__fixtures__/approvals.nrc12.json';
import accounts from '@/api/__fixtures__/channelAccounts.nrc13.json';
import batches from '@/api/__fixtures__/publication_batches.nrc68.json';
import nrc32 from '@/api/__fixtures__/meta_formats.nrc32.json';
import { blockerText } from '@/pages/create/multiImage/PostImages';
import PostReview from './PostReview';

/**
 * The review page of one post (NRC-12), against the backend's own sample responses: what the
 * reviewer sees, when Approve is allowed, what is sent, and what each refusal says.
 */

const BASE = 'http://api.test/v1/marketing';
const CREATIVE = '4d2f8b6a-1c3e-4a75-9b08-5e7f1a3c9d02';
const ACCOUNT = samples.manifest_ready.body.manifest.placement.channel_account_id;
const toast = vi.fn();
const auth = vi.hoisted(() => ({ actsAlone: false, caps: null as string[] | null }));
vi.mock('@/auth/AuthProvider', () => ({
  useSession: () => ({ me: { user_id: 'reviewer-sam' }, context: { tenant: { tenant_id: 'tenant-1', name: 'Synthetic org' }, post_formats: [], acts_alone: auth.actsAlone } }),
  // null: every capability. A list: only those.
  useAuth: () => ({ can: (c: string) => auth.caps === null || auth.caps.includes(c) }),
}));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast }) }));
// Two features wait for their API PRs in real builds (config/inDevelopment.ts): several accounts (#93) and
// "Post for ad?" (#81). These tests run with both shipped unless one says otherwise.
const flags = vi.hoisted(() => ({ multiAccountInDev: false, postForAdInDev: false }));
vi.mock('@/pages/shared/ui', async (orig) => ({
  ...(await orig<typeof import('@/pages/shared/ui')>()),
  useInDevelopment: (f: string) => (f === 'multiAccount' ? flags.multiAccountInDev : f === 'postForAd' ? flags.postForAdInDev : false),
}));
// The picture is drawn through the assets API; the page's own words are what is tested here.
vi.mock('@/pages/create/parts', () => ({ PostPreview: ({ caption }: { caption: string }) => <p>{`Preview: ${caption}`}</p> }));
vi.mock('@/components/media/GeneratedImagePreview', () => ({ GeneratedImagePreview: ({ alt }: { alt: string }) => <p>{`Picture: ${alt}`}</p> }));

const server = setupServer();
beforeAll(() => { server.listen({ onUnhandledRequest: 'error' }); configureHttp({ baseUrl: BASE, fetch: (...a) => fetch(...a), tokens: null, tenantId: null }); });
afterEach(() => { server.resetHandlers(); cleanup(); toast.mockClear(); auth.actsAlone = false; auth.caps = null; flags.multiAccountInDev = false; flags.postForAdInDev = false; });
afterAll(() => server.close());

type Body = Record<string, unknown>;
const posts: { body: Body; key: string | null }[] = [];
const manifestCalls: string[] = [];
let manifest: unknown = samples.manifest_ready.body;
const NEVER_REVIEWED = { items: [], next_cursor: null, effective: { state: 'NOT_REVIEWED', approval_id: null, decision_version: null, current_version: 1, fresh: false, stale_reasons: [], next_action: 'REVIEW', blockers: [] } };
let history: unknown = NEVER_REVIEWED;
let decision: { status: number; body: unknown } = { status: 201, body: samples.approved.body };
beforeEach(() => {
  posts.length = 0; manifestCalls.length = 0;
  manifest = samples.manifest_ready.body;
  history = NEVER_REVIEWED;
  decision = { status: 201, body: samples.approved.body };
  server.use(
    mock.get(`${BASE}/channel-accounts`, () => HttpResponse.json(accounts.channel_accounts.body)),
    mock.get(`${BASE}/creatives/:id/approval-manifest`, ({ request }) => { manifestCalls.push(new URL(request.url).search); return HttpResponse.json(manifest as Body); }),
    mock.get(`${BASE}/creatives/:id/approvals`, () => HttpResponse.json(history as Body)),
    mock.post(`${BASE}/approvals`, async ({ request }) => {
      posts.push({ body: await request.json() as Body, key: request.headers.get('Idempotency-Key') });
      return HttpResponse.json(decision.body as Body, { status: decision.status });
    }),
  );
});

function show(search = `?account=${ACCOUNT}`) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}><MemoryRouter initialEntries={[`/marketing/approvals/post/${CREATIVE}${search}`]}>
      <Routes><Route path="/marketing/approvals/post/:creativeId" element={children} /></Routes>
    </MemoryRouter></QueryClientProvider>
  );
  render(<PostReview />, { wrapper });
}
const isOff = (el: HTMLElement) => (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true';
const approve = () => screen.getByRole('button', { name: 'Approve' });
const record = () => screen.getByRole('button', { name: /Record decision|Reject post|Send back for changes/ });

describe('PostReview', () => {
  it('shows what would be published: caption, placement, study, policy and each check with its result in words', async () => {
    show();
    expect(await screen.findByText(/Preview: This is a research study/)).toBeTruthy();
    expect(screen.getByText(/Invite adults with high blood pressure/)).toBeTruthy();
    expect(screen.getByText('Version 1')).toBeTruthy();
    expect(screen.getByText(/Policy version 1/)).toBeTruthy();
    expect(screen.getByText(/Study snapshot version 1/)).toBeTruthy();
    const checks = screen.getByRole('region', { name: 'Checks' });
    expect(within(checks).getAllByText('Passed checks')).toHaveLength(3);
    expect(manifestCalls[0]).toBe(`?channel_account_id=${ACCOUNT}`);
  });

  it('shows a blocker as the API sent it, and keeps Approve off with the reason', async () => {
    manifest = samples.manifest_no_account.body;
    show('');
    const message = samples.manifest_no_account.body.blockers[0].message;
    await waitFor(() => expect(isOff(approve())).toBe(true));
    // The API's words stay in the page, in the line next to Approve.
    expect(screen.getByText(/Approve is not available/).textContent).toContain(message);
    expect(manifestCalls[0]).toBe('');
  });

  it('shows the blockers as a card at the bottom-left, so the page does not move', async () => {
    manifest = samples.manifest_no_account.body;
    show('');
    await waitFor(() => expect(document.querySelector('[data-toast-id]')?.textContent).toContain('This post cannot be approved yet'));
    const inPage = screen.queryAllByText('This post cannot be approved yet').filter((el) => !el.closest('[data-toast-id], [data-astryx-live-region]'));
    expect(inPage).toHaveLength(0);
  });

  it('records an approval bound to the manifest the reviewer saw, with an Idempotency-Key', async () => {
    show();
    await screen.findByText(/Preview:/);
    await waitFor(() => expect(isOff(approve())).toBe(false));
    fireEvent.click(approve());
    fireEvent.click(record());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].body).toMatchObject({
      creative_id: CREATIVE, creative_version: 1, channel_account_id: ACCOUNT, decision: 'APPROVE', expected_sequence: 0,
      manifest_sha256: samples.manifest_ready.body.manifest_sha256, adjudications: [],
    });
    expect(posts[0].key).toMatch(/^approval_/);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/approved/i), 'done', expect.anything()));
  });

  it('asks "Post for ad?" with No by default, and sends nothing for it then', async () => {
    show();
    await screen.findByText(/Preview:/);
    expect(screen.getByRole('radio', { name: 'No' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('textbox', { name: 'IRB reference' })).toBeNull();
    await waitFor(() => expect(isOff(approve())).toBe(false));
    fireEvent.click(approve());
    fireEvent.click(record());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].body).not.toHaveProperty('post_for_ad');
    expect(posts[0].body).not.toHaveProperty('irb');
  });

  it('does not ask "Post for ad?" in a real build before API #81, and sends nothing for it', async () => {
    flags.postForAdInDev = true;
    show();
    await screen.findByText(/Preview:/);
    expect(screen.queryByRole('region', { name: 'Post for ad' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Yes' })).toBeNull();
    await waitFor(() => expect(isOff(approve())).toBe(false));
    fireEvent.click(approve());
    fireEvent.click(record());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].body).not.toHaveProperty('post_for_ad');
    expect(posts[0].body).not.toHaveProperty('irb');
  });

  it('says the ad choice was not kept when the reply leaves it out, instead of a plain success', async () => {
    const { post_for_ad: _p, irb: _i, ...older } = samples.approved.body as Record<string, unknown>;
    decision = { status: 201, body: older };
    show();
    await screen.findByText(/Preview:/);
    fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'IRB reference' }), { target: { value: 'IRB-0042' } });
    await waitFor(() => expect(isOff(approve())).toBe(false));
    fireEvent.click(approve());
    fireEvent.click(record());
    expect(await screen.findByText('Approved, but the ad choice was not kept')).toBeTruthy();
    expect(screen.getByText(/Do not run this post as an ad/)).toBeTruthy();
    expect(toast).not.toHaveBeenCalledWith(expect.stringMatching(/approved/i), 'done', expect.anything());
  });

  it('says the ad choice was not kept when the reply keeps only some IRB details, instead of a plain success', async () => {
    // Sent: reference and note. The reply keeps the reference and drops the note.
    decision = { status: 201, body: { ...samples.approved.body, post_for_ad: true, irb: { reference: 'IRB-0042', board_name: null, approval_date: null, note: null } } };
    show();
    await screen.findByText(/Preview:/);
    fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'IRB reference' }), { target: { value: 'IRB-0042' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'IRB note' }), { target: { value: 'Approved for Facebook ads.' } });
    await waitFor(() => expect(isOff(approve())).toBe(false));
    fireEvent.click(approve());
    fireEvent.click(record());
    expect(await screen.findByText('Approved, but the ad choice was not kept')).toBeTruthy();
    expect(toast).not.toHaveBeenCalledWith(expect.stringMatching(/approved/i), 'done', expect.anything());
  });

  it('shows the plain success when every IRB detail comes back as sent', async () => {
    decision = { status: 201, body: { ...samples.approved.body, post_for_ad: true, irb: { reference: 'IRB-0042', board_name: null, approval_date: null, note: 'Approved for Facebook ads.' } } };
    show();
    await screen.findByText(/Preview:/);
    fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'IRB reference' }), { target: { value: ' IRB-0042 ' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'IRB note' }), { target: { value: 'Approved for Facebook ads.' } });
    await waitFor(() => expect(isOff(approve())).toBe(false));
    fireEvent.click(approve());
    fireEvent.click(record());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/approved/i), 'done', expect.anything()));
    // The hidden line for screen readers keeps the last words it read, here from an earlier test.
    expect(screen.queryByText('Approved, but the ad choice was not kept', { ignore: '[data-astryx-live-region]' })).toBeNull();
  });

  it('with Yes, sends post_for_ad and the IRB details filled in (API #81)', async () => {
    show();
    await screen.findByText(/Preview:/);
    fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'IRB reference' }), { target: { value: ' IRB-0042 ' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'IRB note' }), { target: { value: 'Approved for Facebook ads.' } });
    await waitFor(() => expect(isOff(approve())).toBe(false));
    fireEvent.click(approve());
    fireEvent.click(record());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].body).toMatchObject({
      decision: 'APPROVE', post_for_ad: true, irb: { reference: 'IRB-0042', board_name: null, approval_date: null, note: 'Approved for Facebook ads.' },
    });
  });

  it('asks for a reason for each rule that needs a person, and sends it with the decision', async () => {
    manifest = samples.manifest_needs_adjudication.body;
    show();
    const reason = await screen.findByRole('textbox', { name: /Why you accept REC-06/ });
    await waitFor(() => expect(isOff(approve())).toBe(true));
    fireEvent.change(reason, { target: { value: 'Checked with the study team.' } });
    fireEvent.change(screen.getByRole('textbox', { name: /Evidence for REC-06/ }), { target: { value: 'Email of 3 Dec' } });
    await waitFor(() => expect(isOff(approve())).toBe(false));
    fireEvent.click(approve());
    fireEvent.click(record());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].body.adjudications).toEqual([
      { validation_run_id: samples.manifest_needs_adjudication.body.adjudications_required[0].validation_run_id, rule_id: 'REC-06', reason: 'Checked with the study team.', evidence: 'Email of 3 Dec' },
    ]);
  });

  it('asks the reviewer to look at unclear words on the image, and sends the note with the approval (PR 70)', async () => {
    manifest = samples.manifest_needs_gap_acknowledgement.body;
    show();
    const gap = samples.manifest_needs_gap_acknowledgement.body.gap_acknowledgements_required[0];
    const region = await screen.findByRole('region', { name: 'Parts of the image to look at' });
    expect(within(region).getByText(gap.reason)).toBeTruthy();
    const note = within(region).getByRole('textbox', { name: /What you checked/ });
    await waitFor(() => expect(isOff(approve())).toBe(true));
    fireEvent.change(note, { target: { value: 'Too short' } });
    expect(await within(region).findByText(/Write at least 20 characters/)).toBeTruthy();
    expect(isOff(approve())).toBe(true);
    fireEvent.change(note, { target: { value: 'The words read "Join our study" and match the caption.' } });
    await waitFor(() => expect(isOff(approve())).toBe(false));
    fireEvent.click(approve());
    fireEvent.click(record());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].body.gap_acknowledgements).toEqual([
      { validation_run_id: gap.validation_run_id, gap_id: gap.gap_id, note: 'The words read "Join our study" and match the caption.' },
    ]);
  });

  /*
   * An API without PR 70 (API main today). It has no gap acknowledgements: a coverage gap is a
   * VALIDATION_INCOMPLETE blocker, a failed check VALIDATION_FAILED and a mandatory rule that
   * could not be assessed RULE_UNABLE_TO_ASSESS (approval_gate.py), each with Approve off and the
   * approval refused. The messages are the API's own.
   */
  const OLDER_API = {
    gap: { code: 'VALIDATION_INCOMPLETE', message: 'The validation is missing evidence that no rule result covers (for example no policy context, or a simulated model check). It cannot be adjudicated: validate again once the evidence can be gathered.' },
    failed: { code: 'VALIDATION_FAILED', message: 'The validation failed. Fix the content and validate again.' },
    unsupported: { code: 'RULE_UNABLE_TO_ASSESS', message: 'A mandatory rule could not be assessed. It cannot be adjudicated: the evidence must exist first.' },
  };
  /** The unclear-image post as an API without PR 70 answers it: blockers, and no gap list at all. */
  const olderApiManifest = (...blockers: { code: string; message: string }[]) => {
    const { gap_acknowledgements_required: gaps, ...older } = samples.manifest_needs_gap_acknowledgement.body;
    const run = gaps[0].validation_run_id;
    return { ...older, approvable: false, blockers: blockers.map((b) => ({ ...b, input_kind: 'image', validation_run_id: run, rule_id: null })) };
  };

  it('on an API without PR 70, a coverage gap is a blocker: no gap notes are asked, Approve stays off and the reason shows', async () => {
    manifest = olderApiManifest(OLDER_API.gap);
    show();
    await screen.findByText(/Preview:/);
    expect(screen.queryByRole('region', { name: 'Parts of the image to look at' })).toBeNull();
    await waitFor(() => expect(isOff(approve())).toBe(true));
    expect(screen.getByText(/Approve is not available/).textContent).toContain(OLDER_API.gap.message);
    expect(posts).toHaveLength(0);
  });

  it('on an API without PR 70, failed and unsupported checks are shown to the reviewer and keep Approve off', async () => {
    manifest = olderApiManifest(OLDER_API.failed, OLDER_API.unsupported);
    show();
    await screen.findByText(/Preview:/);
    await waitFor(() => expect(isOff(approve())).toBe(true));
    // Next to Approve: the first reason. The blockers card lists every one of them.
    expect(screen.getByText(/Approve is not available/).textContent).toContain(OLDER_API.failed.message);
    await waitFor(() => expect(document.querySelector('[data-toast-id]')?.textContent).toContain('This post cannot be approved yet'));
    const toastEl = document.querySelector<HTMLElement>('[data-toast-id]')!;
    fireEvent.click(within(toastEl).getByText('Read more'));
    const card = await waitFor(() => {
      const text = document.querySelector('[data-toast-id]')?.textContent ?? '';
      expect(text).toContain(OLDER_API.unsupported.message);
      return text;
    });
    expect(card).toContain(OLDER_API.failed.message);
    expect(card).toContain(OLDER_API.unsupported.message);
  });

  it('on an API without PR 70, a refused approval says nothing was recorded and never shows Approved', async () => {
    // The page had a manifest without blockers, but the API finds the gap when the decision arrives.
    decision = { status: 409, body: { ...samples.not_allowed.body, details: { ...samples.not_allowed.body.details, missing_adjudications: [], blockers: olderApiManifest(OLDER_API.gap).blockers } } };
    show();
    await screen.findByText(/Preview:/);
    await waitFor(() => expect(isOff(approve())).toBe(false));
    fireEvent.click(approve());
    fireEvent.click(record());
    expect(await screen.findByText('The decision was not recorded')).toBeTruthy();
    expect(screen.getByText(/This creative version cannot be approved yet/)).toBeTruthy();
    expect(toast).not.toHaveBeenCalledWith(expect.stringMatching(/approved/i), 'done', expect.anything());
  });

  it('sends no gap_acknowledgements field when nothing needs looking at, so an API without PR 70 accepts it', async () => {
    show();
    await screen.findByText(/Preview:/);
    expect(screen.queryByRole('region', { name: 'Parts of the image to look at' })).toBeNull();
    await waitFor(() => expect(isOff(approve())).toBe(false));
    fireEvent.click(approve());
    fireEvent.click(record());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].body).not.toHaveProperty('gap_acknowledgements');
  });

  it('says why a self-approval is refused, with the reference', async () => {
    decision = { status: 403, body: samples.self_approval.body };
    show();
    await waitFor(() => expect(isOff(approve())).toBe(false));
    fireEvent.click(approve());
    fireEvent.click(record());
    expect(await screen.findByText(/You made this post, so someone else must approve it/)).toBeTruthy();
    expect(screen.getByText(/Reference 0f3a5c7e/)).toBeTruthy();
  });

  it('loads the post again and says it changed when the manifest no longer matches', async () => {
    decision = { status: 409, body: samples.manifest_mismatch.body };
    show();
    await waitFor(() => expect(isOff(approve())).toBe(false));
    const before = manifestCalls.length;
    fireEvent.click(approve());
    fireEvent.click(record());
    expect(await screen.findByText(/The post changed after you opened it/)).toBeTruthy();
    await waitFor(() => expect(manifestCalls.length).toBeGreaterThan(before));
  });

  it('says someone else decided first on a decision conflict', async () => {
    decision = { status: 409, body: samples.decision_conflict.body };
    show();
    await waitFor(() => expect(isOff(approve())).toBe(false));
    fireEvent.click(approve());
    fireEvent.click(record());
    expect(await screen.findByText(/Someone else decided first/)).toBeTruthy();
  });

  it('shows an approval that has run out as expired, in words, with what to do next', async () => {
    history = {
      items: [{ ...samples.history_after_edit.body.items[0], fresh: false, stale_reasons: ['EXPIRED'] }],
      next_cursor: null,
      effective: { ...samples.history_after_edit.body.effective, current_version: 1, stale_reasons: ['EXPIRED'], next_action: 'REVIEW', blockers: [] },
    };
    show();
    const status = await screen.findByRole('region', { name: 'Approval status' });
    expect(within(status).getByText('Approval expired')).toBeTruthy();
    expect(within(status).getByText(/A reviewer needs to review this version/)).toBeTruthy();
    const list = screen.getByRole('region', { name: 'Decision history' });
    expect(within(list).getByText('Approved')).toBeTruthy();
    expect(within(list).getByText('Anand Rao')).toBeTruthy();
    expect(within(list).getByText('Approval expired')).toBeTruthy();
    expect(within(list).getByText('Matches the approved study materials.')).toBeTruthy();
  });

  // NRC-65/66: one-person mode.
  it('says in the history when the same person wrote and approved the post (one-person mode)', async () => {
    const item = samples.history_after_edit.body.items[0];
    history = {
      items: [{ ...item, permission_policy: { ...item.permission_policy, separation_required: false, one_person_mode: true, self_approved: true } }],
      next_cursor: null,
      effective: { ...samples.history_after_edit.body.effective, current_version: 1, next_action: 'REVIEW', blockers: [] },
    };
    show();
    const list = await screen.findByRole('region', { name: 'Decision history' });
    expect(await within(list).findByText('Approved by the same person who wrote it (one-person mode)')).toBeTruthy();
  });

  it('lets a person who acts alone approve their own post, and nobody else who wrote it', async () => {
    const own = { ...samples.manifest_ready.body, manifest: { ...samples.manifest_ready.body.manifest, creative: { ...samples.manifest_ready.body.manifest.creative, authors: ['reviewer-sam'] } } };
    manifest = own;
    show();
    await screen.findByText(/Preview: This is a research study/);
    await waitFor(() => expect(isOff(approve())).toBe(true));
    cleanup();
    auth.actsAlone = true;
    manifest = own;
    show();
    await screen.findByText(/Preview: This is a research study/);
    await waitFor(() => expect(isOff(approve())).toBe(false));
  });

  it('shows a post that was never reviewed as not reviewed yet', async () => {
    show();
    const status = await screen.findByRole('region', { name: 'Approval status' });
    expect(within(status).getByText('Not reviewed yet')).toBeTruthy();
    expect(screen.getByText('No decisions yet', { ignore: '[data-astryx-live-region]' })).toBeTruthy();
  });

  it('offers the publish page for a post whose approval is fresh, and not for one that has run out', async () => {
    history = {
      items: [{ ...samples.history_after_edit.body.items[0], fresh: true, stale_reasons: [] }],
      next_cursor: null,
      effective: { ...samples.history_after_edit.body.effective, state: 'APPROVED', fresh: true, current_version: 1, stale_reasons: [], next_action: 'DISPATCH', blockers: [] },
    };
    show();
    const status = await screen.findByRole('region', { name: 'Approval status' });
    const link = await within(status).findByRole('link', { name: 'Publish this post' });
    expect(link.getAttribute('href')).toBe(`/marketing/publications/publish/${CREATIVE}`);
  });

  it('does not offer the publish page when the approval has run out', async () => {
    history = {
      items: [{ ...samples.history_after_edit.body.items[0], fresh: false, stale_reasons: ['EXPIRED'] }],
      next_cursor: null,
      effective: { ...samples.history_after_edit.body.effective, current_version: 1, stale_reasons: ['EXPIRED'], next_action: 'REVIEW', blockers: [] },
    };
    show();
    const status = await screen.findByRole('region', { name: 'Approval status' });
    await within(status).findByText('Approval expired');
    expect(screen.queryByRole('link', { name: 'Publish this post' })).toBeNull();
  });

  // NRC-58: an empty account list must say why, instead of leaving an empty dropdown.
  describe('when no account can be chosen', () => {
    const noAccounts = () => server.use(mock.get(`${BASE}/channel-accounts`, () => HttpResponse.json({ items: [], next_cursor: null })));
    const where = () => screen.findByRole('region', { name: 'Where it goes' });

    it('tells a reviewer the two reasons and who fixes them, without a link to a page they cannot open', async () => {
      auth.caps = ['creative:read', 'approval:decide'];
      noAccounts();
      show('');
      expect(await within(await where()).findByText('No account is available to choose. Either none is connected yet, or every connected account is in a social set your access groups cannot use. An administrator connects accounts and gives groups access to social sets.')).toBeTruthy();
      expect(within(await where()).queryByRole('link', { name: /Connected accounts/ })).toBeNull();
    });

    it('tells an administrator nothing is connected yet and links to Connected accounts', async () => {
      auth.caps = ['creative:read', 'approval:decide', 'membership:manage'];
      noAccounts();
      show('');
      expect(await within(await where()).findByText('No social account is connected yet. Connect a Facebook Page or Instagram account first, then choose it here.')).toBeTruthy();
      expect(within(await where()).getByRole('link', { name: 'Open Connected accounts' }).getAttribute('href')).toBe('/marketing/integrations');
    });

    it('says nothing extra while the accounts load or when there are some', async () => {
      show('');
      const region = await where();
      await waitFor(() => expect(within(region).getByText(/An approval covers the account/)).toBeTruthy());
      await waitFor(() => expect(within(region).queryByText(/No account is available|No social account is connected/)).toBeNull());
    });
  });
});

describe('PostReview for several accounts (NRC-68, Dinesh\'s API PR #93)', () => {
  const FB = '2c4e6a8b-0d1f-4b3c-9e5d-7f9a1b3c5d7e';
  const IG = '9d1f3b5a-7c2e-4e6a-b8d0-1f3b5d7a9c22';
  const [fbRow, igRow] = accounts.channel_accounts.body.items;
  beforeEach(() => {
    // The connected accounts the #93 samples name: a Facebook Page and an Instagram account.
    server.use(mock.get(`${BASE}/channel-accounts`, () => HttpResponse.json({ ...accounts.channel_accounts.body, items: [{ ...fbRow, id: FB }, { ...igRow, id: IG }] })));
  });

  it('asks for the manifest of every account chosen, and one decision covers them all', async () => {
    // This sample's Instagram account is another one than the blocked sample's.
    const IG2 = batches.manifest_two_accounts.body.manifest.placement.channel_accounts[1].channel_account_id;
    manifest = batches.manifest_two_accounts.body;
    show(`?account=${FB}&account=${IG2}`);
    await screen.findByText(/Preview:/);
    expect(manifestCalls[0]).toBe(`?channel_account_ids=${FB}&channel_account_ids=${IG2}`);
    await waitFor(() => expect(isOff(approve())).toBe(false));
    fireEvent.click(approve());
    fireEvent.click(record());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].body.channel_account_ids).toEqual([FB, IG2]);
    expect('channel_account_id' in posts[0].body).toBe(false);
    expect(screen.getByText(/An approval covers the accounts you choose here/)).toBeTruthy();
  });

  it('names the account a blocker is about, and drops just that account on request', async () => {
    manifest = batches.manifest_blocked_facebook_draft_to_instagram.body;
    show(`?account=${FB}&account=${IG}`);
    const region = await screen.findByLabelText('Where it goes');
    const message = batches.manifest_blocked_facebook_draft_to_instagram.body.blockers[0].message;
    expect(await within(region).findByText(new RegExp(`${igRow.name}.*${message.slice(0, 20)}`))).toBeTruthy();
    fireEvent.click(within(region).getByRole('button', { name: `Drop ${igRow.name}` }));
    // One account left: asked the v1 way, as today's API knows it.
    await waitFor(() => expect(manifestCalls.at(-1)).toBe(`?channel_account_id=${FB}`));
  });

  it('keeps the page while another account loads, and lets nobody decide on the old one meanwhile', async () => {
    manifest = batches.manifest_blocked_facebook_draft_to_instagram.body;
    let release: () => void = () => undefined;
    show(`?account=${FB}&account=${IG}`);
    const region = await screen.findByLabelText('Where it goes');
    server.use(mock.get(`${BASE}/creatives/:id/approval-manifest`, async ({ request }) => {
      manifestCalls.push(new URL(request.url).search);
      await new Promise<void>((r) => { release = r; });
      return HttpResponse.json(samples.manifest_ready.body);
    }));
    fireEvent.click(within(region).getByRole('button', { name: `Drop ${igRow.name}` }));
    await waitFor(() => expect(manifestCalls.at(-1)).toBe(`?channel_account_id=${FB}`));
    expect(screen.getByLabelText('Where it goes')).toBeTruthy();
    expect(isOff(approve())).toBe(true);
    expect(isOff(record())).toBe(true);
    release();
    await waitFor(() => expect(isOff(approve())).toBe(false));
  });

  it('keeps one account per approval while #93 is not live in this build', async () => {
    flags.multiAccountInDev = true;
    show(`?account=${FB}&account=${IG}`);
    await screen.findByText(/Preview:/);
    expect(manifestCalls[0]).toBe(`?channel_account_id=${FB}`);
    expect(screen.getByText('An approval covers the account you choose here, and no other.')).toBeTruthy();
  });
});

// NRC-32 (API #100), on #100's own sample: three images, the second one not checked yet.
describe('PostReview with several images', () => {
  it('shows each image in order with its own result, and names the image a blocker is about', async () => {
    const body = nrc32.manifest_carousel_image_not_validated.body;
    manifest = body;
    show(`?account=${body.manifest.placement.channel_account_id}`);
    const images = await screen.findByRole('region', { name: 'Images in this post' });
    expect(within(images).getByRole('heading', { name: 'Images in this post (3)' })).toBeTruthy();
    expect(within(images).getAllByText('Passed')).toHaveLength(2);
    expect(within(images).getByText('Not checked')).toBeTruthy();
    expect(screen.getByText('3 images, in order')).toBeTruthy();
    // The blocker sits under its image; the page notice (a toast) names it "Image 2: …" (PostImages.blockerText).
    expect(within(images).getByText(/This image has no stored validation/)).toBeTruthy();
    expect(blockerText(body.blockers[0])).toMatch(/^Image 2: This image has no stored validation/);
    const checks = screen.getByRole('region', { name: 'Checks' });
    expect(within(checks).getByText('Image 1')).toBeTruthy();
    expect(within(checks).getByText('Image 3')).toBeTruthy();
    expect(isOff(approve())).toBe(true);
  });

  // #53 review (Vishnu): the screen shows what is sent. A text post goes out with no images
  // (publishRules.contentTypeOf), so a manifest that still lists images shows none of them.
  it('shows no images for a text post, even when its manifest lists some', async () => {
    const body = nrc32.manifest_carousel_image_not_validated.body;
    manifest = { ...body, manifest: { ...body.manifest, placement: { ...body.manifest.placement, post_format: 'text' } } };
    show(`?account=${body.manifest.placement.channel_account_id}`);
    await screen.findByText(/Preview:/);
    expect(screen.queryByRole('region', { name: 'Images in this post' })).toBeNull();
    expect(screen.queryByText('3 images, in order')).toBeNull();
    expect(screen.getByText(/Text post/)).toBeTruthy();
  });

  it('marks an account that cannot take several images as not available', async () => {
    const body = nrc32.manifest_carousel_image_not_validated.body;
    const account = body.manifest.placement.channel_account_id;
    manifest = { ...body, blockers: [{ code: 'MEDIA_ITEMS_NOT_SUPPORTED', message: 'This account does not take multi-image posts.', input_kind: null, validation_run_id: null, rule_id: null, channel_account_id: account }] };
    show(`?account=${account}`);
    expect(await screen.findByText('Not available')).toBeTruthy();
  });
});
