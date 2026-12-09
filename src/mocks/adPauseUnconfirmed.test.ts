// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/**
 * NRC-55: when Meta does not confirm a step, the API leaves the ad run UNKNOWN with a code for
 * that step (PAUSE_UNCONFIRMED, ACTIVATION_UNCONFIRMED, BUDGET_UNCONFIRMED; API main). The
 * simulation seeds one run of each, accepts Pause on an unknown run that may deliver (the API
 * always does), and Check with Meta settles an unconfirmed pause as paused.
 */

const data = await loadMockData();
const withData = describe.skipIf(!data);

const tokens: Record<string, string> = {};
const call = async (as: string, method: string, path: string) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers: { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' } });
  return { status: res.status, body: (await res.json()) as unknown };
};
const run = async (id: string) => S.AdRunRead.parse((await call('publisher', 'GET', `/ad-runs/${id}`)).body);

withData('simulation: unconfirmed ad steps', () => {
  it('seeds one unknown run for each unconfirmed step', async () => {
    expect((await run('sim-adrun-0007')).state_code).toBe('PAUSE_UNCONFIRMED');
    expect((await run('sim-adrun-0015')).state_code).toBe('ACTIVATION_UNCONFIRMED');
    expect((await run('sim-adrun-0023')).state_code).toBe('BUDGET_UNCONFIRMED');
    for (const id of ['sim-adrun-0007', 'sim-adrun-0015', 'sim-adrun-0023']) expect((await run(id)).state).toBe('UNKNOWN');
  });

  it('Check with Meta finds an unconfirmed pause paused', async () => {
    const done = S.AdRunRead.parse((await call('publisher', 'POST', '/ad-runs/sim-adrun-0007/reconcile')).body);
    expect(done).toMatchObject({ state: 'PAUSED', state_code: null, pending_operation: null });
  });

  it('Pause is accepted on an unknown run that may be delivering, and settles it as paused', async () => {
    const res = await call('reviewer', 'POST', '/ad-runs/sim-adrun-0015/pause');
    expect(res.status).toBe(200);
    expect(S.AdRunRead.parse(res.body)).toMatchObject({ state: 'PAUSED', state_code: null, pending_operation: null, pause_reason: 'MANUAL' });
  });
});
