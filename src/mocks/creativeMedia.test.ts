// @vitest-environment jsdom
import { assert, describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/** The fake "use an uploaded image" must answer like API main (app/services/creative_media.py). */

const data = await loadMockData();
const withData = describe.skipIf(!data?.STUDIES);

const token = mockServer.issueToken('creator');
const key = () => `sim_${crypto.randomUUID().replace(/-/g, '')}`;
const call = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}) => {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc', ...extra };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json().catch(() => null)) as unknown };
};
const code = (r: { body: unknown }) => S.ErrorBody.parse(r.body).code;

/** A draft of the study on the given channel, and its version. */
async function draft(studyId: string, channel: 'instagram' | 'facebook'): Promise<{ id: string; version: number }> {
  const r = await call('POST', '/creatives', {
    study_id: studyId, language: 'en', channel, post_format: 'feed_image',
    prompt: 'Placeholder brief: a bright clinic hallway, no people (simulation).', caption: null,
  }, { 'Idempotency-Key': key() });
  expect(r.status).toBe(201);
  const c = r.body as { id: string; version: number };
  return { id: c.id, version: c.version };
}

/** An uploaded image of the study that passed inspection. */
async function readyUpload(studyId: string): Promise<string> {
  const made = await call('POST', '/assets/uploads', {
    study_id: studyId, name: 'sim-hallway.png', mime_type: 'image/png', size_bytes: 1000, checksum_sha256: 'a'.repeat(64),
    authorization: { identifiable_person: false },
  }, { 'Idempotency-Key': key() });
  expect(made.status).toBe(201);
  const u = made.body as { asset_id: string; upload: { url: string } };
  await mockFetch(u.upload.url, { method: 'PUT', body: 'x' });
  expect((await call('POST', `/assets/${u.asset_id}/complete`)).status).toBe(202);
  for (let i = 0; i < 3; i++) await call('GET', `/assets/uploads/${u.asset_id}`);
  return u.asset_id;
}

withData('fake: use an uploaded image on an Instagram post', () => {
  const studyId = (data?.STUDIES['sim-nrc'] ?? []).find((s) => s.recruitment_status === 'recruiting')?.study_id ?? '';

  it('makes the Instagram copy the image of the current version, without a new version', async () => {
    const c = await draft(studyId, 'instagram');
    const upload = await readyUpload(studyId);
    const r = await call('POST', `/creatives/${c.id}/media`, { asset_id: upload }, { 'If-Match': `"${c.version}"`, 'Idempotency-Key': key() });
    expect(r.status).toBe(201);
    const a = S.AttachedMedia.parse(r.body);
    expect(a.source_asset_id).toBe(upload);
    expect(a.creative_version).toBe(c.version);
    expect(a.mime_type).toBe('image/jpeg');
    const after = await call('GET', `/creatives/${c.id}`);
    expect((after.body as { version: number; asset_id: string | null })).toMatchObject({ version: c.version, asset_id: a.asset_id });
    expect((await call('GET', `/assets/${a.asset_id}`)).status).toBe(200);
  });

  it('keeps one image per post: a finished generation never puts its picture back over an upload (NRC-18)', async () => {
    const c = await draft(studyId, 'instagram');
    const jobId = `sim-job-${crypto.randomUUID().slice(0, 8)}`;
    // A generation that finished long ago for this version.
    mockServer.jobs().set(jobId, {
      job_id: jobId, tenant_id: 'sim-nrc', creative_id: c.id, creative_version: c.version, started_ms: Date.now() - 60_000,
      asset: { asset_id: `sim-gen-${jobId}` } as Parameters<ReturnType<typeof mockServer.jobs>['set']>[1]['asset'],
    });
    await call('GET', `/jobs/${jobId}`);
    expect((await call('GET', `/creatives/${c.id}`)).body).toMatchObject({ asset_id: `sim-gen-${jobId}` });

    const upload = await readyUpload(studyId);
    const a = S.AttachedMedia.parse((await call('POST', `/creatives/${c.id}/media`, { asset_id: upload }, { 'If-Match': `"${c.version}"`, 'Idempotency-Key': key() })).body);
    await call('GET', `/jobs/${jobId}`);
    expect((await call('GET', `/creatives/${c.id}`)).body).toMatchObject({ version: c.version, asset_id: a.asset_id });
  });

  it('answers a retry with the same key with the same copy', async () => {
    const c = await draft(studyId, 'instagram');
    const upload = await readyUpload(studyId);
    const k = key();
    const first = S.AttachedMedia.parse((await call('POST', `/creatives/${c.id}/media`, { asset_id: upload }, { 'If-Match': `"${c.version}"`, 'Idempotency-Key': k })).body);
    const again = S.AttachedMedia.parse((await call('POST', `/creatives/${c.id}/media`, { asset_id: upload }, { 'If-Match': `"${c.version}"`, 'Idempotency-Key': k })).body);
    expect(again.asset_id).toBe(first.asset_id);
  });

  it('refuses a Facebook draft, an old version and a file that is not an upload of the study', async () => {
    const fb = await draft(studyId, 'facebook');
    const upload = await readyUpload(studyId);
    const notIg = await call('POST', `/creatives/${fb.id}/media`, { asset_id: upload }, { 'If-Match': `"${fb.version}"`, 'Idempotency-Key': key() });
    expect([notIg.status, code(notIg)]).toEqual([409, 'MEDIA_ATTACH_NOT_SUPPORTED']);

    const ig = await draft(studyId, 'instagram');
    const old = await call('POST', `/creatives/${ig.id}/media`, { asset_id: upload }, { 'If-Match': `"${ig.version + 1}"`, 'Idempotency-Key': key() });
    expect([old.status, code(old)]).toEqual([412, 'VERSION_CONFLICT']);
    const missing = await call('POST', `/creatives/${ig.id}/media`, { asset_id: upload }, { 'Idempotency-Key': key() });
    expect(missing.status).toBe(428);
    const unknown = await call('POST', `/creatives/${ig.id}/media`, { asset_id: 'sim-no-such-upload' }, { 'If-Match': `"${ig.version}"`, 'Idempotency-Key': key() });
    expect(unknown.status).toBe(404);
  });

  it('is refused to a role that cannot write drafts', async () => {
    const reviewer = mockServer.issueToken('reviewer');
    const res = await mockFetch(`http://localhost${API_PREFIX}/creatives/any/media`, {
      method: 'POST', body: JSON.stringify({ asset_id: 'x' }),
      headers: { Authorization: `Bearer ${reviewer}`, [TENANT_HEADER]: 'sim-nrc', 'Content-Type': 'application/json', 'If-Match': '"1"', 'Idempotency-Key': key() },
    });
    assert(res.status === 403);
  });
});
