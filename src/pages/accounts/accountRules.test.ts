import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/errors';
import { accountProblem, failedMessage, loginTarget, pickedSelections, returnedMessage } from './accountRules';

describe('loginTarget', () => {
  it('accepts a Meta address over https', () => {
    expect(loginTarget('https://www.facebook.com/v26.0/dialog/oauth?client_id=1', 'https://app.test')).toBe('https://www.facebook.com/v26.0/dialog/oauth?client_id=1');
  });
  it('accepts an address of this app (the simulation sends the browser back to it)', () => {
    expect(loginTarget('http://localhost:5173/marketing/integrations?meta_connection=x', 'http://localhost:5173')).toContain('/marketing/integrations');
  });
  it('refuses plain http elsewhere, other schemes, and anything that is not an address', () => {
    expect(loginTarget('http://evil.test/x', 'https://app.test')).toBeNull();
    expect(loginTarget('javascript:alert(1)', 'https://app.test')).toBeNull();
    expect(loginTarget('/relative', 'https://app.test')).toBeNull();
    expect(loginTarget('', 'https://app.test')).toBeNull();
  });
});

describe('failedMessage', () => {
  it.each([
    ['login_cancelled', /cancelled/i],
    ['state_expired', /expired/i],
    ['meta_error', /did not complete/i],
    ['no_pages', /no Facebook Pages/i],
    ['account_not_offered', /did not include/i],
    ['account_disconnected', /disconnected/i],
    ['account_limit_reached', /limit/i],
  ])('explains %s and says nothing was connected', (code, words) => {
    const m = failedMessage(code, undefined);
    expect(m).toMatch(words);
    expect(m).toMatch(/nothing (was connected|changed|was reconnected)/i);
  });
  it('explains an invalid or used login link, which the backend sends without a connection', () => {
    expect(failedMessage(null, 'invalid_state')).toMatch(/not valid|already used/);
  });
  it('has a plain fallback', () => {
    expect(failedMessage(null, undefined)).toMatch(/did not finish/);
    expect(failedMessage('something_new', undefined)).toMatch(/did not finish/);
  });
  it('names the network the login was with; YouTube logs in with Google', () => {
    expect(failedMessage('login_cancelled', undefined, 'threads')).toMatch(/^The Threads login was cancelled/);
    expect(failedMessage('login_cancelled', undefined, 'youtube')).toMatch(/^The Google login was cancelled/);
    expect(failedMessage(null, undefined, 'linkedin')).toMatch(/^The LinkedIn login did not finish/);
    expect(failedMessage(null, 'invalid_state', 'tiktok')).toMatch(/^The TikTok login link/);
  });
  it('explains the X login failures of API PR #97', () => {
    expect(failedMessage('account_mismatch', undefined, 'x')).toMatch(/another X account/);
    expect(failedMessage('no_refresh_token', undefined, 'x')).toMatch(/^X did not give lasting access/);
    expect(failedMessage('x_error', undefined, 'x')).toMatch(/^X did not complete the login/);
    expect(failedMessage('state_expired', undefined, 'x')).toMatch(/^The X login took too long/);
  });
  it('explains a TikTok login made as another creator', () => {
    expect(failedMessage('account_mismatch', undefined, 'tiktok')).toMatch(/another TikTok account.*Nothing was reconnected/);
  });
  it('points to the button the page has: Connect an account', () => {
    expect(failedMessage('login_cancelled', undefined)).toMatch(/Connect an account/);
    expect(failedMessage('login_cancelled', undefined)).not.toMatch(/Connect a Page/);
  });
  it('has no exclamation marks or apologies', () => {
    for (const c of ['login_cancelled', 'state_expired', 'meta_error', 'no_pages', 'account_not_offered', 'account_disconnected', 'account_limit_reached', null]) {
      expect(failedMessage(c, 'invalid_state')).not.toMatch(/!|sorry|apolog/i);
    }
  });
});

describe('returnedMessage', () => {
  it('says what a reconnect did', () => {
    expect(returnedMessage('reconnected')).toMatch(/reconnected/i);
  });
});

describe('accountProblem', () => {
  it('shows the API message with its request id', () => {
    const e = new ApiError(409, { code: 'CONNECT_SESSION_CLOSED', message: 'This Meta login can no longer bind accounts; start a new one.', request_id: 'req-1' });
    expect(accountProblem(e)).toEqual({ message: 'This Meta login can no longer bind accounts; start a new one.', reference: 'req-1' });
  });
  it('shows a 403 as a permission answer', () => {
    const e = new ApiError(403, { code: 'FORBIDDEN', message: 'Your role does not allow this here.', request_id: 'req-2' });
    expect(accountProblem(e)).toEqual({ message: 'Your role cannot do this. Ask an administrator who manages members.', reference: 'req-2' });
  });
  it('says Meta is not set up for a 501', () => {
    const e = new ApiError(501, { code: 'NOT_IMPLEMENTED', message: 'Connecting Meta accounts is not configured here yet.', request_id: 'req-3' });
    expect(accountProblem(e).message).toMatch(/not configured here yet\. Nothing was changed/);
  });
  it('names the network that is not set up: X waits for platform access (NRC-71)', () => {
    const e = new ApiError(501, { code: 'NOT_IMPLEMENTED', message: 'Connecting X accounts is not configured here yet (waiting for platform access).', request_id: 'req-5' });
    expect(accountProblem(e, undefined, 'x').message).toBe('Connecting X accounts is not configured here yet (waiting for platform access). Nothing was changed. Ask the team to finish setting up the X app.');
  });
  it('says Meta did not answer for a 503', () => {
    const e = new ApiError(503, { code: 'META_UNAVAILABLE', message: 'Meta did not answer.', request_id: 'req-4' });
    expect(accountProblem(e).message).toMatch(/Meta did not answer\..*Try again/);
  });
  it('has a plain message for anything that is not an API error', () => {
    expect(accountProblem(new Error('x'))).toEqual({ message: 'That did not work and nothing was changed. Try again.', reference: undefined });
  });
});

describe('pickedSelections', () => {
  const c = (id: string, channel: 'facebook' | 'instagram', extra = {}) => ({ channel, provider_account_id: id, name: id, handle: null, page_id: id, can_publish: true, missing_permissions: [], already_connected: false, ...extra });
  it('sends only the picked accounts, with the channel and provider id', () => {
    const all = [c('1', 'facebook'), c('2', 'instagram'), c('3', 'facebook')];
    expect(pickedSelections(all, new Set(['2', '3']))).toEqual([{ channel: 'instagram', provider_account_id: '2' }, { channel: 'facebook', provider_account_id: '3' }]);
  });
  it('never sends one that is already connected', () => {
    expect(pickedSelections([c('1', 'facebook', { already_connected: true })], new Set(['1']))).toEqual([]);
  });
});
