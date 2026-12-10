// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dismissWeek, dismissedWeek, isoWeek } from './reviewReminder';

const at = (y: number, m: number, d: number): number => new Date(y, m - 1, d, 12).getTime();

describe('isoWeek', () => {
  it('starts weeks on Monday', () => {
    expect(isoWeek(at(2026, 12, 6))).toBe('2026-W49'); // Sunday
    expect(isoWeek(at(2026, 12, 7))).toBe('2026-W50'); // Monday
    expect(isoWeek(at(2026, 12, 13))).toBe('2026-W50'); // Sunday
  });
  it('puts the days around New Year in the week that holds the first Thursday', () => {
    expect(isoWeek(at(2027, 1, 1))).toBe('2026-W53');
    expect(isoWeek(at(2027, 1, 4))).toBe('2027-W01');
    expect(isoWeek(at(2025, 12, 29))).toBe('2026-W01');
  });
});

describe('dismissal', () => {
  afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

  it('is kept per organisation and login', () => {
    dismissWeek('tenant-1', 'user-1', '2026-W50');
    expect(dismissedWeek('tenant-1', 'user-1')).toBe('2026-W50');
    expect(dismissedWeek('tenant-1', 'user-2')).toBeNull();
    expect(dismissedWeek('tenant-2', 'user-1')).toBeNull();
  });

  it('does not throw when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => dismissWeek('t', 'u', '2026-W50')).not.toThrow();
    expect(dismissedWeek('t', 'u')).toBeNull();
  });
});
