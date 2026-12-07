import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/errors';
import { adAccountProblem, adsFailedMessage, adsSetPath, metaStatusText, moneyFromBasicUnits, spendText } from './adAccountRules';

/** Words and checks of the ad account card (NRC-51, API PR #55). */

describe('adsSetPath', () => {
  it('is the Ads page of one social set, the address Meta sends the browser back to', () => {
    expect(adsSetPath('0e4c2a18-7d6b-4f3e-9a8c-5b1d2e3f4a6b')).toBe('/marketing/ads/sets/0e4c2a18-7d6b-4f3e-9a8c-5b1d2e3f4a6b');
  });

  it('refuses an id the API would not accept in a return path', () => {
    expect(adsSetPath('a/b')).toBeNull();
    expect(adsSetPath('a b')).toBeNull();
    expect(adsSetPath('')).toBeNull();
    expect(adsSetPath('x'.repeat(65))).toBeNull();
  });
});

describe('adsFailedMessage', () => {
  it('says what each failed ads login means and what to do', () => {
    expect(adsFailedMessage('no_ad_accounts', undefined)).toMatch(/Meta found no ad account for that login/);
    expect(adsFailedMessage('login_cancelled', undefined)).toMatch(/cancelled/);
    expect(adsFailedMessage('state_expired', undefined)).toMatch(/expired/);
    expect(adsFailedMessage('meta_error', undefined)).toMatch(/Meta did not complete the login/);
  });

  it('has a plain fallback that never says something was connected', () => {
    expect(adsFailedMessage('something_new', undefined)).toBe('The Meta login did not finish. No ad account was connected. Start again with Connect ad account.');
    expect(adsFailedMessage(null, 'invalid_state')).toMatch(/not valid or was already used/);
  });
});

describe('adAccountProblem', () => {
  it('says the server cannot connect ad accounts yet when starting answers 404 or 405', () => {
    expect(adAccountProblem(new ApiError(404, { code: 'NOT_FOUND', message: 'Not Found' }), 'start').message).toBe('This server cannot connect ad accounts yet. Nothing was changed.');
    expect(adAccountProblem(new ApiError(405), 'start').message).toBe('This server cannot connect ad accounts yet. Nothing was changed.');
  });

  it('after the start, a 404 means the login or the ad account is gone', () => {
    expect(adAccountProblem(new ApiError(404, { code: 'NOT_FOUND', message: 'Not Found' }), 'other').message).toBe('This Meta login or ad account is no longer available. Nothing was changed. Reload the page and start again.');
  });

  it('explains a login that can no longer bind, or an ad account it did not offer', () => {
    expect(adAccountProblem(new ApiError(409, { code: 'CONNECT_SESSION_CLOSED', message: 'x' }), 'other').message).toMatch(/was used or it expired/);
    expect(adAccountProblem(new ApiError(409, { code: 'ACCOUNT_NOT_OFFERED', message: 'x' }), 'other').message).toMatch(/was not in this Meta login/);
  });

  it('keeps the reference of the request for the team', () => {
    const p = adAccountProblem(new ApiError(503, { code: 'DEPENDENCY_UNAVAILABLE', message: 'Meta did not answer; try again.', request_id: 'req-1' }), 'other');
    expect(p.message).toBe('Meta did not answer; try again. Nothing was changed. Try again in a moment.');
    expect(p.reference).toBe('req-1');
  });

  it('shows a refusal as a permission answer', () => {
    expect(adAccountProblem(new ApiError(403, { code: 'FORBIDDEN', message: 'x' }), 'start').message).toMatch(/Your role cannot do this/);
  });
});

describe('money and Meta status', () => {
  it('turns Meta basic units into money in the account currency', () => {
    expect(moneyFromBasicUnits(123456, 'USD', 'en-US')).toBe('$1,234.56');
    expect(moneyFromBasicUnits(5000, 'JPY', 'en-US')).toBe('¥5,000');
    expect(moneyFromBasicUnits(250, 'NOPE', 'en-US')).toBe('250 NOPE');
  });

  it('says what was spent and whether there is a cap', () => {
    expect(spendText({ amount_spent: 0, spend_cap: null, currency: 'USD' }, 'en-US')).toBe('$0.00 spent · no spending cap');
    expect(spendText({ amount_spent: 1500, spend_cap: 100000, currency: 'USD' }, 'en-US')).toBe('$15.00 spent of a $1,000.00 cap');
  });

  it('writes Meta account status and disable reason as words', () => {
    expect(metaStatusText({ account_status_name: 'ACTIVE', disable_reason: 0, disable_reason_name: 'NONE' })).toBe('Active');
    expect(metaStatusText({ account_status_name: 'DISABLED', disable_reason: 3, disable_reason_name: 'RISK_PAYMENT' })).toBe('Disabled · reason: risk payment');
    expect(metaStatusText({ account_status_name: 'UNKNOWN', disable_reason: 0, disable_reason_name: 'NONE' })).toBe('Not known');
  });
});
