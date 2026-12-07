import { describe, expect, it } from 'vitest';
import { HOME_PATH, safeReturnTo } from './returnTo';

describe('safeReturnTo', () => {
  it('keeps application paths', () => {
    expect(safeReturnTo('/marketing')).toBe('/marketing');
    expect(safeReturnTo('/marketing/create')).toBe('/marketing/create');
    expect(safeReturnTo('/marketing/validation/run-1/')).toBe('/marketing/validation/run-1');
  });

  it('drops the query string and hash', () => {
    expect(safeReturnTo('/marketing/create?prompt=secret#access_token=x')).toBe('/marketing/create');
  });

  describe('the outcome of a Meta login (NRC-13)', () => {
    const CID = 'c3f1a9e2-4b7d-4e6a-8c5d-1f2e3a4b5c60';
    const ok = `/marketing/integrations?meta_connection=${CID}&meta_connect=select_accounts`;
    it('keeps the connection id and outcome on the accounts page, so a sign-in in between does not lose them', () => {
      expect(safeReturnTo(ok)).toBe(ok);
      expect(safeReturnTo('/marketing/integrations?meta_connect=failed&reason=invalid_state')).toBe('/marketing/integrations?meta_connect=failed&reason=invalid_state');
    });
    it("sends the backend's own /accounts landing to the accounts page", () => {
      expect(safeReturnTo('/accounts?meta_connect=failed&reason=invalid_state')).toBe('/marketing/integrations?meta_connect=failed&reason=invalid_state');
    });
    it('keeps nothing else from the query, and nothing on other pages', () => {
      expect(safeReturnTo(`${ok}&token=x&code=y`)).toBe(ok);
      expect(safeReturnTo('/marketing/integrations?foo=bar')).toBe('/marketing/integrations');
      expect(safeReturnTo('/marketing/integrations?meta_connect=hacked')).toBe('/marketing/integrations');
      expect(safeReturnTo(`/marketing/create?meta_connection=${CID}&meta_connect=select_accounts`)).toBe('/marketing/create');
      expect(safeReturnTo('/accounts')).toBe(HOME_PATH);
    });

    it('keeps the outcome of the ads login on the Ads page of the social set it was started for (NRC-51)', () => {
      const set = '0e4c2a18-7d6b-4f3e-9a8c-5b1d2e3f4a6b';
      expect(safeReturnTo(`/marketing/ads/sets/${set}?meta_connection=${CID}&meta_connect=select_accounts&token=x`))
        .toBe(`/marketing/ads/sets/${set}?meta_connection=${CID}&meta_connect=select_accounts`);
      expect(safeReturnTo(`/marketing/ads/sets/${set}?meta_connect=failed&reason=invalid_state`)).toBe(`/marketing/ads/sets/${set}?meta_connect=failed&reason=invalid_state`);
      // Only the set page itself: not the list, a campaign, or a set id with odd characters.
      expect(safeReturnTo(`/marketing/ads?meta_connection=${CID}&meta_connect=select_accounts`)).toBe('/marketing/ads');
      expect(safeReturnTo(`/marketing/ads/campaigns/x?meta_connection=${CID}&meta_connect=select_accounts`)).toBe('/marketing/ads/campaigns/x');
      expect(safeReturnTo(`/marketing/ads/sets/a.b?meta_connection=${CID}&meta_connect=select_accounts`)).toBe('/marketing/ads/sets/a.b');
    });
  });

  it.each([
    ['absolute URL', 'https://evil.example/marketing'],
    ['protocol-relative', '//evil.example/marketing'],
    ['backslash trick', '/\\evil.example'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['relative path', 'marketing'],
    ['path outside the app', '/admin'],
    ['prefix look-alike', '/marketingevil'],
    ['auth callback', '/auth/callback'],
    ['traversal out of the app', '/marketing/../admin'],
    ['empty', ''],
    ['not a string', { path: '/marketing' }],
    ['undefined', undefined],
  ])('rejects %s', (_, raw) => {
    expect(safeReturnTo(raw)).toBe(HOME_PATH);
  });
});
