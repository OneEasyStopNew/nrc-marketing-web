// @vitest-environment jsdom
import { assert, beforeAll, describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/**
 * Two of Dinesh's API pull requests in the fake server: "Post for ad?" and IRB details on an
 * approval (PR 81), and reading an older version of a draft with its own checks (PR 82).
 */

// The fake server answers from the local dummy data (src/mocks/data.ts), which is git-ignored.
// A clean checkout, such as the GitHub checks, has none, so these tests are skipped there.
const data = await loadMockData();
const withData = describe.skipIf(!data);

const REVIEWER = 'reviewer';
const CREATIVE = 'sim-cr-0001'; // written by sim-creator, version 3, has an image and a passed brief check
const tokens: Record<string, string> = {};
let n = 0;
const call = async (as: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const h: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc', ...headers };
  if (body !== undefined) { h['Content-Type'] = 'application/json'; h['Idempotency-Key'] ??= `key_ad_${++n}_000000`; }
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as unknown };
};
const fail = (r: { body: unknown }) => S.ErrorBody.parse(r.body);
// As the app reads a draft (api/creatives.ts): older dummy drafts have no image_text.
const Draft = S.CreativeRead.partial({ image_text: true });

let account = '';
beforeAll(async () => {
  if (!data) return;
  account = S.ChannelAccountPage.parse((await call(REVIEWER, 'GET', '/channel-accounts')).body).items[0].id;
  // Passed text and image checks for version 3, so the post can be approved.
  const runs = mockServer.runs(data.VALIDATION_RUNS);
  const base = [...runs.values()].find((r) => r.creative_id === CREATIVE);
  assert(base, 'a seeded run of sim-cr-0001');
  for (const kind of ['text', 'image'] as const) {
    const id = `sim-run-ad-${kind}`;
    runs.set(id, { ...structuredClone(base), started_ms: Date.parse('2026-11-05T10:30:30Z'), final: { ...structuredClone(base.final), validation_run_id: id, input_kind: kind, creative_version: 3, outcome: 'PASS' } });
  }
});

withData('Post for ad and IRB on an approval (PR 81)', () => {
  const manifest = async () => S.ApprovalManifestRead.parse((await call(REVIEWER, 'GET', `/creatives/${CREATIVE}/approval-manifest?channel_account_id=${account}`)).body);
  const body = (m: S.ApprovalManifestRead, patch: Record<string, unknown> = {}) => ({
    creative_id: m.creative_id, creative_version: m.creative_version, channel_account_id: account, manifest_sha256: m.manifest_sha256,
    decision: 'APPROVE', reason: null, adjudications: [], expected_sequence: m.latest_sequence, ...patch,
  });
  const fieldType = (r: { body: unknown }) => (fail(r).details as { fields: { type: string; loc: string[] }[] }).fields[0];

  it('refuses IRB details without post_for_ad, post_for_ad with anything but Approve, and a text "true"', async () => {
    const m = await manifest();
    expect((await call(REVIEWER, 'POST', '/approvals', body(m, { irb: { reference: 'IRB-1' } }))).status).toBe(422);
    expect((await call(REVIEWER, 'POST', '/approvals', body(m, { decision: 'REJECT', reason: 'Wrong study.', post_for_ad: true }))).status).toBe(422);
    const text = await call(REVIEWER, 'POST', '/approvals', body(m, { post_for_ad: 'true' }));
    expect(text.status).toBe(422);
    expect(fieldType(text)).toMatchObject({ loc: ['body', 'post_for_ad'], type: 'bool_type' });
  });

  it('refuses an IRB date after today (UTC) as irb_date_in_future', async () => {
    const m = await manifest();
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const r = await call(REVIEWER, 'POST', '/approvals', body(m, { post_for_ad: true, irb: { approval_date: tomorrow } }));
    expect(r.status).toBe(422);
    expect(fieldType(r)).toMatchObject({ loc: ['body', 'irb', 'approval_date'], type: 'irb_date_in_future' });
  });

  it('records the answer and trimmed IRB details, shows them in the history and marks the queue item', async () => {
    const m = await manifest();
    const sent = body(m, { post_for_ad: true, irb: { reference: ' IRB-0042 ', board_name: '', approval_date: '2026-12-01', note: null } });
    const r = await call(REVIEWER, 'POST', '/approvals', sent);
    expect(r.status).toBe(201);
    const approval = S.ApprovalRead.parse(r.body);
    expect(approval).toMatchObject({ post_for_ad: true, irb: { reference: 'IRB-0042', board_name: null, approval_date: '2026-12-01', note: null } });

    const h = S.ApprovalHistory.parse((await call(REVIEWER, 'GET', `/creatives/${CREATIVE}/approvals`)).body);
    expect(h.items[0]).toMatchObject({ approval_id: approval.approval_id, post_for_ad: true });

    const queue = S.ApprovalPage.parse((await call(REVIEWER, 'POST', '/approvals/search', { sort: 'submitted_at', direction: 'desc', page: 1, page_size: 50, state: ['APPROVED'] })).body);
    expect(queue.items.find((a) => a.creative_id === CREATIVE)?.post_for_ad).toBe(true);

    // The same decision on the same manifest again: the recorded one back, but not with other details.
    const same = await call(REVIEWER, 'POST', '/approvals', sent);
    expect(same.status).toBe(201);
    expect(S.ApprovalRead.parse(same.body).approval_id).toBe(approval.approval_id);
    const other = await call(REVIEWER, 'POST', '/approvals', body(m, { post_for_ad: false }));
    expect(other.status).toBe(409);
    expect(fail(other)).toMatchObject({ code: 'AD_DETAILS_CONFLICT', details: { approval_id: approval.approval_id, recorded: { post_for_ad: true } } });
  });
});

withData('an older version of a draft (PR 82)', () => {
  it('reads the current version with current_version, and an older one with its own checks', async () => {
    const now = Draft.parse((await call('creator', 'GET', `/creatives/${CREATIVE}`)).body);
    expect(now.current_version).toBe(now.version);

    // An edit makes a new version; the one before it can still be read as it was.
    const edit = await call('creator', 'PATCH', `/creatives/${CREATIVE}`, { current_prompt: `${now.current_prompt} (edited)` }, { 'If-Match': `"${now.version}"` });
    expect(edit.status).toBe(200);
    const old = Draft.parse((await call('creator', 'GET', `/creatives/${CREATIVE}?creative_version=${now.version}`)).body);
    expect(old).toMatchObject({ version: now.version, current_version: now.version + 1, current_prompt: now.current_prompt });
    const runs = old.validation_runs ?? [];
    expect(runs.length).toBeGreaterThan(0);
    expect(runs.every((r) => r.creative_version === now.version)).toBe(true);
  });

  it('answers 404 for a version the draft never had and 422 for one that is not a number of 1 or more', async () => {
    expect((await call('creator', 'GET', `/creatives/${CREATIVE}?creative_version=99`)).status).toBe(404);
    expect((await call('creator', 'GET', `/creatives/${CREATIVE}?creative_version=0`)).status).toBe(422);
    expect((await call('creator', 'GET', `/creatives/${CREATIVE}?creative_version=two`)).status).toBe(422);
  });
});
