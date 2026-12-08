import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { isApiError } from './errors';
import * as S from './schemas.gen';
import { clientCreativesApi, newClientKey } from './clientCreatives';
import ex from './__fixtures__/clientCreatives.nrc40.json';

/**
 * Checking a client's own post without generating anything (NRC-40, frontend NRC-41), against
 * the backend's own sample responses (contracts/examples/nrc40.json, unchanged).
 */

const BASE = 'https://api.test/v1/marketing';
const ID = '7c1e4b2a-9d36-4f58-a0e2-3b6c8d1f5a47';
const REPORT = '2f9b6d1c-8a47-4e35-b0c2-7d4e1a9f3b68';
const PROPOSAL = '3d8a5c2e-7b41-4f96-b2e0-6c9a1d4e8f75';

interface Call { url: string; method: string; headers: Record<string, string>; body: unknown }
const calls: Call[] = [];
const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => {
  const fetchStub = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, method: init?.method ?? 'GET', headers: init?.headers as Record<string, string>,
      body: init?.body ? JSON.parse(init.body as string) : undefined,
    });
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } }));
  });
  configureHttp({ fetch: fetchStub, tokens: null, tenantId: null, baseUrl: BASE });
};
beforeEach(() => { calls.length = 0; });

const created = ex.client_creative_created.body;
const report = ex.report_blocked_image_not_available.body;

describe('the backend samples', () => {
  it('every sample reads with the generated schema', () => {
    expect(S.ClientCreativeRead.safeParse(created).success).toBe(true);
    for (const k of ['report_blocked_image_not_available', 'report_running_waits_for_image', 'report_caption_fail_invalidated'] as const) {
      expect(S.ValidationReportRead.safeParse(ex[k].body).success, k).toBe(true);
    }
    expect(S.CorrectionProposalPage.safeParse(ex.corrections_unavailable.body).success).toBe(true);
    expect(S.CorrectionProposalPage.safeParse(ex.correction_proposed.body).success).toBe(true);
    expect(S.CorrectionAccepted.safeParse(ex.correction_accepted.body).success).toBe(true);
    expect(S.ClientCreativeVersionRead.safeParse(ex.original_version_kept.body).success).toBe(true);
    expect(S.RegenerationEstimate.safeParse(ex.regeneration_estimate.body).success).toBe(true);
  });
});

describe('clientCreativesApi', () => {
  it('creates a post with an Idempotency-Key and keeps its version as the ETag', async () => {
    reply(201, created, { ETag: '"1"' });
    const key = newClientKey('client_post');
    const body: S.ClientCreativeCreate = {
      study_id: created.study_id, language: 'en', channel: 'facebook', post_format: 'feed_image',
      caption: created.current.caption, media_asset_ids: ['e8d4f2a6-3b19-4c57-8f20-6a1d9c5e7b84'],
    };
    const r = await clientCreativesApi.create(body, key);
    expect([calls[0].method, calls[0].url]).toEqual(['POST', `${BASE}/client-creatives`]);
    expect(calls[0].headers['Idempotency-Key']).toBe(key);
    expect(calls[0].body).toEqual(body);
    expect(r.creative.content_status).toBe('NOT_VALIDATED');
    expect(r.etag).toBe('"1"');
  });

  it('makes keys in the form the API accepts, a new one each time', () => {
    expect(newClientKey('report')).toMatch(/^[A-Za-z0-9_-]{8,128}$/);
    expect(newClientKey('report')).not.toBe(newClientKey('report'));
  });

  it('reads the post, and falls back to its version when no ETag came back', async () => {
    reply(200, created);
    const r = await clientCreativesApi.get(ID);
    expect(calls[0].url).toBe(`${BASE}/client-creatives/${ID}`);
    expect(r.etag).toBe('"1"');
  });

  it('reads one saved version by its number', async () => {
    reply(200, ex.original_version_kept.body);
    const v = await clientCreativesApi.version(ID, 1);
    expect(calls[0].url).toBe(`${BASE}/client-creatives/${ID}/versions/1`);
    expect(v.change).toBe('INITIAL');
  });

  it('saves a manual replacement with If-Match and an Idempotency-Key', async () => {
    reply(201, created, { ETag: '"2"' });
    await clientCreativesApi.replace(ID, '"1"', { caption: 'New words', note: 'Caption: edited by hand' }, 'replace_12345678');
    expect([calls[0].method, calls[0].url]).toEqual(['POST', `${BASE}/client-creatives/${ID}/versions`]);
    expect(calls[0].headers['If-Match']).toBe('"1"');
    expect(calls[0].headers['Idempotency-Key']).toBe('replace_12345678');
    expect(calls[0].body).toEqual({ caption: 'New words', note: 'Caption: edited by hand' });
  });

  it('starts a report of one version, then reads and refreshes it', async () => {
    reply(201, report);
    const r = await clientCreativesApi.startReport(ID, 1, 'report_12345678');
    expect([calls[0].method, calls[0].url, calls[0].body]).toEqual(['POST', `${BASE}/client-creatives/${ID}/validation-reports`, { version: 1 }]);
    expect(calls[0].headers['Idempotency-Key']).toBe('report_12345678');
    expect(r.blockers.map((b) => b.code)).toContain('COMPONENT_NOT_AVAILABLE');

    reply(200, report);
    await clientCreativesApi.report(ID, REPORT);
    expect(calls[1].url).toBe(`${BASE}/client-creatives/${ID}/validation-reports/${REPORT}`);

    reply(200, report);
    await clientCreativesApi.refreshReport(ID, REPORT);
    expect([calls[2].method, calls[2].url]).toEqual(['POST', `${BASE}/client-creatives/${ID}/validation-reports/${REPORT}/refresh`]);
  });

  it('lists correction proposals of a version and says when they are not available', async () => {
    reply(200, ex.corrections_unavailable.body);
    const p = await clientCreativesApi.proposals(ID, { version: 2 });
    expect(calls[0].url).toBe(`${BASE}/client-creatives/${ID}/correction-proposals?version=2`);
    expect(p.available).toBe(false);
    expect(p.unavailable_reason).toMatch(/not available yet/);
  });

  it('asks for proposals with an Idempotency-Key', async () => {
    reply(201, ex.correction_proposed.body);
    const p = await clientCreativesApi.requestProposals(ID, 'proposals_12345678');
    expect([calls[0].method, calls[0].url]).toEqual(['POST', `${BASE}/client-creatives/${ID}/correction-proposals`]);
    expect(calls[0].headers['Idempotency-Key']).toBe('proposals_12345678');
    expect(p.items[0].diff.length).toBeGreaterThan(0);
  });

  it('accepts a proposal with If-Match on its base version', async () => {
    reply(200, ex.correction_accepted.body);
    const r = await clientCreativesApi.accept(ID, PROPOSAL, 1, null, 'accept_12345678');
    expect([calls[0].method, calls[0].url]).toEqual(['POST', `${BASE}/client-creatives/${ID}/correction-proposals/${PROPOSAL}/accept`]);
    expect(calls[0].headers['If-Match']).toBe('"1"');
    expect(calls[0].body).toEqual({ note: null });
    expect(r.creative.version).toBe(2);
  });

  it('rejects a proposal with a note', async () => {
    reply(200, { ...ex.correction_proposed.body.items[0], status: 'REJECTED' });
    await clientCreativesApi.reject(ID, PROPOSAL, 'Keep our wording', 'reject_12345678');
    expect([calls[0].url, calls[0].body]).toEqual([`${BASE}/client-creatives/${ID}/correction-proposals/${PROPOSAL}/reject`, { note: 'Keep our wording' }]);
  });

  it('shows a picture repair that cannot be made automatically as its error code and options', async () => {
    reply(409, ex.automated_edit_unsupported.body);
    const e = await clientCreativesApi.accept(ID, PROPOSAL, 1, null, 'accept_12345678').catch((x: unknown) => x);
    expect(isApiError(e) && e.code).toBe('AUTOMATED_EDIT_UNSUPPORTED');
  });

  it('reads the regeneration estimate, and a request answers 501 while it is not available', async () => {
    reply(200, ex.regeneration_estimate.body);
    const est = await clientCreativesApi.estimate(ID);
    expect(calls[0].url).toBe(`${BASE}/client-creatives/${ID}/regeneration-estimate`);
    expect(est.available).toBe(false);

    reply(501, ex.regeneration_not_available.body);
    const e = await clientCreativesApi.regenerate(ID, '"1"', {
      confirm: true, accepted_estimate_max_usd: '0.09', prompt: 'Remove the text', media_position: 0,
    }, 'regen_12345678').catch((x: unknown) => x);
    expect(calls[1].headers['If-Match']).toBe('"1"');
    expect(isApiError(e) && e.code).toBe('REGENERATION_NOT_AVAILABLE');
  });

  it('refuses an id that would change the address, before any call', async () => {
    reply(200, created);
    await expect(clientCreativesApi.get('../x')).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(0);
  });
});
