import { describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { usageApi } from './usage';
import samples from './__fixtures__/usage.pr83.json';

/** The Usage page against Prabhu's API PR 83 (NRC-42/NRC-62): its own sample answers, copied unchanged. */
const answer = (body: unknown) => configureHttp({
  fetch: vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }))),
  tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing',
});

describe('usage on API PR 83', () => {
  it('reads a live balance and one with no figure yet', async () => {
    answer(samples.balance_live.body);
    await expect(usageApi.balance()).resolves.toBeTruthy();
    answer(samples.balance_unavailable.body);
    await expect(usageApi.balance()).resolves.toBeTruthy();
  });
  it('reads a page of paid attempts', async () => {
    answer(samples.attempts_page.body);
    await expect(usageApi.attempts({})).resolves.toBeTruthy();
  });
  it('reads the price list', async () => {
    answer(samples.prices.body);
    await expect(usageApi.prices()).resolves.toBeTruthy();
  });
  it('records the console balance with POST /usage/balance-entries', async () => {
    const sent: { url: string; body: unknown }[] = [];
    configureHttp({
      fetch: vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        sent.push({ url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, body: JSON.parse(init?.body as string) });
        return Promise.resolve(new Response(JSON.stringify(samples.balance_entry_recorded.body), { status: 201, headers: { 'content-type': 'application/json' } }));
      }),
      tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing',
    });
    await usageApi.recordBalance({ kind: 'SNAPSHOT', amount: '50.00', note: null });
    expect(sent[0]).toEqual({ url: 'https://api.test/v1/marketing/usage/balance-entries', body: { kind: 'SNAPSHOT', amount: '50.00', note: null } });
  });
});
