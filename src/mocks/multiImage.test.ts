// @vitest-environment jsdom
import { assert, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/**
 * The fake of several images in one post (NRC-32, Dinesh's API PR #100): the draft, review and
 * publish screens are built against it, so its answers are read through the same generated
 * schemas, and it refuses what #100 refuses.
 */

// The fake server answers from the local dummy data (src/mocks/data.ts), which is git-ignored.
const data = await loadMockData();
const withData = describe.skipIf(!data);

const CREATIVE = 'sim-cr-0001'; // a Facebook feed image draft, version 3, with its own image sim-asset-0001
const FIRST = 'sim-asset-0001';
const SECOND = 'sim-asset-multi-2'; // a second image generated for version 3 (added below)
const OTHER = 'sim-asset-0003'; // another draft's image
const FB1 = 'sim-acc-fb-1';

const tokens: Record<string, string> = {};
let n = 0;
const newKey = () => `key_mi${++n}_0000000000`;
const call = async (as: string, method: string, path: string, body?: unknown, opts: { key?: string; ifMatch?: string } = {}) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.key) headers['Idempotency-Key'] = opts.key;
  if (opts.ifMatch) headers['If-Match'] = opts.ifMatch;
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as unknown };
};
const list = (r: { body: unknown }) => S.MediaItemsRead.parse(r.body);
const manifestOf = (r: { body: unknown }) => S.ApprovalManifestRead.parse(r.body);
const fail = (r: { body: unknown }) => S.ErrorBody.parse(r.body);
const put = (ids: string[], ifMatch = '"3"') => call('creator', 'PUT', `/creatives/${CREATIVE}/media-items`, { asset_ids: ids }, { ifMatch });

/** A second finished image for version 3, as a second "Generate image" makes. */
const addSecondImage = () => {
  const first = data!.ASSETS.find((a) => a.asset_id === FIRST)!;
  mockServer.jobs().set('job-multi-2', {
    job_id: 'job-multi-2', tenant_id: first.tenant_id, creative_id: CREATIVE, creative_version: 3, started_ms: Date.parse('2026-11-05T10:00:00Z'),
    asset: { ...first, asset_id: SECOND, created_at: '2026-11-05T10:00:04Z' },
  });
};

/** Passed checks for the caption and for each listed image (the brief run is seeded). */
const addRuns = (images: string[]) => {
  assert(data, 'src/mocks/data.ts is missing');
  const runs = mockServer.runs(data.VALIDATION_RUNS);
  const base = [...runs.values()].find((r) => r.creative_id === CREATIVE)!;
  const add = (id: string, kind: 'text' | 'image', asset: string | null) =>
    runs.set(id, { ...structuredClone(base), started_ms: Date.parse('2026-11-05T10:30:30Z'), final: { ...structuredClone(base.final), validation_run_id: id, input_kind: kind, creative_version: 3, outcome: 'PASS', asset_id: asset } });
  add('sim-run-mi-text', 'text', null);
  images.forEach((a, i) => add(`sim-run-mi-image-${i}`, 'image', a));
};

beforeAll(async () => {
  if (!data) return;
  await call('reviewer', 'GET', '/channel-accounts');
  addSecondImage();
});
beforeEach(() => { mockServer.mediaItems.clear(); mockServer.publications.clear(); });

withData('the fake image list (PUT/GET media-items)', () => {
  it('is empty (revision 0) for a single-image post', async () => {
    const r = list(await call('creator', 'GET', `/creatives/${CREATIVE}/media-items`));
    expect([r.revision, r.asset_ids, r.set_by]).toEqual([0, [], null]);
  });

  it('sets the list whole, in order, and the same list changes nothing', async () => {
    const r = await put([SECOND, FIRST]);
    expect(r.status).toBe(200);
    expect(list(r)).toMatchObject({ revision: 1, asset_ids: [SECOND, FIRST], creative_version: 3 });
    expect(list(await put([SECOND, FIRST])).revision).toBe(1);
    expect(list(await put([FIRST, SECOND])).revision).toBe(2);
    expect(list(await call('creator', 'GET', `/creatives/${CREATIVE}/media-items?version=3`)).asset_ids).toEqual([FIRST, SECOND]);
  });

  it('refuses as #100 does', async () => {
    expect((await call('creator', 'PUT', `/creatives/${CREATIVE}/media-items`, { asset_ids: [FIRST, SECOND] })).status).toBe(428);
    expect((await put([FIRST, SECOND], '"2"')).status).toBe(412);
    const one = await put([FIRST]);
    expect([one.status, fail(one).code, fail(one).details]).toEqual([409, 'MEDIA_ITEMS_NOT_SUPPORTED', { reason: 'MEDIA_ITEM_COUNT', count: 1, min_items: 2, max_items: 10 }]);
    const foreign = await put([FIRST, OTHER]);
    expect([foreign.status, fail(foreign).details]).toEqual([404, { asset_ids: [OTHER] }]);
    expect((await put([FIRST, FIRST])).status).toBe(422);
    expect((await call('reviewer', 'PUT', `/creatives/${CREATIVE}/media-items`, { asset_ids: [FIRST, SECOND] }, { ifMatch: '"3"' })).status).toBe(403);
  });

  it('keeps the first image listable after a new picture becomes the draft image', async () => {
    const draft = mockServer.creatives(data!.CREATIVES).get(CREATIVE)!;
    draft.asset_id = SECOND; // as a finished "Generate image" job does
    try {
      expect((await put([FIRST, SECOND])).status).toBe(200);
    } finally {
      draft.asset_id = FIRST;
    }
  });
});

withData('the fake multi-image manifest', () => {
  it('lists the images in order and names the image that has no check; a creator can read it', async () => {
    await put([FIRST, SECOND]);
    const m = manifestOf(await call('creator', 'GET', `/creatives/${CREATIVE}/approval-manifest`));
    expect(m.manifest.assets?.map((a) => a.asset_id)).toEqual([FIRST, SECOND]);
    expect(m.manifest.asset?.asset_id).toBe(FIRST);
    expect(m.blockers.filter((b) => b.code === 'IMAGE_NOT_VALIDATED').map((b) => [b.asset_id, b.position])).toEqual(
      m.manifest.validation_runs.some((r) => r.asset_id === FIRST) ? [[SECOND, 1]] : [[FIRST, 0], [SECOND, 1]],
    );
  });

  it('a single-image manifest has no assets and no asset_id on its runs', async () => {
    const m = manifestOf(await call('reviewer', 'GET', `/creatives/${CREATIVE}/approval-manifest?channel_account_id=${FB1}`));
    expect('assets' in m.manifest).toBe(false);
    expect(m.manifest.validation_runs.every((r) => !('asset_id' in r))).toBe(true);
  });
});

withData('approving and publishing several images', () => {
  const approve = async () => {
    const m = manifestOf(await call('reviewer', 'GET', `/creatives/${CREATIVE}/approval-manifest?channel_account_id=${FB1}`));
    expect(m.blockers).toEqual([]);
    const r = await call('reviewer', 'POST', '/approvals', {
      creative_id: CREATIVE, creative_version: 3, channel_account_id: FB1, manifest_sha256: m.manifest_sha256, decision: 'APPROVE', expected_sequence: m.latest_sequence,
    }, { key: newKey() });
    expect(r.status).toBe(201);
    return S.ApprovalRead.parse(r.body);
  };
  const body = (a: S.ApprovalRead, media: Record<string, unknown>) => ({
    publish_now: true, creative_id: CREATIVE, creative_version: 3, approval_id: a.approval_id, approval_manifest_hash: a.manifest_sha256, channel_account_id: FB1, ...media,
  });

  it('publishes exactly the approved images in order, and refuses anything else', async () => {
    addRuns([FIRST, SECOND]);
    await put([FIRST, SECOND]);
    const a = await approve();
    expect(a.manifest.assets?.map((x) => x.asset_id)).toEqual([FIRST, SECOND]);

    const single = await call('publisher', 'POST', '/publications', body(a, { content_type: 'image', asset_id: FIRST }), { key: newKey() });
    expect([single.status, (fail(single).details as { reason?: string }).reason]).toEqual([409, 'APPROVAL_MISMATCH']);
    const swapped = await call('publisher', 'POST', '/publications', body(a, { content_type: 'multi_image', asset_ids: [SECOND, FIRST] }), { key: newKey() });
    expect(swapped.status).toBe(409);

    const ok = await call('publisher', 'POST', '/publications', body(a, { content_type: 'multi_image', asset_ids: [FIRST, SECOND] }), { key: newKey() });
    expect(ok.status).toBe(202);
    const p = S.PublicationRead.parse(ok.body);
    expect([p.content_type, p.asset_ids, p.asset_id]).toEqual(['multi_image', [FIRST, SECOND], FIRST]);
  });

  it('a new order after the approval makes it out of date (ASSET_CHANGED)', async () => {
    addRuns([FIRST, SECOND]);
    await put([FIRST, SECOND]);
    await approve();
    await put([SECOND, FIRST]);
    const h = S.ApprovalHistory.parse((await call('reviewer', 'GET', `/creatives/${CREATIVE}/approvals`)).body);
    expect(h.effective.fresh).toBe(false);
    expect(h.effective.stale_reasons).toContain('ASSET_CHANGED');
  });
});
