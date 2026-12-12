// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/**
 * NRC-58: the Review post account dropdown says why it is empty. The fake organisation always has
 * accounts, so a simulation switch makes GET /channel-accounts answer with none until it is
 * turned off again, as the real API does for a member whose groups have no set (or for an
 * organisation with nothing connected yet).
 */

const data = await loadMockData();
const withData = describe.skipIf(!data);

const tokens: Record<string, string> = {};
const call = async (as: string, method: string, path: string, body?: unknown) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as unknown };
};
const accounts = async () => S.ChannelAccountPage.parse((await call('reviewer', 'GET', '/channel-accounts?limit=100')).body).items;

withData('simulation switch: no channel accounts', () => {
  afterEach(() => { mockServer.hideChannelAccounts = false; });

  it('lists no account while the switch is on, and all of them again once it is off', async () => {
    expect((await accounts()).length).toBeGreaterThan(0);
    expect((await call('reviewer', 'POST', '/__sim/hide-channel-accounts', { on: true })).status).toBe(200);
    expect(await accounts()).toEqual([]);
    expect((await call('reviewer', 'POST', '/__sim/hide-channel-accounts', { on: false })).status).toBe(200);
    expect((await accounts()).length).toBeGreaterThan(0);
  });
});
