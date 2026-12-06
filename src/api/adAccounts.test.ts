import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { isApiError } from './errors';
import * as S from './schemas.gen';
import { adAccountsApi } from './adAccounts';
import fx from './__fixtures__/metaAdAccounts.nrc51.json';
import access from './__fixtures__/socialAccess.nrc31.json';

/**
 * The ad account of a social set (NRC-51, API PR #55), checked against the backend's own sample
 * responses (contracts/examples/meta_ad_accounts.json, with the sandbox ad account id made synthetic).
 */

const SET = '0e4c2a18-7d6b-4f3e-9a8c-5b1d2e3f4a6b';
const CID = '5a1d7c3e-2b4f-4e8a-9c6d-0f1e2d3c4b5a';
const BASE = 'https://api.test/v1/marketing';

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
  configureHttp({ fetch: fetchStub, tokens: null, tenantId: null, baseUrl: BASE });
};

beforeEach(() => { calls.length = 0; });

describe('adAccountsApi.socialSets', () => {
  it('reads the first page of social sets in the real contract shape', async () => {
    reply(200, access.social_sets_for_a_publisher.body);
    const page = await adAccountsApi.socialSets();
    expect(calls[0].url).toBe(`${BASE}/social-sets?limit=100`);
    expect(page.items.map((s) => s.name)).toEqual(['Brand North', 'Brand South']);
    expect(S.SocialSetPage.safeParse(page).success).toBe(true);
  });
});

describe('adAccountsApi.connectStart', () => {
  it('starts the ads login with the return path and a key, and gives the Meta address', async () => {
    reply(201, fx.meta_ads_connect_started.body);
    const started = await adAccountsApi.connectStart(`/marketing/ads/sets/${SET}`, 'meta_key_12345678');
    expect(calls[0].url).toBe(`${BASE}/integrations/meta/ads/connect`);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].body).toEqual({ return_path: `/marketing/ads/sets/${SET}` });
    expect(calls[0].headers['Idempotency-Key']).toBe('meta_key_12345678');
    expect(started.connection_id).toBe(CID);
    expect(started.authorization_url).toMatch(/^https:\/\/www\.facebook\.com\//);
  });
});

describe('adAccountsApi.connection', () => {
  it('reads the ad accounts a finished login offers', async () => {
    reply(200, fx.meta_ads_connection_awaiting_selection.body);
    const c = await adAccountsApi.connection(CID);
    expect(calls[0].url).toBe(`${BASE}/integrations/meta/ads/connections/${CID}`);
    expect(c.status).toBe('AWAITING_SELECTION');
    expect(c.ad_accounts[0].ad_account_id).toBe('100000000000051');
  });

  it('reads a failed login with its error code', async () => {
    reply(200, fx.meta_ads_connection_no_ad_accounts.body);
    const c = await adAccountsApi.connection('6b2e8d4f-3c5a-4f9b-8d7e-1a2b3c4d5e6f');
    expect(c.status).toBe('FAILED');
    expect(c.error_code).toBe('no_ad_accounts');
    expect(c.missing_permissions).toEqual(['ads_management']);
  });

  it('never sends an id that could change the path', async () => {
    reply(200, fx.meta_ads_connection_awaiting_selection.body);
    await expect(adAccountsApi.connection('../channel-accounts')).rejects.toSatisfy((e) => isApiError(e) && e.status === 404);
    expect(calls).toHaveLength(0);
  });
});

describe('adAccountsApi.get', () => {
  it('reads the stored ad account of a social set', async () => {
    reply(200, fx.ad_account_permission_missing.body);
    const a = await adAccountsApi.get(SET);
    expect(calls[0].url).toBe(`${BASE}/social-sets/${SET}/ad-account`);
    expect(a.state).toBe('PERMISSION_MISSING');
    expect(a.capabilities.manage_ads).toBe(false);
  });

  it('answers 404 NOT_FOUND when the set has no ad account', async () => {
    reply(404, fx.ad_account_none.body);
    await expect(adAccountsApi.get(SET)).rejects.toSatisfy((e) => isApiError(e) && e.status === 404 && e.code === 'NOT_FOUND');
  });
});

describe('adAccountsApi.bind', () => {
  it('binds the picked ad account of the login with PUT and a key', async () => {
    reply(200, fx.ad_account_bound_test_only.body);
    const a = await adAccountsApi.bind(SET, { connection_id: CID, ad_account_id: '100000000000051' }, 'meta_key_bind_0001');
    expect(calls[0].url).toBe(`${BASE}/social-sets/${SET}/ad-account`);
    expect(calls[0].method).toBe('PUT');
    expect(calls[0].body).toEqual({ connection_id: CID, ad_account_id: '100000000000051' });
    expect(calls[0].headers['Idempotency-Key']).toBe('meta_key_bind_0001');
    expect(a.state).toBe('TEST_ONLY');
  });
});

describe('adAccountsApi.check and disconnect', () => {
  it('runs the health check and reads the rejected ads', async () => {
    reply(200, fx.ad_account_health_with_rejection.body);
    const h = await adAccountsApi.check(SET, 'meta_key_check_001');
    expect(calls[0].url).toBe(`${BASE}/social-sets/${SET}/ad-account/check`);
    expect(calls[0].method).toBe('POST');
    expect(h.checked).toBe(true);
    expect(h.recent_rejections.length).toBeGreaterThan(0);
    expect(S.AdAccountHealthRead.safeParse(h).success).toBe(true);
  });

  it('disconnects, and the record stays as DISCONNECTED', async () => {
    reply(200, { ...fx.ad_account_bound_test_only.body, state: 'DISCONNECTED', disconnected_at: '2026-12-04T10:00:00Z' });
    const a = await adAccountsApi.disconnect(SET, 'meta_key_disc_0001');
    expect(calls[0].url).toBe(`${BASE}/social-sets/${SET}/ad-account/disconnect`);
    expect(calls[0].method).toBe('POST');
    expect(a.state).toBe('DISCONNECTED');
  });
});
