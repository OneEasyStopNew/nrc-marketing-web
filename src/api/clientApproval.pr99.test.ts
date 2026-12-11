import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import * as S from './schemas.gen';
import { approvalsApi } from './approvals';
import { buildDecision } from '../pages/approvals/reviewRules';
import { buildCreate } from '../pages/publications/publishRules';
import { publishHref, reviewHref } from '../pages/approvals/queueList';
import raw from './__fixtures__/clientApproval.nrc40.json';

/**
 * Reviewing and publishing a checked client post (NRC-40 on API #99), checked against the backend's
 * own sample responses (contracts/examples/nrc40.json in #99, the client approval part copied unchanged).
 */

/**
 * #99 branched from API main before gap acknowledgements landed there, so its samples lack those
 * required fields. This backup branch also carries API #93 (one approval for several accounts), whose
 * approvals list channel_account_ids and whose publications name their batch_id (null when made on
 * their own). They are filled with empty values here, and the first test proves nothing else is missing.
 */
const PR99_GAPS = { manifest: ['gap_acknowledgements_required'], approval: ['gap_acknowledgements', 'channel_account_ids'] } as const;
const withGaps = <T extends object>(body: T, fields: readonly string[]) =>
  fields.reduce<object>((b, f) => (f in b ? b : { ...b, [f]: [] }), body) as T;
const ex = {
  client_approval_manifest_ready: { body: withGaps(raw.client_approval_manifest_ready.body, PR99_GAPS.manifest) },
  client_approval_manifest_blocked: { body: withGaps(raw.client_approval_manifest_blocked.body, PR99_GAPS.manifest) },
  client_approved: { body: withGaps(raw.client_approved.body, PR99_GAPS.approval) },
  client_publication_published: { body: { batch_id: null, ...raw.client_publication_published.body } },
};
const issues = (s: { safeParse: (v: unknown) => { success: boolean; error?: { issues: { path: PropertyKey[] }[] } } }, v: unknown) =>
  s.safeParse(v).error?.issues.map((i) => i.path.join('.')) ?? [];

const POST = '7c1e4b2a-9d36-4f58-a0e2-3b6c8d1f5a47';
const ACCOUNT = '6f1d2c3b-4a5e-4f60-8b71-92a3b4c5d6e7';

const urls: string[] = [];
const reply = (body: unknown) => {
  configureHttp({
    fetch: vi.fn((input: RequestInfo | URL) => {
      urls.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
    }),
    tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing',
  });
};

beforeEach(() => { urls.length = 0; });

describe('the #99 samples', () => {
  it('miss only the gap acknowledgement fields of API main', () => {
    expect(issues(S.ApprovalManifestRead, raw.client_approval_manifest_ready.body)).toEqual([...PR99_GAPS.manifest]);
    expect(issues(S.ApprovalManifestRead, raw.client_approval_manifest_blocked.body)).toEqual([...PR99_GAPS.manifest]);
    expect(issues(S.ApprovalRead, raw.client_approved.body)).toEqual([...PR99_GAPS.approval]);
    expect(issues(S.PublicationRead, raw.client_publication_published.body)).toEqual(['batch_id']);
  });

  it('parse with the app schemas', () => {
    expect(S.ApprovalManifestRead.safeParse(ex.client_approval_manifest_ready.body).success).toBe(true);
    expect(S.ApprovalManifestRead.safeParse(ex.client_approval_manifest_blocked.body).success).toBe(true);
    expect(S.ApprovalRead.safeParse(ex.client_approved.body).success).toBe(true);
    expect(S.PublicationRead.safeParse(ex.client_publication_published.body).success).toBe(true);
  });

  it('carry no prompt and the version validation report instead of runs', () => {
    const m = S.ApprovalManifestRead.parse(ex.client_approval_manifest_ready.body);
    expect(m.creative_kind).toBe('client_creative');
    expect(m.manifest.manifest_schema).toBe('approval-manifest-client-v1');
    expect(m.manifest.content.prompt).toBeNull();
    expect(m.manifest.validation_report?.ready_for_approval).toBe(true);
  });
});

describe('the client paths', () => {
  it('read the manifest and the history under /client-creatives', async () => {
    reply(ex.client_approval_manifest_ready.body);
    const m = await approvalsApi.manifest(POST, { channelAccountId: ACCOUNT, kind: 'client_creative' });
    expect(urls[0]).toBe(`https://api.test/v1/marketing/client-creatives/${POST}/approval-manifest?channel_account_id=${ACCOUNT}`);
    expect(m.approvable).toBe(true);

    urls.length = 0;
    reply({ items: [ex.client_approved.body], next_cursor: null, effective: null });
    await approvalsApi.history(POST, { kind: 'client_creative' }).catch(() => undefined);
    expect(urls[0]).toBe(`https://api.test/v1/marketing/client-creatives/${POST}/approvals`);
  });

  it('keep a generated post on /creatives', async () => {
    reply(ex.client_approval_manifest_ready.body);
    await approvalsApi.manifest(POST);
    expect(urls[0]).toBe(`https://api.test/v1/marketing/creatives/${POST}/approval-manifest`);
  });

  it('link to the client review and publish pages', () => {
    expect(reviewHref(POST, 'client_creative')).toBe(`/marketing/approvals/client-post/${POST}`);
    expect(reviewHref(POST)).toBe(`/marketing/approvals/post/${POST}`);
    expect(publishHref(POST, 'client_creative')).toBe(`/marketing/publications/publish/client/${POST}`);
  });
});

describe('the requests name the kind', () => {
  it('a decision on a client post sends creative_kind', () => {
    const m = S.ApprovalManifestRead.parse(ex.client_approval_manifest_ready.body);
    const body = buildDecision(m, 'APPROVE', '', {});
    expect(body.creative_kind).toBe('client_creative');
    expect(body.creative_id).toBe(POST);
    expect(S.ApprovalCreate.safeParse(body).success).toBe(true);
  });

  it('a publication of a client approval sends creative_kind', () => {
    const a = S.ApprovalRead.parse(ex.client_approved.body);
    const body = buildCreate(a, { when: 'now' });
    expect(body.creative_kind).toBe('client_creative');
    expect(body.approval_id).toBe(a.approval_id);
    expect(S.PublicationCreate.safeParse(body).success).toBe(true);
  });

  it('a generated post sends no kind, so an API before #99 still takes it', () => {
    const m = S.ApprovalManifestRead.parse({ ...ex.client_approval_manifest_ready.body, creative_kind: undefined });
    expect('creative_kind' in buildDecision(m, 'APPROVE', '', {})).toBe(false);
  });
});
