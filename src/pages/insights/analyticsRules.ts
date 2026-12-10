import type * as S from '@/api/schemas.gen';
import { fmtUsd } from '@/api/usage';
import { plainTx, type Tx } from '@/pages/create/tx';

/** Pure rules for the Dashboards page (GET /analytics/generation, /validation and /social). */

const DAY_MS = 24 * 60 * 60 * 1000;

/** YYYY-MM-DD of an instant, in the given IANA time zone. */
export function localDay(at: Date, timeZone: string): string {
  // en-CA writes dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** The window the page opens with: the last 30 days, today included, in the viewer's own days. */
export function defaultWindow(now: Date, timeZone: string): { from_date: string; to_date: string } {
  const to = localDay(now, timeZone);
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - 29 * DAY_MS).toISOString().slice(0, 10);
  return { from_date: from, to_date: to };
}

/** The viewer's IANA time zone; the API never guesses it. */
export const viewerTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export const rateText = (r: number | null, t: Tx = plainTx): string => (r == null ? t('Not available') : `${Math.round(r * 100)}%`);

export function durationText(ms: number | null, t: Tx = plainTx): string {
  if (ms == null) return t('Not available');
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

export const SOURCE_WORD: Record<S.AnalyticsSource, string> = {
  jobs: 'Image jobs', credit_reservations: 'Credits', assets: 'Images', validation_runs: 'Validation checks',
  approvals: 'Approvals', publications: 'Publications', social_insights: 'Network figures', usage_ledger: 'Spend',
};

type Source = S.LiveSource | S.UnavailableSource;

/** One line per source: how current it is and whether the figures can still change, or why it is missing. */
export function sourceText(s: Source, when: (iso: string) => string, t: Tx = plainTx): string {
  const name = t(SOURCE_WORD[s.source]);
  // status has a default in the contract, so it may be missing: an unavailable source is the one with a reason.
  if ('reason' in s) return t('{name}: not available. {message}', { name, message: s.message });
  const tail = s.complete
    ? t('Final for these dates.')
    : s.unsettled_records > 0
      ? t('{n} still running, so these figures can change.', { n: s.unsettled_records })
      : t('These dates are not over yet, so these figures can change.');
  return t('{name}: read {when}. {tail}', { name, when: when(s.as_of), tail });
}

/** Spend split the way the ledger keeps it: an estimate is never shown as a stated cost. */
export function spendParts(s: Pick<S.GenerationSpend, 'provider_reported_usd' | 'estimate_only_usd' | 'reserved_usd'>): { stated: string; estimate: string; reserved: string | null } {
  return {
    stated: fmtUsd(s.provider_reported_usd),
    estimate: fmtUsd(s.estimate_only_usd),
    reserved: Number(s.reserved_usd) > 0 ? fmtUsd(s.reserved_usd) : null,
  };
}
