import { describe, expect, it, vi } from 'vitest';
import { adAccountsApi } from './adAccounts';
import { configureHttp } from './http';
import samples from './__fixtures__/adAccounts.pr84.json';

/** The ad account card against Prabhu's API PR 84 (NRC-62): its own sample answers, copied unchanged. */
const answer = (body: unknown) => configureHttp({
  fetch: vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }))),
  tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing',
});

describe('ad account payment state on API PR 84', () => {
  it('reads the payment state of a bound ad account', async () => {
    answer(samples.ad_account_bound_test_only);
    const a = await adAccountsApi.get('set-1');
    expect(a.payment?.state).toBe('OK');
    expect(a.payment?.billing_url).toContain('business.facebook.com');
  });
  it('reads the payment state inside a health check', async () => {
    answer(samples.ad_account_health_with_rejection);
    const h = await adAccountsApi.check('set-1', 'key-1');
    expect(h.ad_account.payment?.state).toBe('OK');
  });
  it('reads an API from before PR 84 as "payment not reported"', async () => {
    const { payment: _payment, ...before } = samples.ad_account_permission_missing;
    answer(before);
    await expect(adAccountsApi.get('set-1')).resolves.toMatchObject({ payment: null });
  });
});
