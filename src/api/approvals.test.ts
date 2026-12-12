import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { isApiError } from './errors';
import * as S from './schemas.gen';
import { approvalsApi, newApprovalKey } from './approvals';
import approvals from './__fixtures__/approvals.nrc12.json';
import accounts from './__fixtures__/channelAccounts.nrc13.json';
import batches from './__fixtures__/publicationBatches.pr93.json';

/**
 * The review calls of NRC-12 (in API main), checked against the backend's own
 * sample responses (contracts/examples/approvals.json and channel_accounts.json,
 * copied here unchanged).
 */

const CREATIVE = '4d2f8b6a-1c3e-4a75-9b08-5e7f1a3c9d02';
const ACCOUNT = '6f1d2c3b-4a5e-4f60-8b71-92a3b4c5d6e7';

interface Call { url: string; method: string; headers: Record<string, string>; body: unknown }
const calls: Call[] = [];
const reply = (status: number, body: unknown) => {
  const fetchStub = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, method: init?.method ?? 'GET', headers: init?.headers as Record<string, string>,
      body: init?.body ? JSON.parse(init.body as string) : undefined,
    });
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  });
  configureHttp({ fetch: fetchStub, tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing' });
};

beforeEach(() => { calls.length = 0; });

describe('approvalsApi.manifest', () => {
  it('asks for the manifest of one version and account, and reads the backend sample', async () => {
    reply(200, approvals.manifest_ready.body);
    const m = await approvalsApi.manifest(CREATIVE, { version: 1, channelAccountId: ACCOUNT });
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/creatives/${CREATIVE}/approval-manifest?version=1&channel_account_id=${ACCOUNT}`);
    expect(calls[0].method).toBe('GET');
    expect(m.approvable).toBe(true);
    expect(m.latest_sequence).toBe(0);
  });

  it('leaves version and account out of the address when not given', async () => {
    reply(200, approvals.manifest_no_account.body);
    const m = await approvalsApi.manifest(CREATIVE);
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/creatives/${CREATIVE}/approval-manifest`);
    expect(m.blockers[0].code).toBe('PLACEMENT_MISSING');
  });

  it('opens the several-account manifests of API #93, named approval-manifest-v2', async () => {
    for (const k of ['manifest_two_accounts', 'manifest_blocked_channel_rules', 'manifest_blocked_facebook_draft_to_instagram'] as const) {
      expect(batches[k].body.manifest.manifest_schema).toBe('approval-manifest-v2');
      reply(200, batches[k].body);
      const m = await approvalsApi.manifest(CREATIVE, { channelAccountId: ACCOUNT });
      expect(m.manifest_sha256, k).toBe(batches[k].body.manifest_sha256);
      expect(m.gap_acknowledgements_required, k).toEqual([]);
    }
  });

  it('reads every manifest sample', () => {
    for (const k of ['manifest_ready', 'manifest_no_account', 'manifest_needs_adjudication', 'manifest_blocked'] as const) {
      expect(S.ApprovalManifestRead.safeParse(approvals[k].body).success, k).toBe(true);
    }
  });
});

describe('approvalsApi.decide', () => {
  const body: S.ApprovalCreate = {
    creative_id: CREATIVE, creative_version: 1, channel_account_id: ACCOUNT, manifest_sha256: 'a'.repeat(64),
    decision: 'APPROVE', reason: null, adjudications: [], expected_sequence: 0,
  };

  it('posts the decision with the Idempotency-Key and reads the recorded approval', async () => {
    reply(201, approvals.approved.body);
    const key = newApprovalKey();
    const a = await approvalsApi.decide(body, key);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.test/v1/marketing/approvals');
    expect(calls[0].headers['Idempotency-Key']).toBe(key);
    expect(calls[0].body).toEqual(body);
    expect(a.decision).toBe('APPROVE');
  });

  it('makes a new key for each decision', () => {
    expect(newApprovalKey()).not.toBe(newApprovalKey());
    expect(newApprovalKey()).toMatch(/^[A-Za-z0-9_-]{8,128}$/);
  });

  it.each([
    ['not_allowed', 409, 'APPROVAL_NOT_ALLOWED'],
    ['manifest_mismatch', 409, 'APPROVAL_MANIFEST_MISMATCH'],
    ['decision_conflict', 409, 'DECISION_CONFLICT'],
    ['self_approval', 403, 'SELF_APPROVAL_NOT_ALLOWED'],
  ] as const)('surfaces %s with its code, details and request id', async (name, status, code) => {
    reply(status, approvals[name].body);
    const err = await approvalsApi.decide(body, 'key_12345678').catch((e: unknown) => e);
    expect(isApiError(err)).toBe(true);
    if (!isApiError(err)) return;
    expect(err.status).toBe(status);
    expect(err.code).toBe(code);
    expect(err.requestId).toBe(approvals[name].body.request_id);
  });

  it('keeps the current sequence of a decision conflict', async () => {
    reply(409, approvals.decision_conflict.body);
    const err = await approvalsApi.decide(body, 'key_12345678').catch((e: unknown) => e);
    expect((err as { details: { current_sequence: number } }).details.current_sequence).toBe(1);
  });
});

describe('approvalsApi.history', () => {
  it('reads the history with its effective state, paged by an integer cursor', async () => {
    reply(200, approvals.history_after_edit.body);
    const h = await approvalsApi.history(CREATIVE, { cursor: 3, limit: 10 });
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/creatives/${CREATIVE}/approvals?cursor=3&limit=10`);
    expect(h.effective.state).toBeDefined();
    expect(h.items.length).toBeGreaterThan(0);
  });
});

describe('approvalsApi.channelAccounts', () => {
  it('reads the accounts a post can go to', async () => {
    reply(200, accounts.channel_accounts.body);
    const page = await approvalsApi.channelAccounts();
    expect(calls[0].url).toBe('https://api.test/v1/marketing/channel-accounts');
    expect(page.items.length).toBeGreaterThan(0);
  });

  it('refuses an id that could change the path', async () => {
    reply(200, approvals.manifest_ready.body);
    await expect(approvalsApi.manifest('../x')).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(0);
  });
});

/**
 * Gap acknowledgements (Dinesh's fix/NRC-12-reviewable-ocr-gap, PR 70): samples copied from its
 * contracts/examples/approvals.json. The web ships in the same deploy, but must still read the
 * API answering without these fields, before PR 70 is live.
 */
describe('gap acknowledgements', () => {
  const without = <T extends object>(body: T, field: string): T => {
    const copy = structuredClone(body) as Record<string, unknown>;
    delete copy[field];
    return copy as T;
  };

  it('reads the gaps a reviewer must acknowledge from the manifest', async () => {
    reply(200, approvals.manifest_needs_gap_acknowledgement.body);
    const m = await approvalsApi.manifest(CREATIVE, { channelAccountId: ACCOUNT });
    expect(m.gap_acknowledgements_required).toHaveLength(1);
    expect(m.gap_acknowledgements_required[0].code).toBe('LOW_OCR_CONFIDENCE');
  });

  it('sends one acknowledgement per gap with an approval, and reads who acknowledged it', async () => {
    reply(201, approvals.approved_with_gap_acknowledgement.body);
    const sent = approvals.approve_with_gap_acknowledgement_request.body as S.ApprovalCreate;
    const a = await approvalsApi.decide(sent, 'key_12345678');
    expect((calls[0].body as S.ApprovalCreate).gap_acknowledgements).toEqual(sent.gap_acknowledgements);
    expect(a.gap_acknowledgements[0].note).toBe(sent.gap_acknowledgements![0].note);
  });

  it('keeps the missing and invalid acknowledgements of a refused approval', async () => {
    reply(409, approvals.not_allowed_gap_not_acknowledged.body);
    const err = await approvalsApi.decide(body(), 'key_12345678').catch((e: unknown) => e);
    expect(isApiError(err) && err.code).toBe('APPROVAL_NOT_ALLOWED');
    expect((err as { details: { missing_gap_acknowledgements: unknown[] } }).details.missing_gap_acknowledgements.length).toBeGreaterThan(0);
  });

  it('reads a manifest and an approval from an API without PR 70 as having no gaps', async () => {
    reply(200, without(approvals.manifest_ready.body, 'gap_acknowledgements_required'));
    expect((await approvalsApi.manifest(CREATIVE)).gap_acknowledgements_required).toEqual([]);
    reply(201, without(approvals.approved.body, 'gap_acknowledgements'));
    expect((await approvalsApi.decide(body(), 'key_12345678')).gap_acknowledgements).toEqual([]);
    const h = approvals.history_after_edit.body;
    reply(200, { ...h, items: h.items.map((i) => without(i, 'gap_acknowledgements')) });
    expect((await approvalsApi.history(CREATIVE)).items.every((i) => i.gap_acknowledgements.length === 0)).toBe(true);
  });

  it('reads an approval from an API without PR 81 as not for ad, with no IRB details', async () => {
    reply(201, without(without(approvals.approved.body, 'post_for_ad'), 'irb'));
    expect(await approvalsApi.decide(body(), 'key_12345678')).toMatchObject({ post_for_ad: false, irb: null });
  });

  it('reads post_for_ad and the IRB details of an approval (PR 81)', async () => {
    const irb = { reference: 'IRB-0042', board_name: 'Synthetic Review Board', approval_date: '2026-12-01', note: null };
    reply(201, { ...approvals.approved.body, post_for_ad: true, irb });
    expect(await approvalsApi.decide(body(), 'key_12345678')).toMatchObject({ post_for_ad: true, irb });
  });
});

function body(): S.ApprovalCreate {
  return {
    creative_id: CREATIVE, creative_version: 1, channel_account_id: ACCOUNT, manifest_sha256: 'a'.repeat(64),
    decision: 'APPROVE', reason: null, adjudications: [], expected_sequence: 0,
  };
}
