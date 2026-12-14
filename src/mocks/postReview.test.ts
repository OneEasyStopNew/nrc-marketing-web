// @vitest-environment jsdom
import { afterEach, assert, beforeAll, describe, expect, it, vi } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/**
 * The fake review API (NRC-12): it must behave like the contract, because the
 * review page is built and tried against it until the real API is connected.
 */

// The fake server answers from the local dummy data (src/mocks/data.ts), which is git-ignored.
// A clean checkout, such as the GitHub checks, has none, so these tests are skipped there.
const data = await loadMockData();
const withData = describe.skipIf(!data);

const REVIEWER = 'reviewer';
const CREATIVE = 'sim-cr-0001'; // written by sim-creator, version 3, has an image and a passed brief check
const OWN = 'sim-cr-0005'; // written by sim-admin
const NEEDS_PERSON = 'sim-cr-0003'; // version 2, has an image; its image check will need a person

let n = 0;

const call = async (as: string, method: string, path: string, body?: unknown, key?: string) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (key) headers['Idempotency-Key'] = key;
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const answer: unknown = await res.json();
  return { status: res.status, body: answer };
};
const tokens: Record<string, string> = {};

// Each answer is read through the generated schema, so a fake that drifts from the contract fails here.
interface Answer { body: unknown }
const accountPage = (r: Answer) => S.ChannelAccountPage.parse(r.body);
const manifestOf = (r: Answer) => S.ApprovalManifestRead.parse(r.body);
const history = (r: Answer) => S.ApprovalHistory.parse(r.body);
const fail = (r: Answer) => S.ErrorBody.parse(r.body);
const newKey = () => `key_${++n}_0000000000`;

/** Gives a version the text and image check runs the manifest needs (the brief run is seeded). */
const addRuns = (id: string, version: number, outcome: 'PASS' | 'NEEDS_REVIEW' = 'PASS') => {
  assert(data, 'src/mocks/data.ts is missing');
  const runs = mockServer.runs(data.VALIDATION_RUNS);
  const base = [...runs.values()].find((r) => r.creative_id === 'sim-cr-0001')!;
  for (const kind of id === CREATIVE ? (['text', 'image'] as const) : (['brief', 'text', 'image'] as const)) {
    const id2 = `sim-run-${id}-${kind}-${outcome}`;
    runs.set(id2, {
      ...structuredClone(base), creative_id: id, started_ms: Date.parse('2026-11-05T10:30:30Z'),
      final: {
        ...structuredClone(base.final), validation_run_id: id2, input_kind: kind, creative_version: version, outcome: kind === 'image' ? outcome : 'PASS',
        rule_results: kind === 'image' && outcome === 'NEEDS_REVIEW'
          ? [{ rule_id: 'SIM-IMG-9', rule_version: 1, mandatory: false, result: 'NEEDS_REVIEW', reason: null }]
          : base.final.rule_results,
      },
    });
  }
};

let account = '';
beforeAll(async () => {
  if (!data) return;
  const page = await call(REVIEWER, 'GET', '/channel-accounts');
  account = accountPage(page).items[0].id;
  addRuns(CREATIVE, 3);
});
afterEach(() => vi.useRealTimers());

withData('fake channel accounts', () => {
  it('lists the accounts of every network the API connects, in the contract shape', async () => {
    const r = await call(REVIEWER, 'GET', '/channel-accounts');
    expect(r.status).toBe(200);
    const items = accountPage(r).items;
    expect(items[0].channel).toBe('facebook');
    expect(items.every((a) => ['facebook', 'instagram', 'threads', 'tiktok', 'linkedin', 'youtube'].includes(a.channel))).toBe(true);
  });
});

withData('fake approval manifest', () => {
  it('has a PLACEMENT_MISSING blocker until an account is chosen', async () => {
    const r = await call(REVIEWER, 'GET', `/creatives/${CREATIVE}/approval-manifest`);
    const m = manifestOf(r);
    expect(m.approvable).toBe(false);
    expect(m.blockers.map((b) => b.code)).toContain('PLACEMENT_MISSING');
  });

  it('is approvable for an account when every check passed, with a hash that changes with the account', async () => {
    const r = await call(REVIEWER, 'GET', `/creatives/${CREATIVE}/approval-manifest?channel_account_id=${account}`);
    const m = manifestOf(r);
    expect(m.blockers).toEqual([]);
    expect(m.approvable).toBe(true);
    expect(m.manifest.placement.channel_account_id).toBe(account);
    const other = await call(REVIEWER, 'GET', '/channel-accounts');
    const second = accountPage(other).items[1].id;
    const r2 = await call(REVIEWER, 'GET', `/creatives/${CREATIVE}/approval-manifest?channel_account_id=${second}`);
    expect(manifestOf(r2).manifest_sha256).not.toBe(m.manifest_sha256);
    expect(m.manifest_sha256).toMatch(/^sim-/);
  });

  it('names the checks a version is missing as blockers', async () => {
    const r = await call(REVIEWER, 'GET', `/creatives/sim-cr-0006/approval-manifest?channel_account_id=${account}`);
    const m = manifestOf(r);
    expect(m.approvable).toBe(false);
    expect(m.blockers.some((b) => b.code === 'VALIDATION_MISSING')).toBe(true);
  });

  it('asks for an adjudication of a rule that needs a person', async () => {
    addRuns(NEEDS_PERSON, 2, 'NEEDS_REVIEW');
    const r = await call(REVIEWER, 'GET', `/creatives/${NEEDS_PERSON}/approval-manifest?channel_account_id=${account}`);
    expect(manifestOf(r).adjudications_required.map((a) => a.rule_id)).toEqual(['SIM-IMG-9']);
  });

  // As the API (CreativeReader, API main and #100): anyone who can read the draft reads the manifest;
  // only approval:decide may record a decision.
  it('lets a person who can read the draft read it', async () => {
    const r = await call('creator', 'GET', `/creatives/${CREATIVE}/approval-manifest`);
    expect(r.status).toBe(200);
  });
});

withData('fake decisions', () => {
  const manifest = async () => manifestOf(await call(REVIEWER, 'GET', `/creatives/${CREATIVE}/approval-manifest?channel_account_id=${account}`));
  const body = (m: S.ApprovalManifestRead, patch: Record<string, unknown> = {}) => ({
    creative_id: m.creative_id, creative_version: m.creative_version, channel_account_id: account, manifest_sha256: m.manifest_sha256,
    decision: 'APPROVE', reason: null, adjudications: [], expected_sequence: m.latest_sequence, ...patch,
  });

  it('refuses the person who wrote the post', async () => {
    const m = manifestOf(await call('admin', 'GET', `/creatives/${OWN}/approval-manifest?channel_account_id=${account}`));
    const r = await call('admin', 'POST', '/approvals', body(m), newKey());
    expect(r.status).toBe(403);
    expect(fail(r).code).toBe('SELF_APPROVAL_NOT_ALLOWED');
  });

  it('refuses when the post changed after the manifest was read', async () => {
    const m = await manifest();
    const r = await call(REVIEWER, 'POST', '/approvals', body(m, { manifest_sha256: 'sim-stale' }), newKey());
    expect([r.status, fail(r).code]).toEqual([409, 'APPROVAL_MANIFEST_MISMATCH']);
  });

  it('refuses when someone else decided first, and says the current sequence', async () => {
    const m = await manifest();
    const r = await call(REVIEWER, 'POST', '/approvals', body(m, { expected_sequence: m.latest_sequence + 5 }), newKey());
    const err = fail(r);
    expect([r.status, err.code]).toEqual([409, 'DECISION_CONFLICT']);
    expect(err.details?.current_sequence).toBe(m.latest_sequence);
  });

  it('needs a reason to reject, and an adjudication to approve what a person must decide', async () => {
    const m = await manifest();
    const noReason = await call(REVIEWER, 'POST', '/approvals', body(m, { decision: 'REJECT' }), newKey());
    expect(noReason.status).toBe(422);
    const adj = manifestOf(await call(REVIEWER, 'GET', `/creatives/${NEEDS_PERSON}/approval-manifest?channel_account_id=${account}`));
    const r = await call(REVIEWER, 'POST', '/approvals', {
      ...body(adj), creative_id: NEEDS_PERSON,
    }, newKey());
    const err = fail(r);
    expect([r.status, err.code]).toEqual([409, 'APPROVAL_NOT_ALLOWED']);
    expect(err.details?.missing_adjudications).toMatchObject([{ rule_id: 'SIM-IMG-9' }]);
  });

  it('records an approval once per Idempotency-Key, shows it as fresh, and lets it expire after a day', async () => {
    const m = await manifest();
    const key = newKey();
    const first = await call(REVIEWER, 'POST', '/approvals', body(m), key);
    expect(first.status).toBe(201);
    const approval = S.ApprovalRead.parse(first.body);
    const again = await call(REVIEWER, 'POST', '/approvals', body(m), key);
    expect(S.ApprovalRead.parse(again.body).approval_id).toBe(approval.approval_id);

    const h = history(await call(REVIEWER, 'GET', `/creatives/${CREATIVE}/approvals`));
    expect(h.items).toHaveLength(1);
    expect(h.effective).toMatchObject({ state: 'APPROVED', fresh: true, next_action: 'DISPATCH' });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 25 * 3600 * 1000);
    const later = history(await call(REVIEWER, 'GET', `/creatives/${CREATIVE}/approvals`));
    expect(later.effective).toMatchObject({ fresh: false, stale_reasons: ['EXPIRED'] });
    expect(later.effective.state).toBe('STALE');
    expect(later.items[0]).toMatchObject({ fresh: false, stale_reasons: ['EXPIRED'] });
  });
});

withData('fake review queue (POST /approvals/search)', () => {
  const search = async (state: string[]) => S.ApprovalPage.parse((await call(REVIEWER, 'POST', '/approvals/search', {
    q: CREATIVE, state, sort: 'submitted_at', direction: 'desc', page: 1, page_size: 50,
  })).body);

  it('moves a version to Decided once a decision is recorded on the review page', async () => {
    const m = manifestOf(await call(REVIEWER, 'GET', `/creatives/${CREATIVE}/approval-manifest?channel_account_id=${account}`));
    const r = await call(REVIEWER, 'POST', '/approvals', {
      creative_id: m.creative_id, creative_version: m.creative_version, channel_account_id: account, manifest_sha256: m.manifest_sha256,
      decision: 'REQUEST_CHANGES', reason: 'Name the study site in the caption.', adjudications: [], expected_sequence: m.latest_sequence,
    }, newKey());
    expect(r.status).toBe(201);

    const decided = await search(['CHANGES_REQUESTED']);
    expect(decided.items.find((a) => a.creative_id === CREATIVE && a.creative_version === m.creative_version)).toMatchObject({
      state: 'CHANGES_REQUESTED', decided_by: 'sim-reviewer', reason: 'Name the study site in the caption.',
    });
    const waiting = await search(['PENDING']);
    expect(waiting.items.some((a) => a.creative_id === CREATIVE && a.creative_version === m.creative_version)).toBe(false);
  });
});
