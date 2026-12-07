// @vitest-environment jsdom
import { assert, describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/**
 * The fake ads login and ad account of a social set (NRC-51, API PR #55): it must behave like the
 * PR's contract, because the Ads page is built and tried against it until #55 is deployed.
 */

// The fake server answers from the local dummy data (src/mocks/data.ts), which is git-ignored.
// A clean checkout, such as the GitHub checks, has none, so these tests are skipped there.
const data = await loadMockData();
const withData = describe.skipIf(!data?.META_ADS_SIM);

const tokens: Record<string, string> = {};
let n = 0;
const newKey = () => `adskey_${++n}_000000000`;
const call = async (as: string, method: string, path: string, body?: unknown, key: string | null = newKey()) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (key && method !== 'GET') headers['Idempotency-Key'] = key;
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as unknown };
};
const fail = (r: { body: unknown }) => S.ErrorBody.parse(r.body);

/** The first social set, read through the real contract's page. */
const firstSet = async () => {
  const r = await call('admin', 'GET', '/social-sets?limit=100');
  expect(r.status).toBe(200);
  const page = S.SocialSetPage.parse(r.body);
  assert(page.items[0], 'no social set in the dummy data');
  return page.items[0].id;
};
const startLogin = async (setId: string) => {
  const r = await call('admin', 'POST', '/integrations/meta/ads/connect', { return_path: `/marketing/ads/sets/${setId}` });
  expect(r.status).toBe(201);
  return S.MetaConnectStarted.parse(r.body);
};

withData('fake social sets for the ad account', () => {
  it('answers the real page shape when a page size is asked, and the old list otherwise', async () => {
    const page = S.SocialSetPage.parse((await call('admin', 'GET', '/social-sets?limit=100')).body);
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.next_cursor).toBeNull();
    expect(Array.isArray((await call('admin', 'GET', '/social-sets')).body)).toBe(true);
  });
});

withData('fake ads login and binding', () => {
  it('a set with no ad account answers 404 NOT_FOUND', async () => {
    const set = await firstSet();
    const r = await call('admin', 'GET', `/social-sets/${set}/ad-account`);
    expect(r.status).toBe(404);
    expect(fail(r).code).toBe('NOT_FOUND');
  });

  it('starts a login that returns to the set page, lists the offered ad accounts, and binds the picked one as Test only', async () => {
    const set = await firstSet();
    const started = await startLogin(set);
    const back = new URL(started.authorization_url);
    expect(back.pathname).toBe(`/marketing/ads/sets/${set}`);
    expect(back.searchParams.get('meta_connect')).toBe('select_accounts');
    expect(back.searchParams.get('meta_connection')).toBe(started.connection_id);

    const login = S.MetaAdsConnectionRead.parse((await call('admin', 'GET', `/integrations/meta/ads/connections/${started.connection_id}`)).body);
    expect(login.status).toBe('AWAITING_SELECTION');
    const picked = login.ad_accounts[0];

    const bound = await call('admin', 'PUT', `/social-sets/${set}/ad-account`, { connection_id: login.connection_id, ad_account_id: picked.ad_account_id });
    expect(bound.status).toBe(200);
    const a = S.SocialSetAdAccountRead.parse(bound.body);
    expect(a.ad_account_id).toBe(picked.ad_account_id);
    expect(a.state).toBe('TEST_ONLY');
    expect(a.capabilities.manage_ads).toBe(true);
    expect(S.SocialSetAdAccountRead.parse((await call('admin', 'GET', `/social-sets/${set}/ad-account`)).body).id).toBe(a.id);

    // The login binds once.
    const again = await call('admin', 'PUT', `/social-sets/${set}/ad-account`, { connection_id: login.connection_id, ad_account_id: picked.ad_account_id });
    expect(again.status).toBe(409);
    expect(fail(again).code).toBe('CONNECT_SESSION_CLOSED');
  });

  it('refuses an ad account the login did not offer', async () => {
    const set = await firstSet();
    const started = await startLogin(set);
    const r = await call('admin', 'PUT', `/social-sets/${set}/ad-account`, { connection_id: started.connection_id, ad_account_id: '1' });
    expect(r.status).toBe(409);
    expect(fail(r).code).toBe('ACCOUNT_NOT_OFFERED');
  });

  it('the health check lists rejected ads; disconnect keeps the record as DISCONNECTED and the check then asks nothing', async () => {
    const set = await firstSet();
    const started = await startLogin(set);
    const login = S.MetaAdsConnectionRead.parse((await call('admin', 'GET', `/integrations/meta/ads/connections/${started.connection_id}`)).body);
    await call('admin', 'PUT', `/social-sets/${set}/ad-account`, { connection_id: login.connection_id, ad_account_id: login.ad_accounts[0].ad_account_id });

    const health = S.AdAccountHealthRead.parse((await call('admin', 'POST', `/social-sets/${set}/ad-account/check`)).body);
    expect(health.checked).toBe(true);
    expect(health.recent_rejections.length).toBeGreaterThan(0);
    expect(health.ad_account.last_checked_at).not.toBeNull();

    const gone = S.SocialSetAdAccountRead.parse((await call('admin', 'POST', `/social-sets/${set}/ad-account/disconnect`)).body);
    expect(gone.state).toBe('DISCONNECTED');
    expect(gone.disconnected_at).not.toBeNull();
    expect(gone.capabilities.manage_ads).toBe(false);
    const after = S.AdAccountHealthRead.parse((await call('admin', 'POST', `/social-sets/${set}/ad-account/check`)).body);
    expect(after.checked).toBe(false);
  });

  it('the seeded failed login says no_ad_accounts', async () => {
    const r = await call('admin', 'GET', `/integrations/meta/ads/connections/${data!.META_ADS_SIM!.failed_connection_id}`);
    const c = S.MetaAdsConnectionRead.parse(r.body);
    expect(c.status).toBe('FAILED');
    expect(c.error_code).toBe('no_ad_accounts');
  });

  it('an organic Pages login cannot bind an ad account', async () => {
    const set = await firstSet();
    const organic = S.MetaConnectStarted.parse((await call('admin', 'POST', '/integrations/meta/connect', { return_path: '/marketing/integrations' })).body);
    const r = await call('admin', 'PUT', `/social-sets/${set}/ad-account`, { connection_id: organic.connection_id, ad_account_id: '900000000000101' });
    expect(r.status).toBe(404);
  });
});

withData('fake ad account permissions', () => {
  it('only an administrator may start the ads login or read the ad account', async () => {
    const set = await firstSet();
    expect((await call('publisher', 'POST', '/integrations/meta/ads/connect', { return_path: '/marketing/ads' })).status).toBe(403);
    expect((await call('publisher', 'GET', `/social-sets/${set}/ad-account`)).status).toBe(403);
  });
});
