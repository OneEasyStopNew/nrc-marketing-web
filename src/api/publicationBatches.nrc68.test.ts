import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { approvalsApi, coveredAccounts } from './approvals';
import { batchRefusals, publicationBatchesApi } from './publicationBatches';
import { publicationsApi } from './publications';
import { isApiError } from './errors';
import batches from './__fixtures__/publication_batches.nrc68.json';
import approvals93 from './__fixtures__/approvals.nrc68.json';
import approvals12 from './__fixtures__/approvals.nrc12.json';
import pubs49 from './__fixtures__/publications.nrc49.json';

/**
 * One post to several accounts with one approval and one publish (NRC-68, Dinesh's API PR #93,
 * not merged), against its own sample answers (contracts/examples/publication_batches.json and
 * approvals.json at 66f882b, copied unchanged). Today's API sends neither batch_id nor
 * channel_account_ids, so the samples from before #93 must still read.
 */

const CREATIVE = '8a4c2e6f-1b3d-4f5a-9c7e-2d4f6a8b0c1d';
const FB = '2c4e6a8b-0d1f-4b3c-9e5d-7f9a1b3c5d7e';
const IG = '6b8d0f2a-4c6e-4a1b-8d3f-5e7a9c1b3d5f';

interface Call { url: string; method: string; headers: Record<string, string>; body: unknown }
const calls: Call[] = [];
const reply = (status: number, body: unknown) => {
  configureHttp({
    fetch: vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
        method: init?.method ?? 'GET', headers: init?.headers as Record<string, string>,
        body: init?.body ? JSON.parse(init.body as string) : undefined,
      });
      return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
    }),
    tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing',
  });
};
beforeEach(() => { calls.length = 0; });

describe('the manifest for several accounts (#93)', () => {
  it('asks once per account, in order, and reads the v2 list', async () => {
    reply(200, batches.manifest_two_accounts.body);
    const m = await approvalsApi.manifest(CREATIVE, { channelAccountIds: [FB, IG] });
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/creatives/${CREATIVE}/approval-manifest?channel_account_ids=${FB}&channel_account_ids=${IG}`);
    expect(m.manifest.manifest_schema).toBe('approval-manifest-v2');
    expect(coveredAccounts(m.manifest)).toEqual([FB, IG]);
    expect(m.approvable).toBe(true);
  });

  it('keeps the v1 parameter for one account, so today\'s API answers as before', async () => {
    reply(200, approvals12.manifest_ready.body);
    const m = await approvalsApi.manifest(CREATIVE, { channelAccountIds: [FB] });
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/creatives/${CREATIVE}/approval-manifest?channel_account_id=${FB}`);
    expect(coveredAccounts(m.manifest)).toEqual([m.manifest.placement.channel_account_id]);
  });

  it('names the account a Facebook draft cannot go to', async () => {
    reply(200, batches.manifest_blocked_facebook_draft_to_instagram.body);
    const m = await approvalsApi.manifest(CREATIVE, { channelAccountIds: [FB, '9d1f3b5a-7c2e-4e6a-b8d0-1f3b5d7a9c22'] });
    expect(m.approvable).toBe(false);
    expect(m.blockers.map((b) => [b.code, b.channel_account_id])).toEqual([['ACCOUNT_FORMAT_NOT_SUPPORTED', '9d1f3b5a-7c2e-4e6a-b8d0-1f3b5d7a9c22']]);
  });

  it('names the account whose network rule was not checked', async () => {
    reply(200, batches.manifest_blocked_channel_rules.body);
    const m = await approvalsApi.manifest(CREATIVE, { channelAccountIds: ['4e6a8c0d-2f1b-4d3e-a5c7-9b1d3f5a7c90', IG] });
    expect(m.blockers[0]).toMatchObject({ code: 'CHANNEL_RULES_NOT_CHECKED', channel_account_id: '4e6a8c0d-2f1b-4d3e-a5c7-9b1d3f5a7c90' });
  });
});

describe('approvals before and after #93', () => {
  const DECIDE = { creative_id: CREATIVE, creative_version: 1, manifest_sha256: 'x', decision: 'APPROVE' as const, expected_sequence: 0, channel_account_id: FB };

  it('reads #93\'s channel_account_ids on a decision', async () => {
    reply(201, approvals93.approved.body);
    const a = await approvalsApi.decide(DECIDE, 'k1');
    expect(a.channel_account_ids).toEqual(['6f1d2c3b-4a5e-4f60-8b71-92a3b4c5d6e7']);
  });

  it('still reads a decision from today\'s API, which has no channel_account_ids', async () => {
    reply(201, approvals12.approved.body);
    const a = await approvalsApi.decide(DECIDE, 'k2');
    expect(coveredAccounts(a.manifest, a.channel_account_ids)).toEqual([a.manifest.placement.channel_account_id]);
  });
});

describe('publications before and after #93', () => {
  it('still reads a publication from today\'s API, which has no batch_id', async () => {
    reply(200, pubs49.publication_scheduled.body);
    const p = await publicationsApi.get(pubs49.publication_scheduled.body.publication_id);
    expect(p.batch_id).toBeNull();
  });

  it('still reads a list from today\'s API, which has no batch_id', async () => {
    reply(200, pubs49.publications_page.body);
    const page = await publicationsApi.list();
    expect(page.items.every((i) => i.batch_id === null)).toBe(true);
  });
});

describe('publicationBatchesApi', () => {
  it('posts one batch with its key, and reads one publication per account in order', async () => {
    reply(202, batches.batch_created.body);
    const body = {
      publish_now: false, scheduled_local_time: '2026-12-14T10:00:00', timezone: 'Asia/Kolkata',
      creative_id: CREATIVE, creative_version: 2, approval_id: 'b7c9e1f3-5a2d-4c6e-8f0a-3b5d7f9a1c2e',
      approval_manifest_hash: '6e1f3a5c7b9d2e4f6a8c0b1d3e5f7a9c2b4d6f8a0c1e3b5d7f9a2c4e6b8d0f1a',
      content_type: 'image' as const, channel_account_ids: [FB, IG],
    };
    const b = await publicationBatchesApi.create(body, 'batch_k1');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.test/v1/marketing/publication-batches');
    expect(calls[0].headers['Idempotency-Key']).toBe('batch_k1');
    expect(calls[0].body).toEqual(body);
    expect(b.items.map((i) => [i.channel_account_id, i.state])).toEqual([[FB, 'SCHEDULED'], [IG, 'SCHEDULED']]);
    expect(b.counts.SCHEDULED).toBe(2);
  });

  it('reads a batch where one account posted and one failed', async () => {
    reply(200, batches.batch_one_published_one_failed.body);
    const b = await publicationBatchesApi.get(batches.batch_one_published_one_failed.body.batch_id);
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/publication-batches/${b.batch_id}`);
    expect(b.items.map((i) => i.state)).toEqual(['PUBLISHED', 'FAILED']);
    expect(b.counts).toMatchObject({ PUBLISHED: 1, FAILED: 1 });
  });

  it('refuses an unsafe batch id without calling the API', async () => {
    await expect(publicationBatchesApi.get('../x')).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(0);
  });

  it('lists the refused accounts of a 409, and nothing else counts as a refusal', async () => {
    reply(409, batches.error_batch_precheck_failed.body);
    const err = await publicationBatchesApi.create({} as never, 'batch_k2').catch((e: unknown) => e);
    expect(isApiError(err)).toBe(true);
    expect(batchRefusals(err)).toEqual([
      { channel_account_id: '4e6a8c0d-2f1b-4d3e-a5c7-9b1d3f5a7c90', reason: 'ACCOUNT_NOT_COVERED', message: 'The approval does not cover this account. Drop it or get an approval that covers it.', publication_id: null },
      { channel_account_id: IG, reason: 'PUBLICATION_EXISTS', message: 'This version already has a publication for that account.', publication_id: '3c5e7a9b-1d2f-4a6c-8e0b-4d6f8a0c2e33' },
    ]);
    expect(batchRefusals(new Error('x'))).toBeNull();
  });
});
