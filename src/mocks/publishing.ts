/**
 * Helpers of the simulated publishing (mocks/api.ts), kept apart so they can be tested alone.
 * Simulation and development only.
 */

export type ZonedResult =
  | { utc: string }
  | { problem: 'AMBIGUOUS_LOCAL_TIME'; candidates: string[] }
  | { problem: 'NONEXISTENT_LOCAL_TIME' | 'UNKNOWN_TIME_ZONE' | 'INVALID_LOCAL_TIME' };

/**
 * The moment a wall-clock time ("2026-12-10T09:30:00", no offset) is in an IANA time zone. A time
 * that happens twice when the clocks go back, or never when they go forward, is refused, as the
 * real API refuses it (422 SCHEDULE_TIME_INVALID).
 */
export function zonedToUtc(local: string, timeZone: string): ZonedResult {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?$/.exec(local);
  if (!m) return { problem: 'INVALID_LOCAL_TIME' };
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return { problem: 'UNKNOWN_TIME_ZONE' };
  }
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? '0'].map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  const wallOf = (t: number): number => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  };
  const day = 86_400_000;
  const offsets = new Set([wallOf(wall - day) - (wall - day), wallOf(wall + day) - (wall + day)]);
  const moments = [...offsets].map((o) => wall - o).filter((t) => wallOf(t) === wall).sort((a, b) => a - b);
  if (moments.length === 0) return { problem: 'NONEXISTENT_LOCAL_TIME' };
  if (moments.length > 1) return { problem: 'AMBIGUOUS_LOCAL_TIME', candidates: moments.map((t) => new Date(t).toISOString()) };
  return { utc: new Date(moments[0]).toISOString() };
}
