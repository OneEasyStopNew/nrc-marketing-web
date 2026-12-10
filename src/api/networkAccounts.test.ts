import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { isApiError } from './errors';
import { networkAccountsApi, type Network } from './networkAccounts';
import threads from './__fixtures__/threads.nrc3x.json';
import tiktok from './__fixtures__/tiktok.nrc3x.json';
import linkedin from './__fixtures__/linkedin_accounts.nrc3x.json';
import youtube from './__fixtures__/youtube.nrc3x.json';

/**
 * Connecting Threads, TikTok, LinkedIn and YouTube (NRC-34 to NRC-37, in API main), checked against
 * the backend's own sample responses (contracts/examples/threads.json, tiktok.json,
 * linkedin_accounts.json and youtube.json, copied unchanged).
 */

const BASE = 'https://api.test/v1/marketing';
const CID = 'conn-1';
const KEY = 'key_1234567890';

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

describe('starting a login', () => {
  it.each([
    ['threads', threads.threads_connect_started.body],
    ['tiktok', tiktok.tiktok_connect_started.body],
    ['linkedin', linkedin.linkedin_connect_started.body],
    ['youtube', youtube.youtube_connect_started.body],
  ] as const)('%s: posts the return path with an Idempotency-Key and reads the login address', async (network, body) => {
    reply(201, body);
    const started = await networkAccountsApi.start(network, '/marketing/integrations', KEY);
    expect(calls[0]).toMatchObject({ url: `${BASE}/integrations/${network}/connect`, method: 'POST', body: { return_path: '/marketing/integrations' } });
    expect(key(calls[0])).toBe(KEY);
    expect(started.authorization_url).toBe(body.authorization_url);
  });

  it('says when a network is not set up on the server', async () => {
    reply(501, threads.error_501_threads_not_configured.body);
    const err = await networkAccountsApi.start('threads', '/marketing/integrations', KEY).catch((e: unknown) => e);
    expect(isApiError(err) && err.status).toBe(501);
  });
});

describe('reading a finished login', () => {
  it('reads the Threads profile, the TikTok account, the LinkedIn Pages and the YouTube channels it found', async () => {
    reply(200, threads.threads_connection_awaiting_confirmation.body);
    const t = await networkAccountsApi.connection('threads', CID);
    expect(calls[0].url).toBe(`${BASE}/integrations/threads/connections/${CID}`);
    expect(t.network === 'threads' && t.read.profile?.threads_user_id).toBeTruthy();

    reply(200, tiktok.tiktok_connection_awaiting_confirmation.body);
    const k = await networkAccountsApi.connection('tiktok', CID);
    expect(k.network === 'tiktok' && k.read.candidate?.nickname).toBe('Northside Sleep Study');

    reply(200, linkedin.linkedin_connection_awaiting_selection.body);
    const l = await networkAccountsApi.connection('linkedin', CID);
    expect(l.network === 'linkedin' && l.read.candidates).toHaveLength(2);

    reply(200, youtube.youtube_connection_awaiting_selection.body);
    const y = await networkAccountsApi.connection('youtube', CID);
    expect(y.network === 'youtube' && y.read.candidates.length).toBeGreaterThan(0);
  });

  it('refuses an id that is not a plain id', async () => {
    const err = await networkAccountsApi.connection('threads', '../x').catch((e: unknown) => e);
    expect(isApiError(err) && err.status).toBe(404);
    expect(calls).toHaveLength(0);
  });
});

describe('binding what the person chose', () => {
  it('Threads: confirms the profile the login returned', async () => {
    reply(200, threads.threads_account_confirmed.body);
    const accounts = await networkAccountsApi.confirmThreads(CID, '17841400000000001', KEY);
    expect(calls[0]).toMatchObject({ url: `${BASE}/integrations/threads/connections/${CID}/confirm`, body: { threads_user_id: '17841400000000001' } });
    expect(key(calls[0])).toBe(KEY);
    expect(accounts[0].channel).toBe('threads');
  });

  it('TikTok: confirms the account the login found, with no body', async () => {
    reply(200, tiktok.tiktok_account_confirmed_unaudited.body);
    const accounts = await networkAccountsApi.confirmTikTok(CID, KEY);
    expect(calls[0]).toMatchObject({ url: `${BASE}/integrations/tiktok/connections/${CID}/confirm`, method: 'POST', body: undefined });
    expect(accounts[0].state).toBe('TEST_ONLY');
  });

  it('LinkedIn: binds only the Pages picked', async () => {
    reply(200, linkedin.linkedin_accounts_bound.body);
    const accounts = await networkAccountsApi.bindLinkedIn(CID, ['urn:li:organization:2414183'], KEY);
    expect(calls[0]).toMatchObject({ url: `${BASE}/integrations/linkedin/connections/${CID}/accounts`, body: { accounts: [{ provider_account_id: 'urn:li:organization:2414183' }] } });
    expect(accounts.every((a) => a.channel === 'linkedin')).toBe(true);
  });

  it('YouTube: connects the one channel picked', async () => {
    reply(200, youtube.youtube_channel_bound.body);
    const accounts = await networkAccountsApi.bindYouTube(CID, 'UCsyntheticClinicChan001', KEY);
    expect(calls[0]).toMatchObject({ url: `${BASE}/integrations/youtube/connections/${CID}/channel`, body: { channel_id: 'UCsyntheticClinicChan001' } });
    expect(accounts[0].channel).toBe('youtube');
  });
});

describe('one connected account', () => {
  const account = (channel: Network, id = 'acc-1') => ({ id, channel });

  it('checks each network on its own address, never on the Meta one', async () => {
    reply(200, threads.threads_account_checked_revoked.body);
    await networkAccountsApi.check(account('threads'), KEY);
    reply(200, tiktok.tiktok_account_checked_audited.body);
    const t = await networkAccountsApi.check(account('tiktok'), KEY);
    reply(200, youtube.youtube_channel_revoked.body);
    await networkAccountsApi.check(account('youtube'), KEY);
    expect(calls.map((c) => c.url)).toEqual([
      `${BASE}/integrations/threads/accounts/acc-1/check`, `${BASE}/integrations/tiktok/accounts/acc-1/check`, `${BASE}/integrations/youtube/channels/acc-1/check`,
    ]);
    // TikTok's check also says what the post screen may offer for this creator.
    expect(t.tiktok?.privacy_level_options.length).toBeGreaterThan(0);
  });

  it('reconnects each network on its own address', async () => {
    reply(201, linkedin.linkedin_connect_started.body);
    await networkAccountsApi.reconnect(account('linkedin'), '/marketing/integrations', KEY);
    await networkAccountsApi.reconnect(account('youtube'), '/marketing/integrations', KEY);
    expect(calls.map((c) => c.url)).toEqual([`${BASE}/integrations/linkedin/accounts/acc-1/reconnect`, `${BASE}/integrations/youtube/channels/acc-1/reconnect`]);
    expect(calls[0].body).toEqual({ return_path: '/marketing/integrations' });
  });

  it('disconnects TikTok on its own address, and the others on the shared one', async () => {
    reply(200, threads.threads_account_confirmed.body);
    await networkAccountsApi.disconnect(account('tiktok'), KEY);
    await networkAccountsApi.disconnect(account('threads'), KEY);
    expect(calls.map((c) => c.url)).toEqual([`${BASE}/integrations/tiktok/accounts/acc-1/disconnect`, `${BASE}/channel-accounts/acc-1/disconnect`]);
  });

  it('reads a LinkedIn account\'s author, API version and readable statistics', async () => {
    reply(200, linkedin.linkedin_account_detail.body);
    const d = await networkAccountsApi.linkedInAccount('acc-1');
    expect(calls[0].url).toBe(`${BASE}/integrations/linkedin/accounts/acc-1`);
    expect(d.author_urn).toMatch(/^urn:li:/);
  });
});
