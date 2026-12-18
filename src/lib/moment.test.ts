import { describe, expect, it } from 'vitest';
import { fmtMoment, zoneWords } from './moment';

describe('zoneWords', () => {
  it('names the city of a time zone, and leaves one that is no city', () => {
    expect(zoneWords('America/New_York')).toBe('New York time');
    expect(zoneWords('Asia/Calcutta')).toBe('Kolkata time');
    expect(zoneWords('UTC')).toBe('UTC');
    expect(zoneWords(null)).toBe('Local time');
  });
});

describe('fmtMoment', () => {
  it('shows a wall time as it was written, in any time zone of the device', () => {
    expect(fmtMoment('2026-12-15T16:05:00', true)).toMatch(/(4:05|16:05)/);
    expect(fmtMoment('2026-12-15 16:05', true)).toContain('15');
  });
  it('leaves words that are no date as they are', () => { expect(fmtMoment('soon', true)).toBe('soon'); });
});
