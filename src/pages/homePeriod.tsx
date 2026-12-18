import { useState, type ReactElement } from 'react';
import { VStack } from '@astryxdesign/core/Layout';
import { Seg } from '@/components/ui/Misc';
import { Text } from '@/components/ui/Text';
import { Popover } from '@astryxdesign/core/Popover';
import { Calendar } from '@astryxdesign/core/Calendar';
import { Button } from '@/components/ui/Button';
import { useLang, useT } from '@/context/LanguageContext';
import { translate, type Language } from '@/i18n/translate';

/**
 * The time a Home chart covers (Praneeth, 15 Dec 2026): everything (the default when the page
 * opens), or one day, one week (Monday to Sunday) or one month around a chosen date.
 */
export type PeriodKind = 'overall' | 'day' | 'week' | 'month';
export interface Period { kind: PeriodKind; date: string }
/** First and last day (YYYY-MM-DD), both included. */
export interface Span { from: string; to: string }

const pad = (v: number): string => String(v).padStart(2, '0');
const iso = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** A YYYY-MM-DD day as a local date at midday, so no time zone moves it to another day. */
const dateOf = (day: string): Date => new Date(`${day}T12:00:00`);
const addDays = (d: Date, n: number): Date => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
/** The date format of each language: en-GB for English (15 Dec), es-US for Spanish (15 dic). */
const LOCALE: Record<Language, string> = { en: 'en-GB', es: 'es-US' };
const short = (d: Date, lang: Language = 'en'): string => d.toLocaleDateString(LOCALE[lang], { day: 'numeric', month: 'short' });

export const todayIso = (): string => iso(new Date());

/** The days a period covers; none for Overall, which has no limit. */
export function spanOf(p: Period): Span | undefined {
  const d = dateOf(p.date);
  if (p.kind === 'day') return { from: p.date, to: p.date };
  if (p.kind === 'week') {
    const monday = addDays(d, -((d.getDay() + 6) % 7));
    return { from: iso(monday), to: iso(addDays(monday, 6)) };
  }
  if (p.kind === 'month') {
    return { from: iso(new Date(d.getFullYear(), d.getMonth(), 1, 12)), to: iso(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12)) };
  }
  return undefined;
}

/** The period in words, for the line beside the picker: "15 Dec 2026", "14 Dec to 20 Dec 2026", "December 2026". */
export function periodText(p: Period, lang: Language = 'en'): string {
  const s = spanOf(p);
  if (!s) return translate(lang, 'All time');
  if (p.kind === 'month') return dateOf(s.from).toLocaleDateString(LOCALE[lang], { month: 'long', year: 'numeric' });
  if (p.kind === 'week') return translate(lang, '{from} to {to} {year}', { from: short(dateOf(s.from), lang), to: short(dateOf(s.to), lang), year: dateOf(s.to).getFullYear() });
  return dateOf(s.from).toLocaleDateString(LOCALE[lang], { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * The points of a line chart inside a period, oldest first: each day of a week, each week
 * (from Monday, cut to the month) of a month, the one day of a day. Overall gives none,
 * so the chart keeps its own default points.
 */
export function pointsOf(p: Period, lang: Language = 'en'): (Span & { label: string })[] {
  const s = spanOf(p);
  if (!s) return [];
  if (p.kind === 'day') return [{ ...s, label: short(dateOf(s.from), lang) }];
  if (p.kind === 'week') {
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(dateOf(s.from), i);
      return { from: iso(d), to: iso(d), label: d.toLocaleDateString(LOCALE[lang], { weekday: 'short', day: 'numeric' }) };
    });
  }
  const out: (Span & { label: string })[] = [];
  let at = dateOf(s.from);
  const end = dateOf(s.to);
  while (at <= end) {
    const sunday = addDays(at, 6 - ((at.getDay() + 6) % 7));
    const to = sunday < end ? sunday : end;
    out.push({ from: iso(at), to: iso(to), label: short(at, lang) });
    at = addDays(to, 1);
  }
  return out;
}

/** A chart's period, starting on Overall each time the page opens. */
export function usePeriod(): [Period, (p: Period) => void] {
  return useState<Period>(() => ({ kind: 'overall', date: todayIso() }));
}

/** A YYYY-MM-DD day as Astryx's Calendar types it. */
type IsoDay = `${number}${number}${number}${number}-${number}${number}-${number}${number}`;

const OPTIONS: { id: PeriodKind; label: string }[] = [
  { id: 'overall', label: 'Overall' },
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
];

/** The period on the button, short so the heading row stays on one line: "Overall", "15 Dec", "14–20 Dec", "Dec 2026". */
export function buttonText(p: Period, lang: Language = 'en'): string {
  const s = spanOf(p);
  if (!s) return translate(lang, 'Overall');
  const from = dateOf(s.from);
  const to = dateOf(s.to);
  if (p.kind === 'day') return short(from, lang);
  if (p.kind === 'week') {
    return from.getMonth() === to.getMonth() ? `${from.getDate()}–${short(to, lang)}` : `${short(from, lang)}–${short(to, lang)}`;
  }
  return from.toLocaleDateString(LOCALE[lang], { month: 'short', year: 'numeric' });
}

/**
 * The period of a Home chart: one button in the heading row, between the download icon and the
 * view switch, that stays where it is (Praneeth, 15 Dec 2026). It opens one panel holding both
 * choices: Overall, Day, Week or Month, and under them the calendar to pick which day, week or
 * month. Picking Overall or a date closes the panel; nothing is ever added under the heading.
 */
export function PeriodSelect({ value, onChange }: { value: Period; onChange: (p: Period) => void }): ReactElement {
  const [open, setOpen] = useState(false);
  const t = useT();
  const lang = useLang();
  return (
    <Popover label={t('Period')} isOpen={open} onOpenChange={setOpen} placement="below" alignment="end" padding={4}
      content={(
        <VStack gap={3}>
          <Seg label={t('Period')} value={value.kind} options={OPTIONS.map((o) => ({ ...o, label: t(o.label) }))}
            onChange={(kind) => { onChange({ ...value, kind }); if (kind === 'overall') setOpen(false); }} />
          {value.kind !== 'overall' && (
            <>
              <Calendar mode="single" weekStartsOn="mon" value={value.date as IsoDay}
                onChange={(d: unknown) => { if (typeof d === 'string') { onChange({ ...value, date: d }); setOpen(false); } }} />
              <Text type="supporting" color="secondary">{periodText(value, lang)}</Text>
            </>
          )}
        </VStack>
      )}>
      <Button variant="secondary" size="sm" endIcon="chev" aria-label={t('Period: {period}', { period: periodText(value, lang) })}>{buttonText(value, lang)}</Button>
    </Popover>
  );
}
