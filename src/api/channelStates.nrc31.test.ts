import { describe, expect, it, vi } from 'vitest';
import { channelAccountsApi } from './channelAccounts';
import { channelCapabilitiesApi } from './channelCapabilities';
import { configureHttp } from './http';
import samples from './__fixtures__/channelStates.nrc31.json';

/** Connected accounts against Dinesh's API branch feature/NRC-31-channel-states: its own samples, unchanged. */
const answer = (body: unknown) => configureHttp({
  fetch: vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }))),
  tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing',
});

describe('channel states on NRC-31 (Dinesh)', () => {
  it('reads every channel with its status, X included', async () => {
    answer(samples.registry);
    const r = await channelCapabilitiesApi.registry();
    const x = r.items.find((n) => n.network === 'x');
    expect(x?.status).toBe('waiting_for_platform_approval');
    expect(x?.publishing_available).toBe(false);
    expect(r.items.find((n) => n.network === 'instagram')?.status).toBe('ready');
  });
  it('reads the connection state and publishing flag of each account', async () => {
    answer(samples.accounts.channel_accounts);
    const page = await channelAccountsApi.list();
    expect(page.items.every((a) => typeof a.publishing_available === 'boolean')).toBe(true);
    expect(page.items.map((a) => a.connection_state)).not.toContain(undefined);
  });
  it('reads an API before NRC-31 as "not reported"', async () => {
    const { items } = samples.registry;
    answer({ items: items.filter((n) => n.network !== 'x').map(({ status: _s, publishing_available: _p, status_reason: _r, publishable_content_types: _c, ...rest }) => rest) });
    const r = await channelCapabilitiesApi.registry();
    expect(r.items.every((n) => n.status === null)).toBe(true);
  });
});
