// @vitest-environment jsdom
import { assert, describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/**
 * The fake Meta connect flow (NRC-13): it must behave like the contract, because the accounts
 * page is built and tried against it until Meta is set up on the real API.
 */

// The fake server answers from the local dummy data (src/mocks/data.ts), which is git-ignored.
// A clean checkout, such as the GitHub checks, has none, so these tests are skipped there.
const data = await loadMockData();
const withData = describe.skipIf(!data);

const tokens: Record<string, string> = {};
let n = 0;
const newKey = () => `key_${++n}_0000000000`;
const call = async (as: string, method: string, path: string, body?: unknown, key: string | null = newKey()) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (key && method !== 'GET') headers['Idempotency-Key'] = key;
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const answer: unknown = await res.json();
  return { status: res.status, body: answer };
};

// Each answer is read through the generated schema, so a fake that drifts from the contract fails here.
interface Answer { body: unknown }
const accountPage = (r: Answer) => S.ChannelAccountPage.parse(r.body);
const accounts = (r: Answer) => S.ChannelAccountList.parse(r.body).items;
const account = (r: Answer) => S.ChannelAccountRead.parse(r.body);
const fail = (r: Answer) => S.ErrorBody.parse(r.body);
/** Every account the tenant has, in one page. */
const listAll = async () => accountPage(await call('admin', 'GET', '/channel-accounts?limit=100')).items;

const RETURN = '/marketing/integrations';
const start = async () => S.MetaConnectStarted.parse((await call('admin', 'POST', '/integrations/meta/connect', { return_path: RETURN })).body);

withData('fake GET /channel-accounts', () => {
  it('lists Facebook first, then Instagram, in the contract shape', async () => {
    const r = await call('admin', 'GET', '/channel-accounts');
    expect(r.status).toBe(200);
    const channels: string[] = accountPage(r).items.map((a) => a.channel);
    expect(channels).toEqual([...channels].sort((a, b) => (a === b ? 0 : a === 'facebook' ? -1 : 1)));
  });

  it('pages with a cursor until there is no next page', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const r = await call('admin', 'GET', `/channel-accounts?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      expect(r.status).toBe(200);
      const page = accountPage(r);
      expect(page.items.length).toBeLessThanOrEqual(2);
      seen.push(...page.items.map((a) => a.id));
      cursor = page.next_cursor;
      pages += 1;
    } while (cursor && pages < 20);
    expect(pages).toBeGreaterThan(1);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('answers 404 for a cursor it does not know', async () => {
    expect((await call('admin', 'GET', '/channel-accounts?cursor=nope')).status).toBe(404);
  });
});

withData('fake Meta connect', () => {
  it('starts a login whose address leads back to our own page, visibly fake', async () => {
    const r = await call('admin', 'POST', '/integrations/meta/connect', { return_path: RETURN });
    expect(r.status).toBe(201);
    const started = S.MetaConnectStarted.parse(r.body);
    const url = new URL(started.authorization_url);
    expect(url.pathname).toBe(RETURN);
    expect(url.searchParams.get('meta_connection')).toBe(started.connection_id);
    expect(url.searchParams.get('meta_connect')).toBe('select_accounts');
    expect(started.connection_id).toMatch(/^sim-connection-/);
  });

  it('is for administrators who manage members, like the real API', async () => {
    expect((await call('publisher', 'POST', '/integrations/meta/connect', { return_path: RETURN })).status).toBe(403);
  });

  it('refuses a return path with a host, as the contract does', async () => {
    const r = await call('admin', 'POST', '/integrations/meta/connect', { return_path: 'https://evil.test/x' });
    expect(r.status).toBe(422);
  });

  it('lets only the person who started a login read what it offers', async () => {
    const s = await start();
    const mine = await call('admin', 'GET', `/integrations/meta/connections/${s.connection_id}`);
    expect(mine.status).toBe(200);
    const read = S.MetaConnectionRead.parse(mine.body);
    expect(read.status).toBe('AWAITING_SELECTION');
    expect(read.candidates.map((c) => c.name)).toContain('Sim Page A');
    expect((await call('creator', 'GET', `/integrations/meta/connections/${s.connection_id}`)).status).toBe(403);
    expect((await call('admin', 'GET', '/integrations/meta/connections/unknown')).status).toBe(404);
  });

  it('has a failed login to open by address', async () => {
    const failed = data?.META_SIM?.failed_connection_id;
    assert(failed, 'src/mocks/data.ts has no META_SIM');
    const r = await call('admin', 'GET', `/integrations/meta/connections/${failed}`);
    expect(r.status).toBe(200);
    const read = S.MetaConnectionRead.parse(r.body);
    expect(read.status).toBe('FAILED');
    expect(read.error_code).toBe('login_cancelled');
  });

  it('binds only what was picked, once, and the account shows in the list', async () => {
    const s = await start();
    const pick = { accounts: [{ channel: 'facebook', provider_account_id: '900000000000001' }] };
    const key = newKey();
    const bound = await call('admin', 'POST', `/integrations/meta/connections/${s.connection_id}/accounts`, pick, key);
    expect(bound.status).toBe(200);
    const boundItems = accounts(bound);
    expect(boundItems).toHaveLength(1);
    expect(boundItems[0].name).toBe('Sim Page A');

    const list = await listAll();
    expect(list.some((a) => a.id === boundItems[0].id)).toBe(true);
    // Not picked, so not bound.
    expect(list.some((a) => a.name === 'Sim Instagram A')).toBe(false);

    // The same key replays the same answer and adds nothing.
    const again = await call('admin', 'POST', `/integrations/meta/connections/${s.connection_id}/accounts`, pick, key);
    expect(again.status).toBe(200);
    expect(accounts(again)[0].id).toBe(boundItems[0].id);
    // Another key on a closed login is refused.
    const closed = await call('admin', 'POST', `/integrations/meta/connections/${s.connection_id}/accounts`, pick, newKey());
    expect(closed.status).toBe(409);
    expect(fail(closed).code).toBe('CONNECT_SESSION_CLOSED');
  });

  it('refuses an account the login did not offer', async () => {
    const s = await start();
    const r = await call('admin', 'POST', `/integrations/meta/connections/${s.connection_id}/accounts`, { accounts: [{ channel: 'facebook', provider_account_id: '999' }] });
    expect(r.status).toBe(409);
    const err = fail(r);
    expect(err.code).toBe('ACCOUNT_NOT_OFFERED');
    expect(err.request_id).toBeTruthy();
  });

  it('binds an account with a missing permission as PERMISSION_MISSING, not publishable', async () => {
    const s = await start();
    const r = await call('admin', 'POST', `/integrations/meta/connections/${s.connection_id}/accounts`, { accounts: [{ channel: 'facebook', provider_account_id: '900000000000003' }] });
    expect(r.status).toBe(200);
    const [bound] = accounts(r);
    expect(bound.state).toBe('PERMISSION_MISSING');
    expect(bound.can_publish).toBe(false);
    expect(bound.missing_permissions).toEqual(['page_task:CREATE_CONTENT']);
  });
});

withData('fake actions on one account', () => {
  const inState = async (state: string) => (await listAll()).find((a) => a.state === state)!;
  const first = () => inState('EXPIRED');

  it('check stamps the time Meta was asked', async () => {
    const a = await first();
    const r = await call('admin', 'POST', `/channel-accounts/${a.id}/check`);
    expect(r.status).toBe(200);
    expect(account(r).last_checked_at).not.toBeNull();
  });

  it('reconnect starts a login that returns with reconnected, and the account is refreshed', async () => {
    const a = await first();
    const r = await call('admin', 'POST', `/channel-accounts/${a.id}/reconnect`, { return_path: RETURN });
    expect(r.status).toBe(201);
    expect(new URL(S.MetaConnectStarted.parse(r.body).authorization_url).searchParams.get('meta_connect')).toBe('reconnected');
    const after = (await listAll()).find((x) => x.id === a.id);
    expect(after?.state).toBe('CONNECTED');
  });

  it('disconnect keeps the account listed as DISCONNECTED', async () => {
    const a = (await listAll()).find((x) => x.state === 'CONNECTED')!;
    const r = await call('admin', 'POST', `/channel-accounts/${a.id}/disconnect`);
    expect(r.status).toBe(200);
    const gone = account(r);
    expect(gone.state).toBe('DISCONNECTED');
    expect(gone.can_publish).toBe(false);
    expect(gone.disconnected_at).not.toBeNull();
    const after = (await listAll()).find((x) => x.id === a.id);
    expect(after?.state).toBe('DISCONNECTED');
  });

  it('answers 404 for an account that is not there, and 403 for a role without member management', async () => {
    expect((await call('admin', 'POST', '/channel-accounts/nope/check')).status).toBe(404);
    const a = (await listAll())[0];
    expect((await call('publisher', 'POST', `/channel-accounts/${a.id}/check`)).status).toBe(403);
  });

  it('capabilities match the contract', async () => {
    const a = await inState('PERMISSION_MISSING');
    const r = await call('admin', 'GET', `/channel-accounts/${a.id}/capabilities`);
    expect(r.status).toBe(200);
    const caps = S.AccountCapabilityRead.parse(r.body);
    expect(caps.availability).toBe('scope_missing');
    expect(caps.can_publish).toBe(false);
  });
});
