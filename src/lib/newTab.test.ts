// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isOtherSite, leaveFor } from './newTab';

afterEach(() => { vi.restoreAllMocks(); });

const fakeTab = () => ({ closed: false, opener: {} as unknown, close: vi.fn(), location: { replace: vi.fn() } });

describe('isOtherSite', () => {
  it('tells this site from another one', () => {
    expect(isOtherSite('https://www.facebook.com/dialog/oauth', 'https://app.example.test')).toBe(true);
    expect(isOtherSite('https://app.example.test/accounts?meta_connect=failed', 'https://app.example.test')).toBe(false);
    expect(isOtherSite('not an address', 'https://app.example.test')).toBe(false);
  });
});

describe('leaveFor', () => {
  it('sends another site to the held tab, cut off from this window, and refreshes on return', () => {
    const tab = fakeTab();
    const onBack = vi.fn();
    leaveFor('https://www.facebook.com/dialog/oauth', tab as unknown as Window, onBack);
    expect(tab.location.replace).toHaveBeenCalledWith('https://www.facebook.com/dialog/oauth');
    expect(tab.opener).toBeNull();
    expect(tab.close).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('focus'));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
