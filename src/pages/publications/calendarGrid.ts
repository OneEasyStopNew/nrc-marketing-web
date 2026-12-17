import { PublicationState } from '@/api/workspace';
import { plainTx, type Tx } from '@/pages/create/tx';

/**
 * The Publications calendar (3 Dec 2026, "Publications calendar · day panel" prototype): a month or
 * a week with the posts inside the days. Days are YYYY-MM-DD strings and times are each post's own
 * wall time ("2026-11-12T09:00" in its time zone), so nothing is converted between zones.
 */

export type CalendarMode = 'month' | 'week' | 'day';
/** The four colours of the prototype. Status is always shown as a word as well. */
export type Tone = 'scheduled' | 'published' | 'attention' | 'failed';

const TONE: Record<PublicationState, Tone | null> = {
  SCHEDULED: 'scheduled', QUEUED: 'scheduled', PROCESSING: 'scheduled',
  PUBLISHED: 'published',
  PARTIAL: 'attention', UNKNOWN: 'attention', MANUAL: 'attention', BLOCKED: 'attention',
  FAILED: 'failed',
  CANCELLED: null,
};
/** A post's colour; cancelled posts are not on the calendar. */
export const toneOf = (s: PublicationState): Tone | null => TONE[s];
/** Every state the calendar shows (all but cancelled), sent as the search's state filter. */
export const VISIBLE_STATES: PublicationState[] = PublicationState.options.filter((s) => TONE[s] !== null);

export const TONE_WORD: Record<Tone, string> = { scheduled: 'Scheduled', published: 'Published', attention: 'Needs attention', failed: 'Failed' };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const WEEKDAY_SHORT = WEEKDAYS.map((d) => d.slice(0, 3));
/** The three-letter weekdays in the chosen language ("dom", "lun", ...). */
export const weekdayShort = (t: Tx = plainTx): string[] => WEEKDAYS.map((d) => t(d).slice(0, 3));

const parts = (day: string) => day.split('-').map(Number) as [number, number, number];
const utc = (day: string) => { const [y, m, d] = parts(day); return new Date(Date.UTC(y, m - 1, d)); };
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (day: string, n: number): string => { const d = utc(day); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const weekdayOf = (day: string): number => utc(day).getUTCDay();
const monthShort = (m: number, t: Tx) => t(MONTHS[m - 1]).slice(0, 3);
const short = (day: string, t: Tx) => t('{month} {day}', { month: monthShort(parts(day)[1], t), day: parts(day)[2] });

/** The days of the month grid: whole weeks, Sunday first. */
export function monthCells(cursor: string): string[] {
  const [y, m] = parts(cursor);
  const first = `${y}-${String(m).padStart(2, '0')}-01`;
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = weekdayOf(first);
  const rows = Math.ceil((lead + length) / 7);
  return Array.from({ length: rows * 7 }, (_, i) => addDays(first, i - lead));
}

export const weekDays = (cursor: string): string[] => Array.from({ length: 7 }, (_, i) => addDays(cursor, i - weekdayOf(cursor)));

/** The previous or next month (its first day) or week. */
export function stepCursor(mode: CalendarMode, cursor: string, n: number): string {
  if (mode === 'day') return addDays(cursor, n);
  if (mode === 'week') return addDays(cursor, 7 * n);
  const [y, m] = parts(cursor);
  return iso(new Date(Date.UTC(y, m - 1 + n, 1)));
}

export function periodTitle(mode: CalendarMode, cursor: string, t: Tx = plainTx): string {
  const [y, m] = parts(cursor);
  if (mode === 'month') return t('{month} {year}', { month: t(MONTHS[m - 1]), year: y });
  if (mode === 'day') return t('{date}, {year}', { date: longDay(cursor, t), year: y });
  const days = weekDays(cursor);
  const a = days[0];
  const b = days[6];
  return parts(a)[1] === parts(b)[1]
    ? t('{month} {from} – {to}, {year}', { month: monthShort(parts(a)[1], t), from: parts(a)[2], to: parts(b)[2], year: parts(b)[0] })
    : t('{from} – {to}, {year}', { from: short(a, t), to: short(b, t), year: parts(b)[0] });
}

/** "Thursday, Dec 3". */
export const longDay = (day: string, t: Tx = plainTx): string => `${t(WEEKDAYS[weekdayOf(day)])}, ${short(day, t)}`;
export const sameMonth = (a: string, b: string): boolean => a.slice(0, 7) === b.slice(0, 7);

/** Minutes after midnight of a wall time. */
export const minutesOf = (publishAt: string): number => Number(publishAt.slice(11, 13)) * 60 + Number(publishAt.slice(14, 16));
const hour12 = (min: number) => ((Math.floor(min / 60) + 11) % 12) + 1;
const mm = (min: number) => String(min % 60).padStart(2, '0');
/** "9:00 AM". */
export const fmtTime = (min: number, t: Tx = plainTx): string => `${hour12(min)}:${mm(min)} ${t(min < 720 ? 'AM' : 'PM')}`;
/** "9a", "1:30p": the time on a month chip. */
export const shortTime = (min: number): string => `${hour12(min)}${min % 60 ? `:${mm(min)}` : ''}${min < 720 ? 'a' : 'p'}`;
/** The wall time moved to another day, keeping its time unless a new one is given. */
export const movedAt = (publishAt: string, day: string, min?: number): string =>
  `${day}T${min == null ? publishAt.slice(11, 16) : `${String(Math.floor(min / 60)).padStart(2, '0')}:${mm(min)}`}`;

/** The week grid: 6 AM to 10 PM, 48px an hour. */
export const FIRST_HOUR = 6;
export const LAST_HOUR = 22;
export const HOUR_PX = 48;
/** The time at a height in a week column, rounded to the half hour and kept inside the grid. */
export function slotMinute(y: number): number {
  const raw = FIRST_HOUR * 60 + (y / HOUR_PX) * 60;
  return Math.max(FIRST_HOUR * 60, Math.min(LAST_HOUR * 60 - 30, Math.round(raw / 30) * 30));
}

/**
 * The chips of a month day: up to 3, else 2 and "+N more". `count` is the day's real count
 * (by_day), since the month's posts are read in pages and a busy month may not have them all.
 */
export function dayChips<T>(count: number, posts: readonly T[]): { shown: T[]; more: number } {
  const shown = count > 3 ? posts.slice(0, 2) : posts.slice(0, 3);
  return { shown, more: Math.max(0, count - shown.length) };
}

/** Posts at the same time in a week column sit side by side. */
export function weekColumns(posts: readonly { id: string; publish_at: string }[]): Map<string, { index: number; of: number }> {
  const groups = new Map<number, string[]>();
  for (const p of posts) {
    const k = minutesOf(p.publish_at);
    groups.set(k, [...(groups.get(k) ?? []), p.id]);
  }
  const out = new Map<string, { index: number; of: number }>();
  for (const ids of groups.values()) ids.forEach((id, index) => out.set(id, { index, of: ids.length }));
  return out;
}

/** A short zone name for a day ("EST", "CST", "GMT+5:30"), or the zone itself if the browser cannot name it. */
export function zoneLabel(timeZone: string, day: string): string {
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' }).formatToParts(new Date(`${day}T12:00:00Z`))
      .find((p) => p.type === 'timeZoneName')?.value;
    return name ?? timeZone;
  } catch {
    return timeZone;
  }
}
