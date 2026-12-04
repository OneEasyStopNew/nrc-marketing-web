// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import { ApiErrorBody } from '@/api/errors';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';
import { zonedToUtc } from './publishing';

/**
 * The fake publishing API (NRC-14, NRC-49): the publish form and the publication page are built and
 * tried against it, so its answers are checked against the same generated schemas the pages use.
 */

// The fake server answers from the local dummy data (src/mocks/data.ts), which is git-ignored.
// A clean checkout, such as the GitHub checks, has none, so these tests are skipped there.
const hasData = (await loadMockData()) !== null;
const withData = describe.skipIf(!hasData);

const FRESH = 'sim-cr-0003'; // seeded: approved an hour ago, has an image
const EXPIRED = 'sim-cr-0005'; // seeded: approved 30 hours ago, so the approval has run out
const tokens: Record<string, string> = {};
let n = 0;
const newKey = () => `key_${++n}_0000000000`;

const call = async (as: string, method: string, path: string, body?: unknown, extra: { key?: string; ifMatch?: string } = {}) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (extra.key) headers['Idempotency-Key'] = extra.key;
  if (extra.ifMatch) headers['If-Match'] = extra.ifMatch;
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const answer: unknown = await res.json();
  return { status: res.status, body: answer };
};

// Each answer is read through the generated schema, so a fake that drifts from the contract fails here.
interface Answer { body: unknown }
const pub = (r: Answer) => S.PublicationRead.parse(r.body);
const pubs = (r: Answer) => S.PublicationPage.parse(r.body);
const history = (r: Answer) => S.ApprovalHistory.parse(r.body);
const controls = (r: Answer) => S.PublishingControlsRead.parse(r.body);
const fail = (r: Answer) => S.ErrorBody.parse(r.body);

/** The request the publish form would send for a post: from its effective approval. */
const createBody = async (creative: string, patch: Record<string, unknown> = {}) => {
  const h = history(await call('publisher', 'GET', `/creatives/${creative}/approvals`));
  const a = h.items.find((x) => x.approval_id === h.effective.approval_id)!;
  return {
    publish_now: true, creative_id: creative, creative_version: a.creative_version, approval_id: a.approval_id, approval_manifest_hash: a.manifest_sha256,
    channel_account_id: a.manifest.placement.channel_account_id, content_type: 'image', asset_id: a.manifest.asset!.asset_id, ...patch,
  };
};
const make = async (creative = FRESH, patch: Record<string, unknown> = {}) => call('publisher', 'POST', '/publications', await createBody(creative, patch), { key: newKey() });

afterEach(() => vi.useRealTimers());
beforeAll(async () => { if (hasData) await call('publisher', 'GET', '/channel-accounts'); });

withData('seeded approvals', () => {
  it('a publisher can read the history of an approved post, and it is fresh', async () => {
    const r = await call('publisher', 'GET', `/creatives/${FRESH}/approvals`);
    expect(r.status).toBe(200);
    expect(history(r).effective).toMatchObject({ state: 'APPROVED', fresh: true, next_action: 'DISPATCH' });
  });

  it('the other seeded approval is older than a day, so it has expired', async () => {
    const r = await call('publisher', 'GET', `/creatives/${EXPIRED}/approvals`);
    expect(history(r).effective).toMatchObject({ state: 'STALE', fresh: false, stale_reasons: ['EXPIRED'] });
  });
});

describe('zonedToUtc', () => {
  it('turns a wall-clock time and a zone into the moment', () => {
    expect(zonedToUtc('2026-12-10T09:30:00', 'America/New_York')).toEqual({ utc: '2026-12-10T14:30:00.000Z' });
  });
  it('refuses a time that happens twice, and says both moments', () => {
    expect(zonedToUtc('2027-11-07T01:30:00', 'America/New_York')).toEqual({ problem: 'AMBIGUOUS_LOCAL_TIME', candidates: ['2027-11-07T05:30:00.000Z', '2027-11-07T06:30:00.000Z'] });
  });
  it('refuses a time that does not exist', () => {
    expect(zonedToUtc('2027-03-14T02:30:00', 'America/New_York')).toMatchObject({ problem: 'NONEXISTENT_LOCAL_TIME' });
  });
  it('refuses an unknown zone', () => {
    expect(zonedToUtc('2026-12-10T09:30:00', 'Mars/Base')).toMatchObject({ problem: 'UNKNOWN_TIME_ZONE' });
  });
});

withData('POST /publications', () => {
  it('needs the publication capability', async () => {
    const r = await call('creator', 'POST', '/publications', await createBody(FRESH), { key: newKey() });
    expect(r.status).toBe(403);
  });

  it('needs an Idempotency-Key', async () => {
    const r = await call('publisher', 'POST', '/publications', await createBody(FRESH));
    expect(r.status).toBe(422);
  });

  it('records a publication and its first attempt (202), once per key', async () => {
    const body = await createBody(FRESH);
    const key = newKey();
    const first = await call('publisher', 'POST', '/publications', body, { key });
    expect(first.status).toBe(202);
    const created = pub(first);
    expect(created).toMatchObject({ state: 'QUEUED', version: 1, publish_now: true, simulated: false, channel: 'facebook' });
    expect(created.attempts).toHaveLength(1);
    const again = await call('publisher', 'POST', '/publications', body, { key });
    expect(pub(again).publication_id).toBe(created.publication_id);
    const other = await call('publisher', 'POST', '/publications', { ...body, publish_now: false, scheduled_local_time: '2030-01-01T09:00:00', timezone: 'UTC' }, { key });
    expect([other.status, fail(other).code]).toEqual([409, 'IDEMPOTENCY_KEY_REUSED']);
  });

  it('a publish-now post is sent to the labelled simulator when it is read, never to Facebook', async () => {
    const made = await make();
    const got = pub(await call('publisher', 'GET', `/publications/${pub(made).publication_id}`));
    expect(got).toMatchObject({ state: 'PUBLISHED', state_code: 'SIMULATED', simulated: true });
    expect(got.state_message).toMatch(/^SIMULATED:/);
    expect(got.permalink_url).toMatch(/^https:\/\/simulated-facebook\.invalid\//);
    expect(got.version).toBeGreaterThan(1);
    expect(got.attempts[0]).toMatchObject({ state: 'PUBLISHED', simulated: true });
  });

  it('a later time is SCHEDULED with the moment worked out from the zone', async () => {
    const r = await make(FRESH, { publish_now: false, scheduled_local_time: '2030-12-10T09:30:00', timezone: 'America/New_York' });
    expect(pub(r)).toMatchObject({ state: 'SCHEDULED', scheduled_local_time: '2030-12-10T09:30:00', timezone: 'America/New_York', dispatch_at: '2030-12-10T14:30:00.000Z' });
  });

  it('refuses a time that happens twice (422 SCHEDULE_TIME_INVALID)', async () => {
    const r = await make(FRESH, { publish_now: false, scheduled_local_time: '2027-11-07T01:30:00', timezone: 'America/New_York' });
    const err = fail(r);
    expect([r.status, err.code, err.details?.reason]).toEqual([422, 'SCHEDULE_TIME_INVALID', 'AMBIGUOUS_LOCAL_TIME']);
    expect(S.PublicationRead.safeParse(r.body).success).toBe(false);
    expect(ApiErrorBody.safeParse(r.body).success).toBe(true);
  });

  it('an expired approval is refused: 409 PUBLICATION_NOT_ALLOWED, APPROVAL_NOT_FRESH, with its stale reasons and a request id', async () => {
    const r = await make(EXPIRED);
    const err = fail(r);
    expect([r.status, err.code]).toEqual([409, 'PUBLICATION_NOT_ALLOWED']);
    expect(err.details).toMatchObject({ reason: 'APPROVAL_NOT_FRESH', stale_reasons: ['EXPIRED'], decision: 'APPROVE' });
    expect(err.request_id).toBeTruthy();
  });

  it('an approval for another account is refused: APPROVAL_PLACEMENT_MISMATCH', async () => {
    const accounts = S.ChannelAccountPage.parse((await call('publisher', 'GET', '/channel-accounts')).body).items;
    const body = await createBody(FRESH);
    const other = accounts.find((a) => a.id !== body.channel_account_id)!.id;
    const r = await call('publisher', 'POST', '/publications', { ...body, channel_account_id: other }, { key: newKey() });
    const details = fail(r).details;
    expect([r.status, details?.reason, details?.fields]).toEqual([409, 'APPROVAL_PLACEMENT_MISMATCH', ['channel_account_id']]);
  });

  it('a hash that is not the approval\'s is refused', async () => {
    const r = await make(FRESH, { approval_manifest_hash: 'f'.repeat(64) });
    expect([r.status, fail(r).code]).toEqual([409, 'PUBLICATION_NOT_ALLOWED']);
  });
});

withData('an approval that runs out while the post waits', () => {
  it('turns the scheduled post BLOCKED with APPROVAL_NOT_FRESH, nothing sent, and retry is refused the same way', async () => {
    const made = await make(FRESH, { publish_now: false, scheduled_local_time: '2030-01-01T09:00:00', timezone: 'UTC' });
    const id = pub(made).publication_id;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2030-01-01T10:00:00Z'));
    const got = pub(await call('publisher', 'GET', `/publications/${id}`));
    expect(got).toMatchObject({ state: 'BLOCKED', state_code: 'APPROVAL_NOT_FRESH', provider_post_id: null, permalink_url: null });
    expect(got.attempts[0]).toMatchObject({ state: 'BLOCKED', failure_code: 'APPROVAL_NOT_FRESH', submitted_at: null });
    const retry = await call('publisher', 'POST', `/publications/${id}/retry`, undefined, { key: newKey(), ifMatch: `"${got.version}"` });
    const err = fail(retry);
    expect([retry.status, err.code, err.details?.reason]).toEqual([409, 'PUBLICATION_NOT_ALLOWED', 'APPROVAL_NOT_FRESH']);
  });
});

withData('GET /publications', () => {
  it('lists seeded publications newest first in the contract page shape, with the blocked and unknown cases', async () => {
    const r = await call('publisher', 'GET', '/publications?limit=100');
    const items = pubs(r).items;
    const states = items.map((p) => p.state);
    expect(states).toContain('BLOCKED');
    expect(states).toContain('UNKNOWN');
    expect(items.find((p) => p.state === 'BLOCKED')?.state_code).toBe('APPROVAL_NOT_FRESH');
    const times = items.map((p) => p.created_at);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it('filters by state and creative', async () => {
    const r = await call('publisher', 'GET', `/publications?state=BLOCKED&creative_id=${EXPIRED}&limit=50`);
    const items = pubs(r).items;
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((p) => p.state === 'BLOCKED' && p.creative_id === EXPIRED)).toBe(true);
  });

  it('pages by keyset: next_before gives the older ones, and the last page has none', async () => {
    const all = pubs(await call('publisher', 'GET', '/publications?limit=100')).items;
    expect(all.length).toBeGreaterThan(2);
    const first = pubs(await call('publisher', 'GET', '/publications?limit=2'));
    expect(first.items.map((p) => p.publication_id)).toEqual(all.slice(0, 2).map((p) => p.publication_id));
    expect(first.next_before).toBeTruthy();
    const next = pubs(await call('publisher', 'GET', `/publications?limit=2&before=${encodeURIComponent(first.next_before ?? '')}`));
    expect(next.items.map((p) => p.publication_id)).toEqual(all.slice(2, 4).map((p) => p.publication_id));
    const last = pubs(await call('publisher', 'GET', `/publications?limit=${all.length}`));
    expect(last.next_before).toBeNull();
  });

  it('answers the old dummy list in simulation when no limit is asked for', async () => {
    const r = await call('publisher', 'GET', '/publications');
    expect(Array.isArray(r.body)).toBe(true);
  });
});

withData('cancel, reschedule, retry and reconcile', () => {
  const scheduled = async () => pub(await make(FRESH, { publish_now: false, scheduled_local_time: '2031-05-01T09:00:00', timezone: 'UTC' }));
  const firstIn = async (state: string) => pubs(await call('publisher', 'GET', `/publications?state=${state}&limit=5`)).items[0];

  it('cancel needs If-Match (428), refuses an old version (412 with the current one), then cancels', async () => {
    const p = await scheduled();
    const none = await call('publisher', 'POST', `/publications/${p.publication_id}/cancel`, undefined, { key: newKey() });
    expect(none.status).toBe(428);
    const old = await call('publisher', 'POST', `/publications/${p.publication_id}/cancel`, undefined, { key: newKey(), ifMatch: '"99"' });
    const oldErr = fail(old);
    expect([old.status, oldErr.code, oldErr.details?.current_version]).toEqual([412, 'VERSION_CONFLICT', p.version]);
    const ok = await call('publisher', 'POST', `/publications/${p.publication_id}/cancel`, undefined, { key: newKey(), ifMatch: `"${p.version}"` });
    expect(ok.status).toBe(200);
    const cancelled = pub(ok);
    expect(cancelled).toMatchObject({ state: 'CANCELLED' });
    expect(cancelled.version).toBe(p.version + 1);
  });

  it('cancelling a published post is refused and says what may remain on the Page', async () => {
    const made = pub(await make());
    const got = pub(await call('publisher', 'GET', `/publications/${made.publication_id}`));
    const r = await call('publisher', 'POST', `/publications/${made.publication_id}/cancel`, undefined, { key: newKey(), ifMatch: `"${got.version}"` });
    const err = fail(r);
    expect([r.status, err.code, err.details?.state]).toEqual([409, 'PUBLICATION_STATE_CONFLICT', 'PUBLISHED']);
    expect(err.details?.residual_risk).toMatch(/Facebook Page/);
  });

  it('reschedule moves a scheduled post, and refuses one that was sent', async () => {
    const p = await scheduled();
    const r = await call('publisher', 'POST', `/publications/${p.publication_id}/reschedule`, { publish_now: false, scheduled_local_time: '2031-05-02T10:00:00', timezone: 'Europe/London' }, { key: newKey(), ifMatch: `"${p.version}"` });
    expect(r.status).toBe(200);
    expect(pub(r)).toMatchObject({ state: 'SCHEDULED', scheduled_local_time: '2031-05-02T10:00:00', timezone: 'Europe/London', dispatch_at: '2031-05-02T09:00:00.000Z' });
    const sent = pub(await make());
    const got = pub(await call('publisher', 'GET', `/publications/${sent.publication_id}`));
    const no = await call('publisher', 'POST', `/publications/${sent.publication_id}/reschedule`, { publish_now: true }, { key: newKey(), ifMatch: `"${got.version}"` });
    expect([no.status, fail(no).code]).toEqual([409, 'PUBLICATION_STATE_CONFLICT']);
  });

  it('retry gives a failed post a new attempt (202)', async () => {
    const failed = await firstIn('FAILED');
    expect(failed).toBeDefined();
    const r = await call('publisher', 'POST', `/publications/${failed.publication_id}/retry`, undefined, { key: newKey(), ifMatch: `"${failed.version}"` });
    expect(r.status).toBe(202);
    const retried = pub(r);
    expect(retried.state).toBe('QUEUED');
    expect(retried.attempts).toHaveLength(2);
    expect(retried.attempts.at(-1)?.trigger).toBe('retry');
  });

  it('retry is refused for an unknown outcome: reconcile it instead', async () => {
    const u = await firstIn('UNKNOWN');
    const r = await call('publisher', 'POST', `/publications/${u.publication_id}/retry`, undefined, { key: newKey(), ifMatch: `"${u.version}"` });
    expect([r.status, fail(r).code]).toEqual([409, 'PUBLICATION_STATE_CONFLICT']);
  });

  it('reconcile: a lookup with no Meta id needs a person (409 RECONCILE_NEEDS_REVIEW); a person needs a note', async () => {
    const u = await firstIn('UNKNOWN');
    const look = await call('publisher', 'POST', `/publications/${u.publication_id}/reconcile`, { resolution: 'lookup' }, { key: newKey() });
    expect([look.status, fail(look).code]).toEqual([409, 'RECONCILE_NEEDS_REVIEW']);
    const noNote = await call('publisher', 'POST', `/publications/${u.publication_id}/reconcile`, { resolution: 'confirmed_not_published' }, { key: newKey() });
    expect(noNote.status).toBe(422);
  });

  it('reconcile: a person who checked the Page and found nothing ends the attempt FAILED, so it can be retried', async () => {
    const u = await firstIn('UNKNOWN');
    const r = await call('publisher', 'POST', `/publications/${u.publication_id}/reconcile`, { resolution: 'confirmed_not_published', note: 'Checked the Page: the post is not there.' }, { key: newKey() });
    expect(r.status).toBe(202);
    const resolved = pub(r);
    expect(resolved.state).toBe('FAILED');
    expect(resolved.attempts.at(-1)).toMatchObject({ outcome_source: 'operator', resolution_note: 'Checked the Page: the post is not there.' });
    expect(resolved.attempts.at(-1)?.resolved_by).toBeTruthy();
  });

  it('reconcile on a post that is not UNKNOWN is a state conflict', async () => {
    const p = await scheduled();
    const r = await call('publisher', 'POST', `/publications/${p.publication_id}/reconcile`, { resolution: 'lookup' }, { key: newKey() });
    expect([r.status, fail(r).code]).toEqual([409, 'PUBLICATION_STATE_CONFLICT']);
  });
});

withData('publishing controls', () => {
  it('reads the mode (simulator) and pauses and resumes the tenant', async () => {
    const c = await call('publisher', 'GET', '/publishing-controls');
    expect(controls(c)).toMatchObject({ publishing_mode: 'simulator', tenant_paused: false });
    const short = await call('publisher', 'POST', '/publishing-controls/pause', { reason: 'x' }, { key: newKey() });
    expect(short.status).toBe(422);
    const p = await call('publisher', 'POST', '/publishing-controls/pause', { reason: 'Wrong study phone number' }, { key: newKey() });
    expect(controls(p)).toMatchObject({ tenant_paused: true, reason: 'Wrong study phone number' });

    // While paused a due post is held, not sent.
    const made = pub(await make());
    const held = pub(await call('publisher', 'GET', `/publications/${made.publication_id}`));
    expect(held).toMatchObject({ state: 'QUEUED', state_code: 'PUBLISHING_PAUSED' });

    const r = await call('publisher', 'POST', '/publishing-controls/resume', undefined, { key: newKey() });
    expect(controls(r)).toMatchObject({ tenant_paused: false, reason: null });
    const sent = pub(await call('publisher', 'GET', `/publications/${made.publication_id}`));
    expect(sent.state).toBe('PUBLISHED');
  });
});

withData('a publication of another organisation or an unknown id', () => {
  it('is 404', async () => {
    const r = await call('publisher', 'GET', '/publications/does-not-exist');
    expect(r.status).toBe(404);
  });
});
