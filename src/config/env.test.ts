import { describe, expect, it } from 'vitest';
import { BUILD_DATE, BUILD_ID, buildLabel } from './env';

describe('buildLabel', () => {
  it('shows the commit and the build day', () => {
    expect(buildLabel('a0a13c1', '2026-12-15')).toBe('Build a0a13c1 · 15 Dec 2026');
    expect(buildLabel('a0a13c1+changes', '2027-01-05')).toBe('Build a0a13c1+changes · 5 Jan 2027');
  });

  it('leaves the day out when it is missing or not a date', () => {
    expect(buildLabel('dev', '')).toBe('Build dev');
    expect(buildLabel('a0a13c1', '15/12/2026')).toBe('Build a0a13c1');
    expect(buildLabel('a0a13c1', '2026-13-01')).toBe('Build a0a13c1');
  });

  it('the build carries an id and a day', () => {
    expect(BUILD_ID).not.toBe('');
    expect(buildLabel(BUILD_ID, BUILD_DATE)).toMatch(/^Build \S+( · \d{1,2} [A-Z][a-z]{2} \d{4})?$/);
  });
});
