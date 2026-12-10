// @vitest-environment jsdom
import { afterEach, assert, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/**
 * The fake of one post to several accounts (NRC-68, Dinesh's API PR #93): the review and publish
 * screens are built against it, so its answers are read through the same generated schemas, and it
 * behaves as docs/publication-batches.md says.
 */

// The fake server answers from the local dummy data (src/mocks/data.ts), which is git-ignored.
const data = await loadMockData();
const withData = describe.skipIf(!data);

const CREATIVE = 'sim-cr-0001'; // written by sim-creator, version 3, has an image and a passed brief check
const FB1 = 'sim-acc-fb-1';
const FB2 = 'sim-acc-fb-2'; // its access expired: posts to it are blocked when they are sent
const IG1 = 'sim-acc-ig-1';

const tokens: Record<string, string> = {};
let n = 0;
const newKey = () => `key_m${++n}_0000000000`;
const call = async (as: string, method: string, path: string, body?: unknown, key?: string) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (key) headers['Idempotency-Key'] = key;
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as unknown, headers: res.headers };
};
interface Answer { body: unknown }
const manifestOf = (r: Answer) => S.ApprovalManifestRead.parse(r.body);
const batchOf = (r: Answer) => S.PublicationBatchRead.parse(r.body);
const fail = (r: Answer) => S.ErrorBody.parse(r.body);
const manifestPath = (...ids: string[]) => `/creatives/${CREATIVE}/approval-manifest?${ids.map((id) => `channel_account_ids=${id}`).join('&')}`;

/** Gives version 3 the text and image check runs the manifest needs (the brief run is seeded). */
const addRuns = () => {
  assert(data, 'src/mocks/data.ts is missing');
  const runs = mockServer.runs(data.VALIDATION_RUNS);
  const base = [...runs.values()].find((r) => r.creative_id === CREATIVE)!;
  for (const kind of ['text', 'image'] as const) {
    const id = `sim-run-multi-${kind}`;
    runs.set(id, { ...structuredClone(base), started_ms: Date.parse('2026-11-05T10:30:30Z'), final: { ...structuredClone(base.final), validation_run_id: id, input_kind: kind, creative_version: 3, outcome: 'PASS' } });
  }
};

/** Approves the post for these accounts and returns the decision. */
const approve = async (...ids: string[]) => {
  const m = manifestOf(await call('reviewer', 'GET', manifestPath(...ids)));
  const r = await call('reviewer', 'POST', '/approvals', {
    creative_id: CREATIVE, creative_version: m.creative_version, channel_account_ids: ids, manifest_sha256: m.manifest_sha256, decision: 'APPROVE', expected_sequence: m.latest_sequence,
  }, newKey());
  expect(r.status).toBe(201);
  return S.ApprovalRead.parse(r.body);
};
const batchBody = (a: S.ApprovalRead, ids: string[]) => ({
  publish_now: true, creative_id: a.creative_id, creative_version: a.creative_version, approval_id: a.approval_id, approval_manifest_hash: a.manifest_sha256,
  content_type: 'image', asset_id: a.manifest.asset!.asset_id, channel_account_ids: ids,
});

beforeAll(async () => {
  if (!data) return;
  await call('reviewer', 'GET', '/channel-accounts');
  addRuns();
});
afterEach(() => vi.useRealTimers());

withData('the fake manifest for several accounts', () => {
  it('is approval-manifest-v2 for two accounts, listing them in order', async () => {
    const r = await call('reviewer', 'GET', manifestPath(FB2, FB1));
    expect(r.status).toBe(200);
    const m = manifestOf(r);
    expect(m.manifest.manifest_schema).toBe('approval-manifest-v2');
    expect(m.manifest.placement.channel_account_id).toBeNull();
    expect(m.manifest.placement.channel_accounts).toEqual([{ channel_account_id: FB2, channel: 'facebook' }, { channel_account_id: FB1, channel: 'facebook' }]);
    expect(m.approvable).toBe(true);
  });

  it('is the same v1 manifest and hash for a one-item list as for channel_account_id', async () => {
    const one = manifestOf(await call('reviewer', 'GET', manifestPath(FB1)));
    const v1 = manifestOf(await call('reviewer', 'GET', `/creatives/${CREATIVE}/approval-manifest?channel_account_id=${FB1}`));
    expect(one.manifest_sha256).toBe(v1.manifest_sha256);
    expect(one.manifest.manifest_schema).toBe('approval-manifest-v1');
    expect('channel_accounts' in one.manifest.placement).toBe(false);
  });

  it('blocks an Instagram account for a Facebook draft, naming the account', async () => {
    const m = manifestOf(await call('reviewer', 'GET', manifestPath(FB1, IG1)));
    expect(m.approvable).toBe(false);
    expect(m.blockers).toMatchObject([{ code: 'ACCOUNT_FORMAT_NOT_SUPPORTED', channel_account_id: IG1 }]);
  });

  it('refuses both parameters, a repeated account and more than 10 accounts (422)', async () => {
    expect((await call('reviewer', 'GET', `${manifestPath(FB1, FB2)}&channel_account_id=${FB1}`)).status).toBe(422);
    expect((await call('reviewer', 'GET', manifestPath(FB1, FB1))).status).toBe(422);
    expect((await call('reviewer', 'GET', manifestPath(...Array.from({ length: 11 }, () => FB1)))).status).toBe(422);
  });
});

withData('the fake approval and batch for several accounts', () => {
  // A version takes one live publication per account, so each test starts with none.
  beforeEach(() => { mockServer.publications.clear(); });

  it('records one approval that covers both accounts', async () => {
    const a = await approve(FB1, FB2);
    expect(a.channel_account_ids).toEqual([FB1, FB2]);
    expect(a.manifest.placement.channel_accounts?.map((x) => x.channel_account_id)).toEqual([FB1, FB2]);
  });

  it('publishes once to every account, one publication each, and replays the same key', async () => {
    const a = await approve(FB1, FB2);
    const key = newKey();
    const r = await call('publisher', 'POST', '/publication-batches', batchBody(a, [FB1, FB2]), key);
    expect(r.status).toBe(202);
    const b = batchOf(r);
    expect(b.items.map((i) => [i.channel_account_id, i.batch_id])).toEqual([[FB1, b.batch_id], [FB2, b.batch_id]]);
    expect(Object.keys(b.counts)).toHaveLength(10);

    const again = await call('publisher', 'POST', '/publication-batches', batchBody(a, [FB1, FB2]), key);
    expect([again.status, batchOf(again).batch_id, again.headers.get('Idempotent-Replayed')]).toEqual([202, b.batch_id, 'true']);
    expect(fail(await call('publisher', 'POST', '/publication-batches', batchBody(a, [FB1]), key)).code).toBe('IDEMPOTENCY_KEY_REUSED');

    // When it is sent: the connected Page posts, the expired one is blocked, each on its own.
    const later = batchOf(await call('publisher', 'GET', `/publication-batches/${b.batch_id}`));
    expect(later.items.map((i) => [i.state, i.state_code])).toEqual([['PUBLISHED', 'SIMULATED'], ['BLOCKED', 'ACCOUNT_NOT_PUBLISHABLE']]);
    expect(later.counts).toMatchObject({ PUBLISHED: 1, BLOCKED: 1, QUEUED: 0 });
  });

  it('refuses the whole batch, naming each account, and creates nothing', async () => {
    const a = await approve(FB1);
    const before = (await call('publisher', 'GET', '/publications?limit=100')).body as { items: unknown[] };
    const r = await call('publisher', 'POST', '/publication-batches', batchBody(a, [FB1, FB2]), newKey());
    const err = fail(r);
    expect([r.status, err.code]).toEqual([409, 'PUBLICATION_BATCH_NOT_ALLOWED']);
    expect(err.details?.accounts).toEqual([{ channel_account_id: FB2, reason: 'ACCOUNT_NOT_COVERED', message: expect.any(String) as string, publication_id: null }]);
    const after = (await call('publisher', 'GET', '/publications?limit=100')).body as { items: unknown[] };
    expect(after.items).toHaveLength(before.items.length);
  });

  it('refuses an account that already has this version, with its publication', async () => {
    const a = await approve(FB1, FB2);
    const first = batchOf(await call('publisher', 'POST', '/publication-batches', batchBody(a, [FB1, FB2]), newKey()));
    const err = fail(await call('publisher', 'POST', '/publication-batches', batchBody(a, [FB1, FB2]), newKey()));
    expect(err.details?.accounts).toMatchObject([
      { channel_account_id: FB1, reason: 'PUBLICATION_EXISTS', publication_id: first.items[0].publication_id },
      { channel_account_id: FB2, reason: 'PUBLICATION_EXISTS', publication_id: first.items[1].publication_id },
    ]);
  });

  it('needs the publisher role, a key, and answers 404 for a batch it does not know', async () => {
    const a = await approve(FB1, FB2);
    expect((await call('reviewer', 'POST', '/publication-batches', batchBody(a, [FB1, FB2]), newKey())).status).toBe(403);
    expect((await call('publisher', 'POST', '/publication-batches', batchBody(a, [FB1, FB2]))).status).toBe(422);
    expect((await call('publisher', 'GET', '/publication-batches/sim-batch-none')).status).toBe(404);
  });
});
