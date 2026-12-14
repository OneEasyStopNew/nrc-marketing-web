import { describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { usageApi } from './usage';
import { spendable } from '@/pages/usage/UsagePage';
import samples from './__fixtures__/usage.pr122.json';
import older from './__fixtures__/usage.pr83.json';

/** The Usage page against Firoz's API PR #122 (NRC-42/NRC-43), on its own sample answers, copied unchanged. */
interface Sent { method: string; url: string; body: unknown }
const answer = (body: unknown, status = 200): Sent[] => {
  const sent: Sent[] = [];
  configureHttp({
    fetch: vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ method: init?.method ?? 'GET', url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, body: init?.body ? JSON.parse(init.body as string) : undefined });
      return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
    }),
    tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing',
  });
  return sent;
};

describe('usage on API PR 122', () => {
  it('reads the new balance fields, and what can be spent is the API\'s own figure', async () => {
    answer(samples.balance_live.body);
    const b = await usageApi.balance();
    expect(b.available_to_spend).toBe(samples.balance_live.body.available_to_spend);
    expect(b.safety_reserve).toBe(samples.balance_live.body.safety_reserve);
    expect(b.stale).toBe(false);
    expect(b.reconciled_at).toBe('2026-12-10T09:41:12Z');
    expect(spendable(b)).toBe(BigInt(Math.round(Number(samples.balance_live.body.available_to_spend) * 1_000_000)));
  });

  it('shows no spendable amount when nothing is recorded yet', async () => {
    answer(samples.balance_unavailable.body);
    const b = await usageApi.balance();
    expect(b.available_to_spend).toBeNull();
    expect(spendable(b)).toBeNull();
  });

  it('still reads an API with only PR 83, and works out what can be spent itself', async () => {
    answer(older.balance_live.body);
    const b = await usageApi.balance();
    expect(b.available_to_spend).toBeUndefined();
    // 41.31 less 0.06 reserved.
    expect(spendable(b)).toBe(41_250_000n);
  });

  it('reads the billing alerts, open and cleared', async () => {
    const sent = answer(samples.alerts.body);
    const alerts = await usageApi.alerts();
    expect(sent[0].url).toBe('https://api.test/v1/marketing/usage/alerts');
    expect(alerts.map((a) => [a.kind, a.cleared_at == null])).toEqual([['LOW_BALANCE', true], ['STALE_SNAPSHOT', false]]);
  });

  it('reads the monthly allocation, and an administrator sets or removes it with PUT', async () => {
    let sent = answer(samples.allocation.body);
    await expect(usageApi.allocation()).resolves.toMatchObject({ amount: '25.000000', remaining: '16.250000', period: 'MONTH' });
    sent = answer(samples.allocation.body);
    await usageApi.setAllocation('25.00');
    expect(sent[0]).toEqual({ method: 'PUT', url: 'https://api.test/v1/marketing/usage/allocation', body: { amount: '25.00' } });
    sent = answer({ ...samples.allocation.body, amount: null, remaining: null });
    await usageApi.setAllocation(null);
    expect(sent[0].body).toEqual({ amount: null });
  });

  it('asks for a forecast with the plan lines, and reads the fit and each line', async () => {
    const sent = answer(samples.forecast.body);
    const f = await usageApi.forecast([{ model: 'higgsfield-ai/soul/v2/standard', kind: 'image', count: 40 }, { model: 'marketing-studio/image', kind: 'image', count: 20 }]);
    expect(sent[0]).toEqual({
      method: 'POST', url: 'https://api.test/v1/marketing/usage/forecasts',
      body: { items: [{ model: 'higgsfield-ai/soul/v2/standard', kind: 'image', count: 40 }, { model: 'marketing-studio/image', kind: 'image', count: 20 }] },
    });
    expect(f.fit).toBe('MAY_FIT');
    expect(f.items[1]).toMatchObject({ affordable_min: 8, affordable_max: 32, unit_price_max: '0.090000' });
  });

  it('still reads the attempts and prices, which PR 122 kept as they were', async () => {
    answer(samples.attempts_page.body);
    await expect(usageApi.attempts({})).resolves.toBeTruthy();
    answer(samples.prices.body);
    await expect(usageApi.prices()).resolves.toBeTruthy();
  });
});
