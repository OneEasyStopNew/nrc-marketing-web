import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { isApiError } from './errors';
import * as S from './schemas.gen';
import { channelAccountsApi, newConnectKey, outcomeFromUrl } from './channelAccounts';
import { approvalsApi } from './approvals';
import fx from './__fixtures__/channelAccounts.nrc13.json';
import access from './__fixtures__/socialAccess.nrc31.json';

/**
 * The accounts calls of NRC-13 (in API main), checked against the backend's own sample responses
 * (contracts/examples/channel_accounts.json and social_access.json, copied unchanged).
 */

const CID = 'c3f1a9e2-4b7d-4e6a-8c5d-1f2e3a4b5c60';
const ACCOUNT = 'd4a2b8c1-5e6f-4a7b-9c8d-2e3f4a5b6c71';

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

describe('channelAccountsApi.list', () => {
  it('asks for a page with its cursor and reads the backend sample', async () => {
    reply(200, fx.channel_accounts.body);
    const page = await channelAccountsApi.list({ cursor: 'abc', limit: 25 });
    expect(calls[0].url).toBe('https://api.test/v1/marketing/channel-accounts?cursor=abc&limit=25');
    expect(calls[0].method).toBe('GET');
    expect(page.items).toHaveLength(2);
    expect(page.next_cursor).toBeNull();
    expect(S.ChannelAccountPage.safeParse(page).success).toBe(true);
  });

  it('is the same call the review and publish pages use', () => {
    expect(approvalsApi.channelAccounts).toBe(channelAccountsApi.list);
  });
});

describe('channelAccountsApi.capabilities', () => {
  it('reads what one account can publish now', async () => {
    reply(200, access.account_capabilities_test_only.body);
    const c = await channelAccountsApi.capabilities(ACCOUNT);
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/channel-accounts/${ACCOUNT}/capabilities`);
    expect(c.availability).toBe('test_only');
    expect(c.capability_stale).toBe(false);
  });

  it('keeps the stale flag of an account connected under an older record', async () => {
    reply(200, access.account_capabilities_stale_version.body);
    expect((await channelAccountsApi.capabilities(ACCOUNT)).capability_stale).toBe(true);
  });

  it('refuses an id that is not a plain id, before any request', async () => {
    reply(200, {});
    const err = await channelAccountsApi.capabilities('../x').catch((e: unknown) => e);
    expect(isApiError(err) && err.status).toBe(404);
    expect(calls).toHaveLength(0);
  });
});

describe('channelAccountsApi actions on one account', () => {
  it.each(['check', 'disconnect'] as const)('%s posts with the Idempotency-Key and reads the account', async (action) => {
    reply(200, fx.channel_account_disconnected.body);
    const a = await channelAccountsApi[action](ACCOUNT, 'key_12345678');
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/channel-accounts/${ACCOUNT}/${action}`);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers['Idempotency-Key']).toBe('key_12345678');
    expect(a.state).toBe('DISCONNECTED');
  });

  it('reconnect sends the return path and reads where to send the browser', async () => {
    reply(201, fx.channel_account_reconnect_started.body);
    const s = await channelAccountsApi.reconnect(ACCOUNT, '/marketing/integrations', 'key_12345678');
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/channel-accounts/${ACCOUNT}/reconnect`);
    expect(calls[0].body).toEqual({ return_path: '/marketing/integrations' });
    expect(calls[0].headers['Idempotency-Key']).toBe('key_12345678');
    expect(s.authorization_url).toMatch(/^https:\/\//);
  });

  it('shows a 501 (Meta not set up) with its request id', async () => {
    reply(501, fx.error_501_meta_not_configured.body);
    const err = await channelAccountsApi.reconnect(ACCOUNT, '/marketing/integrations', 'key_12345678').catch((e: unknown) => e);
    expect(isApiError(err) && err.requestId).toBe(fx.error_501_meta_not_configured.body.request_id);
  });
});

describe('the Meta connect flow', () => {
  it('connectStart sends the return path and reads the connection id and the Meta address', async () => {
    reply(201, fx.meta_connect_started.body);
    const s = await channelAccountsApi.connectStart('/marketing/integrations', 'key_12345678');
    expect(calls[0].url).toBe('https://api.test/v1/marketing/integrations/meta/connect');
    expect(calls[0].body).toEqual({ return_path: '/marketing/integrations' });
    expect(calls[0].headers['Idempotency-Key']).toBe('key_12345678');
    expect(s.connection_id).toBe(CID);
  });

  it('reads the accounts a finished login offers', async () => {
    reply(200, fx.meta_connection_awaiting_selection.body);
    const c = await channelAccountsApi.connection(CID);
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/integrations/meta/connections/${CID}`);
    expect(c.status).toBe('AWAITING_SELECTION');
    expect(c.candidates).toHaveLength(3);
    expect(c.candidates[2].missing_permissions).toEqual(['page_task:CREATE_CONTENT']);
  });

  it('reads a failed login with its error code', async () => {
    reply(200, fx.meta_connection_failed.body);
    const c = await channelAccountsApi.connection(CID);
    expect(c.status).toBe('FAILED');
    expect(c.error_code).toBeTruthy();
  });

  it('bind sends only the picked accounts and reads what was bound', async () => {
    reply(200, fx.meta_accounts_bound.body);
    const picked = [{ channel: 'facebook', provider_account_id: '104857600123456' }] as const;
    const out = await channelAccountsApi.bind(CID, [...picked], 'key_12345678');
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/integrations/meta/connections/${CID}/accounts`);
    expect(calls[0].body).toEqual({ accounts: picked });
    expect(calls[0].headers['Idempotency-Key']).toBe('key_12345678');
    expect(out.items.length).toBeGreaterThan(0);
  });

  it.each(['error_409_account_not_offered', 'error_409_connect_session_closed'] as const)('bind shows %s with code and request id', async (name) => {
    reply(409, fx[name].body);
    const err = await channelAccountsApi.bind(CID, [{ channel: 'facebook', provider_account_id: '999' }], 'key_12345678').catch((e: unknown) => e);
    expect(isApiError(err) && err.code).toBe(fx[name].body.code);
    expect(isApiError(err) && err.requestId).toBe(fx[name].body.request_id);
  });
});

describe('newConnectKey', () => {
  it('is new each time', () => {
    expect(newConnectKey()).not.toBe(newConnectKey());
    expect(newConnectKey()).toMatch(/^meta_[0-9a-f]{32}$/);
  });
});

describe('outcomeFromUrl', () => {
  it('reads the connection and outcome the backend puts on the return address', () => {
    expect(outcomeFromUrl(`?meta_connection=${CID}&meta_connect=select_accounts`)).toEqual({ connectionId: CID, outcome: 'select_accounts' });
    expect(outcomeFromUrl(`?meta_connection=${CID}&meta_connect=reconnected`)).toEqual({ connectionId: CID, outcome: 'reconnected' });
  });

  it('reads a failure that has no connection (the backend sends invalid_state to /accounts)', () => {
    expect(outcomeFromUrl('?meta_connect=failed&reason=invalid_state')).toEqual({ connectionId: null, outcome: 'failed', reason: 'invalid_state' });
  });

  it('ignores an outcome it does not know, and a connection id that is not a plain id', () => {
    expect(outcomeFromUrl('?meta_connect=hacked')).toBeNull();
    expect(outcomeFromUrl('')).toBeNull();
    expect(outcomeFromUrl('?meta_connection=../x&meta_connect=select_accounts')).toEqual({ connectionId: null, outcome: 'select_accounts' });
  });
});
