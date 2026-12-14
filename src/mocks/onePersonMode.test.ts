// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/**
 * NRC-65 (API PR #89): in one-person mode a login holding every capability acts alone. It may
 * approve its own post (the decision records self_approved) and activate its own ad. The
 * simulation login "solo" is the Marketing administrator (sim-admin) with the tenant in that mode.
 */

const data = await loadMockData();
const withData = describe.skipIf(!data);

const OWN = 'sim-cr-0005'; // written by sim-admin
let n = 0;
const tokens: Record<string, string> = {};
const call = async (as: string, method: string, path: string, body?: unknown, extra: Record<string, string> = {}) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc', ...extra };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as unknown };
};
const approve = async (as: string) => {
  const accounts = S.ChannelAccountPage.parse((await call(as, 'GET', '/channel-accounts')).body);
  const account = accounts.items[0].id;
  const m = S.ApprovalManifestRead.parse((await call(as, 'GET', `/creatives/${OWN}/approval-manifest?channel_account_id=${account}`)).body);
  return call(as, 'POST', '/approvals', {
    creative_id: m.creative_id, creative_version: m.creative_version, channel_account_id: account, manifest_sha256: m.manifest_sha256,
    decision: 'REQUEST_CHANGES', reason: 'Simulation check of one-person mode.', adjudications: [], expected_sequence: m.latest_sequence,
  }, { 'Idempotency-Key': `key_solo_${++n}_000000000` });
};

withData('simulation: one-person mode', () => {
  it('tells the solo login it acts alone, and the plain administrator it does not', async () => {
    expect((await call('solo', "GET", "/context")).body).toMatchObject({ one_person_mode: true, acts_alone: true });
    expect((await call('admin', "GET", "/context")).body).toMatchObject({ one_person_mode: false, acts_alone: false });
  });

  it('still refuses the plain administrator a decision on their own post', async () => {
    const r = await approve('admin');
    expect(r.status).toBe(403);
    expect(S.ErrorBody.parse(r.body).code).toBe('SELF_APPROVAL_NOT_ALLOWED');
  });

  it('lets the solo login decide on their own post, and records it as self-approved', async () => {
    const r = await approve('solo');
    expect(r.status).toBe(201);
    expect(S.ApprovalRead.parse(r.body).permission_policy).toMatchObject({ one_person_mode: true, self_approved: true, separation_required: false });
  });

  it('lets the solo login activate an ad they created', async () => {
    const page = S.AdRunPage.parse((await call('solo', 'GET', '/ad-runs?limit=100')).body);
    const own = page.items.find((r) => r.state === 'PAUSED' && !r.activated_at && r.created_by === 'sim-admin')!;
    expect(own).toBeDefined();
    const r = await call('solo', 'POST', `/ad-runs/${own.ad_run_id}/activate`, undefined, { 'If-Match': `"${own.version}"` });
    expect(r.status).toBe(200);
    expect(S.AdRunRead.parse(r.body).state).toBe('ACTIVE');
  });
});
