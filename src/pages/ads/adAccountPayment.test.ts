import { describe, expect, it } from 'vitest';
import type { AdAccountPayment } from '@/api/adAccounts';
import { ApiError } from '@/api/errors';
import { billingLink, paymentNotice } from './adAccountRules';
import { adRunProblem } from './adRunRules';

const BILLING = 'https://business.facebook.com/billing_hub/payment_settings/?asset_id=1';
const pay = (p: Partial<AdAccountPayment>): AdAccountPayment => ({
  state: 'OK', message: null, spend_cap: null, amount_spent: 0, remaining_before_cap: null, cap_used_pct: null, near_cap: false, billing_url: BILLING, ...p,
});

describe('payment notice on the ad account card', () => {
  it('says nothing while payments are fine and the limit is far away', () => {
    expect(paymentNotice(pay({}), 'USD')).toBeNull();
    expect(paymentNotice(null, 'USD')).toBeNull();
  });
  it('warns near the spending limit with what is left', () => {
    const n = paymentNotice(pay({ near_cap: true, spend_cap: 10000, amount_spent: 8500, remaining_before_cap: 1500, cap_used_pct: 85 }), 'USD', 'en-US');
    expect(n).toMatchObject({ tone: 'waiting', title: 'Close to the account spending limit', billing: BILLING });
    expect(n?.text).toContain('85%');
    expect(n?.text).toContain('$15.00 left');
  });
  it('blocks when Meta could not take the payment, with Meta\'s own words', () => {
    const n = paymentNotice(pay({ state: 'PAYMENT_FAILED', message: 'The last payment failed. Update the payment method in Meta.' }), 'USD');
    expect(n).toMatchObject({ tone: 'blocked', title: 'Meta could not take the payment', text: 'The last payment failed. Update the payment method in Meta.' });
  });
  it('says what to do when Meta sends no words', () => {
    expect(paymentNotice(pay({ state: 'DISABLED' }), 'USD')?.text).toBe('Ads cannot be turned on until this is fixed in Meta. Pausing still works.');
    expect(paymentNotice(pay({ state: 'UNKNOWN' }), 'USD')?.tone).toBe('waiting');
  });
});

describe('billing link', () => {
  it('offers only https addresses on facebook.com', () => {
    expect(billingLink(BILLING)).toBe(BILLING);
    expect(billingLink('http://business.facebook.com/x')).toBeNull();
    expect(billingLink('https://facebook.com.evil.test/x')).toBeNull();
    expect(billingLink('javascript:alert(1)')).toBeNull();
    expect(billingLink(42)).toBeNull();
  });
});

describe('Activate refused while Meta cannot deliver', () => {
  it('names the problem and offers Meta billing', () => {
    const e = new ApiError(409, { code: 'AD_ACCOUNT_NOT_READY', message: 'The last payment failed.', details: { payment_state: 'PAYMENT_FAILED', billing_url: BILLING } });
    expect(adRunProblem(e)).toMatchObject({ title: 'The ad account cannot run ads now', text: 'The last payment failed.', billing: BILLING });
  });
  it('offers no link without a billing address', () => {
    const e = new ApiError(409, { code: 'AD_ACCOUNT_NOT_READY', message: 'The ad account cannot be managed now.' });
    expect(adRunProblem(e).billing).toBeUndefined();
  });
});
