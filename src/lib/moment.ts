import { UI_LOCALE } from './utils';

/** A date and time in full, "Dec 15, 2026, 4:05 PM", and the clock it is on, "New York time". */

const FULL: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };
const HERE = new Intl.DateTimeFormat(undefined, FULL);
const AS_WRITTEN = new Intl.DateTimeFormat(undefined, { ...FULL, timeZone: 'UTC' });

/** A moment on this device's clock; with `asWritten`, a wall time ("2026-12-15T16:05") shown as it is, whatever the device's zone. */
export function fmtMoment(at: string, asWritten = false): string {
  if (!asWritten) return HERE.format(new Date(at));
  // Browsers read almost any words as some date, so only a written-out date and time is read as one.
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(at)) return at;
  const wall = new Date(`${at.replace(' ', 'T').slice(0, 16)}:00Z`);
  return Number.isNaN(wall.getTime()) ? at : AS_WRITTEN.format(wall);
}

/** This device's time zone (an IANA name). */
export const deviceZone = (): string => new Intl.DateTimeFormat(UI_LOCALE).resolvedOptions().timeZone;

/** Names some browsers still use for a city that is called something else now. */
const NOW_CALLED: Record<string, string> = { Calcutta: 'Kolkata', Saigon: 'Ho Chi Minh', Katmandu: 'Kathmandu', Rangoon: 'Yangon' };

/** "America/New_York" as "New York time"; a zone that is no city ("UTC") stays as it is. `t` (from useT) puts it in the chosen language; without it the words are English. */
export function zoneWords(zone: string | null | undefined, t?: (text: string, vars?: Record<string, string | number>) => string): string {
  if (!zone) return t ? t('Local time') : 'Local time';
  if (!zone.includes('/') || zone.startsWith('Etc/')) return zone.replace('Etc/', '');
  const city = (zone.split('/').at(-1) ?? zone).replace(/_/g, ' ');
  const named = NOW_CALLED[city] ?? city;
  return t ? t('{city} time', { city: named }) : `${named} time`;
}
