import { describe, expect, it } from 'vitest';
import { buttonText, periodText, pointsOf, spanOf } from './homePeriod';

describe('Home chart period', () => {
  it('Overall has no limit and no points of its own', () => {
    expect(spanOf({ kind: 'overall', date: '2026-12-15' })).toBeUndefined();
    expect(pointsOf({ kind: 'overall', date: '2026-12-15' })).toEqual([]);
    expect(periodText({ kind: 'overall', date: '2026-12-15' })).toBe('All time');
  });

  it('a day is that one day', () => {
    expect(spanOf({ kind: 'day', date: '2026-12-15' })).toEqual({ from: '2026-12-15', to: '2026-12-15' });
    expect(pointsOf({ kind: 'day', date: '2026-12-15' })).toHaveLength(1);
  });

  it('a week runs Monday to Sunday around the date, one point a day', () => {
    // 15 Dec 2026 is a Tuesday; 20 Dec a Sunday.
    expect(spanOf({ kind: 'week', date: '2026-12-15' })).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(spanOf({ kind: 'week', date: '2026-12-20' })).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    const days = pointsOf({ kind: 'week', date: '2026-12-15' });
    expect(days).toHaveLength(7);
    expect(days[0]).toMatchObject({ from: '2026-12-14', to: '2026-12-14' });
    expect(days[6]).toMatchObject({ from: '2026-12-20', to: '2026-12-20' });
  });

  it('a month is its first to last day, one point a week cut to the month', () => {
    expect(spanOf({ kind: 'month', date: '2026-02-10' })).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    const weeks = pointsOf({ kind: 'month', date: '2026-12-15' });
    expect(weeks[0]).toMatchObject({ from: '2026-12-01', to: '2026-12-06' });
    expect(weeks[1]).toMatchObject({ from: '2026-12-07', to: '2026-12-13' });
    expect(weeks.at(-1)).toMatchObject({ from: '2026-12-28', to: '2026-12-31' });
    expect(weeks).toHaveLength(5);
  });

  it('words the period short on the button', () => {
    expect(buttonText({ kind: 'overall', date: '2026-12-15' })).toBe('Overall');
    expect(buttonText({ kind: 'day', date: '2026-12-15' })).toBe('15 Dec');
    expect(buttonText({ kind: 'week', date: '2026-12-15' })).toBe('14–20 Dec');
    expect(buttonText({ kind: 'week', date: '2026-12-30' })).toBe('28 Dec–3 Jan');
    expect(buttonText({ kind: 'month', date: '2026-12-15' })).toBe('Dec 2026');
  });
});
