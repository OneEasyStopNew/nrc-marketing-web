import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { isApiError } from './errors';
import { channelAccountsApi } from './channelAccounts';
import { networkAccountsApi } from './networkAccounts';
import x from './__fixtures__/xAccounts.pr97.json';

/**
 * Connecting an X account (NRC-71), checked against the backend's own sample responses in Dinesh's
 * API PR #97 (contracts/examples/x_accounts.json, copied unchanged). The web shows it behind
 * config/inDevelopment.ts xConnect until #97 is in API main.
 */

const BASE = 'https://api.test/v1/marketing';
const KEY = 'key_1234567890';
const CID = x.x_connection_awaiting_confirmation.body.connection_id;

interface Call { url: string; method: string; headers: Record<string, string>; body: unknown }
const calls: Call[] = [];
const reply = (status: number, body: unknown) => {
  const fetchStub = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, method: init?.method ?? 'GET',
      headers: init?.headers as Record<string, string>, body: init?.body ? JSON.parse(init.body as string) : undefined,
    });
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  });
  configureHttp({ fetch: fetchStub, tokens: null, tenantId: null, baseUrl: BASE });
};
const key = (c: Call) => Object.entries(c.headers ?? {}).find(([k]) => k.toLowerCase() === 'idempotency-key')?.[1];

beforeEach(() => { calls.length = 0; });

describe('X connect (API PR #97)', () => {
  it('starts a login with the return path and an Idempotency-Key', async () => {
    reply(201, x.x_connect_started.body);
    const started = await networkAccountsApi.start('x', '/marketing/integrations', KEY);
    expect(calls[0]).toMatchObject({ url: `${BASE}/integrations/x/connect`, method: 'POST', body: { return_path: '/marketing/integrations' } });
    expect(key(calls[0])).toBe(KEY);
    expect(started.authorization_url).toMatch(/^https:\/\/x\.com\/i\/oauth2\/authorize/);
  });

  it('says when X is not set up on the server (501)', async () => {
    reply(501, x.error_501_x_not_configured.body);
    const err = await networkAccountsApi.start('x', '/marketing/integrations', KEY).catch((e: unknown) => e);
    expect(isApiError(err) && err.status).toBe(501);
  });

  it('reads the account a finished login returned, and a cancelled login', async () => {
    reply(200, x.x_connection_awaiting_confirmation.body);
    const c = await networkAccountsApi.connection('x', CID);
    expect(calls[0].url).toBe(`${BASE}/integrations/x/connections/${CID}`);
    expect(c.network === 'x' && c.read.profile).toMatchObject({ x_user_id: '1700000000000000001', username: 'synthetic_clinic' });

    reply(200, x.x_connection_failed.body);
    const f = await networkAccountsApi.connection('x', CID);
    expect(f.network === 'x' && [f.read.status, f.read.error_code, f.read.profile]).toEqual(['FAILED', 'login_cancelled', null]);
  });

  it('confirms only the X account the person saw, and reads it as waiting for platform access', async () => {
    reply(200, x.x_account_confirmed_waiting_for_platform_access.body);
    const [a] = await networkAccountsApi.confirmX(CID, '1700000000000000001', KEY);
    expect(calls[0]).toMatchObject({ url: `${BASE}/integrations/x/connections/${CID}/confirm`, method: 'POST', body: { x_user_id: '1700000000000000001' } });
    expect(key(calls[0])).toBe(KEY);
    expect([a.channel, a.state, a.can_publish]).toEqual(['x', 'PENDING_APP_REVIEW', false]);
  });

  it('checks and reconnects on the X address, and disconnects on the shared one', async () => {
    const account = { id: 'acc-1', channel: 'x' as const };
    reply(200, x.x_account_checked_revoked.body);
    const r = await networkAccountsApi.check(account, KEY);
    expect(r.account.state).toBe('REVOKED');
    reply(201, x.x_connect_started.body);
    await networkAccountsApi.reconnect(account, '/marketing/integrations', KEY);
    reply(200, x.x_account_checked_revoked.body);
    await networkAccountsApi.disconnect(account, KEY);
    expect(calls.map((c) => c.url)).toEqual([
      `${BASE}/integrations/x/accounts/acc-1/check`, `${BASE}/integrations/x/accounts/acc-1/reconnect`, `${BASE}/channel-accounts/acc-1/disconnect`,
    ]);
  });

  it('lists an X account with the other accounts (channel x is known)', async () => {
    reply(200, { items: [x.x_account_confirmed_waiting_for_platform_access.body], next_cursor: null });
    const page = await channelAccountsApi.list();
    expect(page.items[0].channel).toBe('x');
  });
});
