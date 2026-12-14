import { describe, expect, it } from 'vitest';
import {
  addDays, dayChips, fmtTime, longDay, minutesOf, monthCells, movedAt, periodTitle, shortTime, slotMinute, stepCursor,
  toneOf, VISIBLE_STATES, weekColumns, weekDays,
} from './calendarGrid';

describe('the Publications calendar grid (3 Dec 2026 prototype)', () => {
  it('lays a month out in whole Sunday-to-Saturday weeks', () => {
    const cells = monthCells('2026-12-17');
    expect(cells[0]).toBe('2026-11-29');
    expect(cells).toHaveLength(35);
    expect(cells.at(-1)).toBe('2027-01-02');
    // February 2026 starts on a Sunday and fills exactly four weeks.
    expect(monthCells('2026-02-10')).toHaveLength(28);
  });

  it('gives the week of a day, Sunday first, and steps by month or week', () => {
    expect(weekDays('2026-12-03')).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
    expect(stepCursor('month', '2026-12-17', 1)).toBe('2027-01-01');
    expect(stepCursor('month', '2026-12-17', -1)).toBe('2026-11-01');
    expect(stepCursor('week', '2026-12-03', 1)).toBe('2026-12-10');
    expect(stepCursor('day', '2026-12-31', 1)).toBe('2027-01-01');
    expect(stepCursor('day', '2026-12-01', -1)).toBe('2026-11-30');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('names the period and the day as the prototype does', () => {
    expect(periodTitle('month', '2026-12-03')).toBe('December 2026');
    expect(periodTitle('week', '2026-12-03')).toBe('Nov 29 – Dec 5, 2026');
    expect(periodTitle('week', '2026-12-09')).toBe('Dec 6 – 12, 2026');
    expect(periodTitle('day', '2026-12-03')).toBe('Thursday, Dec 3, 2026');
    expect(longDay('2026-12-03')).toBe('Thursday, Dec 3');
  });

  it('reads and writes times', () => {
    expect(minutesOf('2026-12-03T14:20')).toBe(860);
    expect(fmtTime(540)).toBe('9:00 AM');
    expect(fmtTime(1230)).toBe('8:30 PM');
    expect(shortTime(540)).toBe('9a');
    expect(shortTime(810)).toBe('1:30p');
    expect(shortTime(0)).toBe('12a');
    expect(movedAt('2026-11-14T12:30', '2026-12-08')).toBe('2026-12-08T12:30');
    expect(movedAt('2026-11-14T12:30', '2026-12-08', 600)).toBe('2026-12-08T10:00');
  });

  it('rounds a click in the week grid to the half hour, inside 6 AM to 10 PM', () => {
    expect(slotMinute(0)).toBe(360);
    expect(slotMinute(48 * 3 + 20)).toBe(9 * 60 + 30);
    expect(slotMinute(-50)).toBe(360);
    expect(slotMinute(48 * 30)).toBe(22 * 60 - 30);
  });

  it('colours the ten post states with the four prototype colours, and hides cancelled ones', () => {
    expect(toneOf('SCHEDULED')).toBe('scheduled');
    expect(toneOf('QUEUED')).toBe('scheduled');
    expect(toneOf('PROCESSING')).toBe('scheduled');
    expect(toneOf('PUBLISHED')).toBe('published');
    for (const s of ['PARTIAL', 'UNKNOWN', 'MANUAL', 'BLOCKED'] as const) expect(toneOf(s)).toBe('attention');
    expect(toneOf('FAILED')).toBe('failed');
    expect(toneOf('CANCELLED')).toBeNull();
    expect(VISIBLE_STATES).not.toContain('CANCELLED');
    expect(VISIBLE_STATES).toHaveLength(9);
  });

  it('shows up to 3 chips a day, else 2 and "+N more" from the day count', () => {
    const posts = ['a', 'b', 'c', 'd'];
    expect(dayChips(3, posts.slice(0, 3))).toEqual({ shown: ['a', 'b', 'c'], more: 0 });
    expect(dayChips(5, posts)).toEqual({ shown: ['a', 'b'], more: 3 });
    // The month's posts came in pages; the day count still tells how many there are.
    expect(dayChips(3, ['a'])).toEqual({ shown: ['a'], more: 2 });
  });

  it('puts posts at the same time side by side in the week grid', () => {
    const at = (id: string, t: string) => ({ id, publish_at: `2026-12-03T${t}` });
    const cols = weekColumns([at('a', '09:00'), at('b', '09:00'), at('c', '11:00')]);
    expect(cols.get('a')).toEqual({ index: 0, of: 2 });
    expect(cols.get('b')).toEqual({ index: 1, of: 2 });
    expect(cols.get('c')).toEqual({ index: 0, of: 1 });
  });
});
