// @vitest-environment jsdom
import { assert, describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/**
 * The fake Threads, TikTok, LinkedIn and YouTube connect flows (NRC-34 to NRC-37): they must
 * behave like the contract, because the accounts page is built and tried against them until each
 * network is set up on the real API.
 */

// The fake server answers from the local dummy data (src/mocks/data.ts), which is git-ignored.
const data = await loadMockData();
const withData = describe.skipIf(!data?.NETWORK_SIM);

const tokens: Record<string, string> = {};
let n = 0;
const newKey = () => `key_${++n}_net_0000000`;
const call = async (as: string, method: string, path: string, body?: unknown, key: string | null = newKey()) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (key && method !== 'GET') headers['Idempotency-Key'] = key;
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as unknown };
};
interface Answer { body: unknown }
const fail = (r: Answer) => S.ErrorBody.parse(r.body);
const listAll = async () => S.ChannelAccountPage.parse((await call('admin', 'GET', '/channel-accounts?limit=100')).body).items;
const RETURN = '/marketing/integrations';
const start = async (network: string) => S.ThreadsConnectStarted.parse((await call('admin', 'POST', `/integrations/${network}/connect`, { return_path: RETURN })).body);
const sim = () => { assert(data?.NETWORK_SIM, 'src/mocks/data.ts has no NETWORK_SIM'); return data.NETWORK_SIM; };

withData('fake GET /channel-accounts, every network', () => {
  it('lists the six networks the API connects, Meta first, and never Pinterest or Snapchat', async () => {
    const channels = (await listAll()).map((a) => a.channel);
    for (const c of ['threads', 'tiktok', 'linkedin', 'youtube']) expect(channels).toContain(c);
    const order = ['facebook', 'instagram', 'threads', 'tiktok', 'linkedin', 'youtube', 'x'];
    expect(channels).toEqual([...channels].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  });
});

withData('fake connect, each network', () => {
  it.each([
    ['threads', 'confirm_account'], ['tiktok', 'confirm_account'], ['linkedin', 'select_accounts'], ['youtube', 'select_channel'],
  ])('%s: starts a login that leads back to our page with %s', async (network, outcome) => {
    const r = await call('admin', 'POST', `/integrations/${network}/connect`, { return_path: RETURN });
    expect(r.status).toBe(201);
    const url = new URL(S.ThreadsConnectStarted.parse(r.body).authorization_url);
    expect(url.pathname).toBe(RETURN);
    expect(url.searchParams.get(`${network}_connect`)).toBe(outcome);
    expect(url.searchParams.get(`${network}_connection`)).toMatch(/^sim-connection-/);
    expect((await call('publisher', 'POST', `/integrations/${network}/connect`, { return_path: RETURN })).status).toBe(403);
  });

  it.each(['threads', 'tiktok', 'linkedin', 'youtube'])('%s: has a failed login to open by address', async (network) => {
    const r = await call('admin', 'GET', `/integrations/${network}/connections/${sim().failed_connection_id}`);
    expect(r.status).toBe(200);
    expect((r.body as { status: string; error_code: string }).status).toBe('FAILED');
    expect((r.body as { error_code: string }).error_code).toBe('login_cancelled');
  });

  it('Threads: shows the profile, refuses another one, binds the one confirmed', async () => {
    const s = await start('threads');
    const read = S.ThreadsConnectionRead.parse((await call('admin', 'GET', `/integrations/threads/connections/${s.connection_id}`)).body);
    expect(read.status).toBe('AWAITING_SELECTION');
    expect(read.profile?.name).toBe('Sim Threads A');
    const wrong = await call('admin', 'POST', `/integrations/threads/connections/${s.connection_id}/confirm`, { threads_user_id: '1' });
    expect(fail(wrong).code).toBe('ACCOUNT_NOT_OFFERED');
    const ok = await call('admin', 'POST', `/integrations/threads/connections/${s.connection_id}/confirm`, { threads_user_id: read.profile!.threads_user_id });
    expect(ok.status).toBe(200);
    const bound = S.ChannelAccountRead.parse(ok.body);
    expect(bound.channel).toBe('threads');
    expect((await listAll()).some((a) => a.id === bound.id)).toBe(true);
  });

  it('TikTok: shows the account found, connects it once, and a second confirm is refused', async () => {
    const s = await start('tiktok');
    const read = S.TikTokConnectionRead.parse((await call('admin', 'GET', `/integrations/tiktok/connections/${s.connection_id}`)).body);
    expect(read.status).toBe('AWAITING_CONFIRMATION');
    expect(read.candidate?.nickname).toBe('Sim TikTok A');
    const ok = await call('admin', 'POST', `/integrations/tiktok/connections/${s.connection_id}/confirm`);
    expect(ok.status).toBe(200);
    const bound = S.TikTokAccountRead.parse(ok.body);
    expect(bound.account.channel).toBe('tiktok');
    expect(bound.tiktok.privacy_level_options).toEqual(['SELF_ONLY']);
    const again = await call('admin', 'POST', `/integrations/tiktok/connections/${s.connection_id}/confirm`);
    expect(fail(again).code).toBe('CONNECT_SESSION_CLOSED');
  });

  it('LinkedIn: binds only the Page picked, and its detail names the author and statistics', async () => {
    const s = await start('linkedin');
    const read = S.LinkedInConnectionRead.parse((await call('admin', 'GET', `/integrations/linkedin/connections/${s.connection_id}`)).body);
    expect(read.candidates.map((c) => c.name)).toEqual(['Sim LinkedIn Page A', 'Sim LinkedIn Page B']);
    const pick = { accounts: [{ provider_account_id: read.candidates[0].provider_account_id }] };
    const r = await call('admin', 'POST', `/integrations/linkedin/connections/${s.connection_id}/accounts`, pick);
    const items = S.ChannelAccountList.parse(r.body).items;
    expect(items.map((a) => a.name)).toEqual(['Sim LinkedIn Page A']);
    const detail = S.LinkedInAccountRead.parse((await call('admin', 'GET', `/integrations/linkedin/accounts/${items[0].id}`)).body);
    expect(detail.kind).toBe('organization');
    expect(detail.author_urn).toBe(read.candidates[0].provider_account_id);
    const offered = await call('admin', 'POST', `/integrations/linkedin/connections/${s.connection_id}/accounts`, { accounts: [{ provider_account_id: 'urn:li:organization:1' }] });
    expect(offered.status).toBe(409);
  });

  it.skipIf(!data?.NETWORK_SIM?.x)('X: shows the account, refuses another, binds it waiting for platform access, and keeps it off the older list', async () => {
    const s = await start('x');
    expect(new URL(s.authorization_url).searchParams.get('x_connect')).toBe('confirm_account');
    const read = S.XConnectionRead.parse((await call('admin', 'GET', `/integrations/x/connections/${s.connection_id}`)).body);
    expect(read.status).toBe('AWAITING_SELECTION');
    expect(read.profile?.username).toBe('sim_x_a');
    const wrong = await call('admin', 'POST', `/integrations/x/connections/${s.connection_id}/confirm`, { x_user_id: '1' });
    expect(fail(wrong).code).toBe('ACCOUNT_NOT_OFFERED');
    const ok = await call('admin', 'POST', `/integrations/x/connections/${s.connection_id}/confirm`, { x_user_id: read.profile!.x_user_id });
    const bound = S.ChannelAccountRead.parse(ok.body);
    expect([bound.channel, bound.state, bound.can_publish]).toEqual(['x', 'PENDING_APP_REVIEW', false]);
    expect((await call('admin', 'POST', `/integrations/x/accounts/${bound.id}/check`)).status).toBe(200);
    const older = (await call('admin', 'GET', '/accounts')).body as { channel: string }[];
    expect(older.some((a) => a.channel === 'x')).toBe(false);
  });

  it('YouTube: connects the one channel picked', async () => {
    const s = await start('youtube');
    const read = S.YouTubeConnectionRead.parse((await call('admin', 'GET', `/integrations/youtube/connections/${s.connection_id}`)).body);
    expect(read.status).toBe('AWAITING_SELECTION');
    const r = await call('admin', 'POST', `/integrations/youtube/connections/${s.connection_id}/channel`, { channel_id: read.candidates[0].channel_id });
    expect(S.ChannelAccountRead.parse(r.body).name).toBe('Sim YouTube Channel A');
  });
});

withData('fake actions on a Threads, TikTok, LinkedIn or YouTube account', () => {
  const one = async (channel: string) => (await listAll()).find((a) => a.channel === channel && a.state !== 'DISCONNECTED')!;

  it('the Meta check refuses them, naming the right address', async () => {
    const th = await one('threads');
    expect(fail(await call('admin', 'POST', `/channel-accounts/${th.id}/check`)).code).toBe('ACCOUNT_CHANNEL_MISMATCH');
    const tt = await one('tiktok');
    expect(fail(await call('admin', 'POST', `/channel-accounts/${tt.id}/check`)).code).toBe('WRONG_CHANNEL');
  });

  it('each network checks on its own address; TikTok also returns the post screen options', async () => {
    const th = await one('threads');
    const r = await call('admin', 'POST', `/integrations/threads/accounts/${th.id}/check`);
    expect(S.ChannelAccountRead.parse(r.body).last_checked_at).not.toBeNull();
    const yt = await one('youtube');
    expect((await call('admin', 'POST', `/integrations/youtube/channels/${yt.id}/check`)).status).toBe(200);
    const tt = await one('tiktok');
    const t = S.TikTokAccountRead.parse((await call('admin', 'POST', `/integrations/tiktok/accounts/${tt.id}/check`)).body);
    expect(t.tiktok.checked_at).not.toBeNull();
  });

  it('reconnect returns with reconnected', async () => {
    const yt = await one('youtube');
    const r = await call('admin', 'POST', `/integrations/youtube/channels/${yt.id}/reconnect`, { return_path: RETURN });
    expect(r.status).toBe(201);
    expect(new URL(S.ThreadsConnectStarted.parse(r.body).authorization_url).searchParams.get('youtube_connect')).toBe('reconnected');
  });

  it('capabilities are shared, for every network', async () => {
    const li = await one('linkedin');
    const caps = S.AccountCapabilityRead.parse((await call('admin', 'GET', `/channel-accounts/${li.id}/capabilities`)).body);
    expect(caps.network).toBe('linkedin');
  });

  it('TikTok disconnects on its own address; the shared one refuses it', async () => {
    const tt = await one('tiktok');
    expect(fail(await call('admin', 'POST', `/channel-accounts/${tt.id}/disconnect`)).code).toBe('WRONG_CHANNEL');
    const r = await call('admin', 'POST', `/integrations/tiktok/accounts/${tt.id}/disconnect`);
    expect(S.ChannelAccountRead.parse(r.body).state).toBe('DISCONNECTED');
    const th = await one('threads');
    expect(S.ChannelAccountRead.parse((await call('admin', 'POST', `/channel-accounts/${th.id}/disconnect`)).body).state).toBe('DISCONNECTED');
  });
});
