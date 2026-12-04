// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import * as data from './data';

/**
 * The fake Meta connect flow (NRC-13): it must behave like the contract, because the accounts
 * page is built and tried against it until Meta is set up on the real API.
 */

const tokens: Record<string, string> = {};
let n = 0;
const newKey = () => `key_${++n}_0000000000`;
const call = async (as: string, method: string, path: string, body?: unknown, key: string | null = newKey()) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (key && method !== 'GET') headers['Idempotency-Key'] = key;
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() as Record<string, any> };
};

const RETURN = '/marketing/integrations';
const start = async () => (await call('admin', 'POST', '/integrations/meta/connect', { return_path: RETURN })).body as S.MetaConnectStarted;

describe('fake GET /channel-accounts', () => {
  it('lists Facebook first, then Instagram, in the contract shape', async () => {
    const r = await call('admin', 'GET', '/channel-accounts');
    expect(r.status).toBe(200);
    expect(S.ChannelAccountPage.safeParse(r.body).success).toBe(true);
    const channels: string[] = r.body.items.map((a: { channel: string }) => a.channel);
    expect(channels).toEqual([...channels].sort((a, b) => (a === b ? 0 : a === 'facebook' ? -1 : 1)));
  });

  it('pages with a cursor until there is no next page', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const r = await call('admin', 'GET', `/channel-accounts?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      expect(r.status).toBe(200);
      expect(r.body.items.length).toBeLessThanOrEqual(2);
      seen.push(...r.body.items.map((a: { id: string }) => a.id));
      cursor = r.body.next_cursor;
      pages += 1;
    } while (cursor && pages < 20);
    expect(pages).toBeGreaterThan(1);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('answers 404 for a cursor it does not know', async () => {
    expect((await call('admin', 'GET', '/channel-accounts?cursor=nope')).status).toBe(404);
  });
});

describe('fake Meta connect', () => {
  it('starts a login whose address leads back to our own page, visibly fake', async () => {
    const r = await call('admin', 'POST', '/integrations/meta/connect', { return_path: RETURN });
    expect(r.status).toBe(201);
    expect(S.MetaConnectStarted.safeParse(r.body).success).toBe(true);
    const url = new URL(r.body.authorization_url);
    expect(url.pathname).toBe(RETURN);
    expect(url.searchParams.get('meta_connection')).toBe(r.body.connection_id);
    expect(url.searchParams.get('meta_connect')).toBe('select_accounts');
    expect(r.body.connection_id).toMatch(/^sim-connection-/);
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
    expect(S.MetaConnectionRead.safeParse(mine.body).success).toBe(true);
    expect(mine.body.status).toBe('AWAITING_SELECTION');
    expect(mine.body.candidates.map((c: { name: string }) => c.name)).toContain('Sim Page A');
    expect((await call('creator', 'GET', `/integrations/meta/connections/${s.connection_id}`)).status).toBe(403);
    expect((await call('admin', 'GET', '/integrations/meta/connections/unknown')).status).toBe(404);
  });

  it('has a failed login to open by address', async () => {
    const r = await call('admin', 'GET', `/integrations/meta/connections/${data.META_SIM.failed_connection_id}`);
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('FAILED');
    expect(r.body.error_code).toBe('login_cancelled');
  });

  it('binds only what was picked, once, and the account shows in the list', async () => {
    const s = await start();
    const pick = { accounts: [{ channel: 'facebook', provider_account_id: '900000000000001' }] };
    const key = newKey();
    const bound = await call('admin', 'POST', `/integrations/meta/connections/${s.connection_id}/accounts`, pick, key);
    expect(bound.status).toBe(200);
    expect(S.ChannelAccountList.safeParse(bound.body).success).toBe(true);
    expect(bound.body.items).toHaveLength(1);
    expect(bound.body.items[0].name).toBe('Sim Page A');

    const list = await call('admin', 'GET', '/channel-accounts?limit=100');
    expect(list.body.items.some((a: { id: string }) => a.id === bound.body.items[0].id)).toBe(true);
    // Not picked, so not bound.
    expect(list.body.items.some((a: { name: string }) => a.name === 'Sim Instagram A')).toBe(false);

    // The same key replays the same answer and adds nothing.
    const again = await call('admin', 'POST', `/integrations/meta/connections/${s.connection_id}/accounts`, pick, key);
    expect(again.status).toBe(200);
    expect(again.body.items[0].id).toBe(bound.body.items[0].id);
    // Another key on a closed login is refused.
    const closed = await call('admin', 'POST', `/integrations/meta/connections/${s.connection_id}/accounts`, pick, newKey());
    expect(closed.status).toBe(409);
    expect(closed.body.code).toBe('CONNECT_SESSION_CLOSED');
  });

  it('refuses an account the login did not offer', async () => {
    const s = await start();
    const r = await call('admin', 'POST', `/integrations/meta/connections/${s.connection_id}/accounts`, { accounts: [{ channel: 'facebook', provider_account_id: '999' }] });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('ACCOUNT_NOT_OFFERED');
    expect(r.body.request_id).toBeTruthy();
  });

  it('binds an account with a missing permission as PERMISSION_MISSING, not publishable', async () => {
    const s = await start();
    const r = await call('admin', 'POST', `/integrations/meta/connections/${s.connection_id}/accounts`, { accounts: [{ channel: 'facebook', provider_account_id: '900000000000003' }] });
    expect(r.status).toBe(200);
    expect(r.body.items[0].state).toBe('PERMISSION_MISSING');
    expect(r.body.items[0].can_publish).toBe(false);
    expect(r.body.items[0].missing_permissions).toEqual(['page_task:CREATE_CONTENT']);
  });
});

describe('fake actions on one account', () => {
  const inState = async (state: string) => (await call('admin', 'GET', '/channel-accounts?limit=100')).body.items.find((a: { state: string }) => a.state === state);
  const first = () => inState('EXPIRED');

  it('check stamps the time Meta was asked', async () => {
    const a = await first();
    const r = await call('admin', 'POST', `/channel-accounts/${a.id}/check`);
    expect(r.status).toBe(200);
    expect(S.ChannelAccountRead.safeParse(r.body).success).toBe(true);
    expect(r.body.last_checked_at).not.toBeNull();
  });

  it('reconnect starts a login that returns with reconnected, and the account is refreshed', async () => {
    const a = await first();
    const r = await call('admin', 'POST', `/channel-accounts/${a.id}/reconnect`, { return_path: RETURN });
    expect(r.status).toBe(201);
    expect(new URL(r.body.authorization_url).searchParams.get('meta_connect')).toBe('reconnected');
    const after = (await call('admin', 'GET', '/channel-accounts?limit=100')).body.items.find((x: { id: string }) => x.id === a.id);
    expect(after.state).toBe('CONNECTED');
  });

  it('disconnect keeps the account listed as DISCONNECTED', async () => {
    const list = (await call('admin', 'GET', '/channel-accounts?limit=100')).body.items;
    const a = list.find((x: { state: string; name: string }) => x.state === 'CONNECTED');
    const r = await call('admin', 'POST', `/channel-accounts/${a.id}/disconnect`);
    expect(r.status).toBe(200);
    expect(r.body.state).toBe('DISCONNECTED');
    expect(r.body.can_publish).toBe(false);
    expect(r.body.disconnected_at).not.toBeNull();
    const after = (await call('admin', 'GET', '/channel-accounts?limit=100')).body.items.find((x: { id: string }) => x.id === a.id);
    expect(after.state).toBe('DISCONNECTED');
  });

  it('answers 404 for an account that is not there, and 403 for a role without member management', async () => {
    expect((await call('admin', 'POST', '/channel-accounts/nope/check')).status).toBe(404);
    const a = (await call('admin', 'GET', '/channel-accounts?limit=100')).body.items[0];
    expect((await call('publisher', 'POST', `/channel-accounts/${a.id}/check`)).status).toBe(403);
  });

  it('capabilities match the contract', async () => {
    const a = await inState('PERMISSION_MISSING');
    const r = await call('admin', 'GET', `/channel-accounts/${a.id}/capabilities`);
    expect(r.status).toBe(200);
    expect(S.AccountCapabilityRead.safeParse(r.body).success).toBe(true);
    expect(r.body.availability).toBe('scope_missing');
    expect(r.body.can_publish).toBe(false);
  });
});
