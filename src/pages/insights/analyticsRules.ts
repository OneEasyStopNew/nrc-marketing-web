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

/** Why figures can still go up, in a few words: something is still running, or the dates include a day that is not over. */
export const stillCounting = (live: readonly S.LiveSource[], t: Tx = plainTx): string =>
  t(live.some((s) => !s.complete && s.unsettled_records > 0) ? 'Some are still running' : 'Includes today');

/** Spend split the way the ledger keeps it: an estimate is never shown as a stated cost. */
export function spendParts(s: Pick<S.GenerationSpend, 'provider_reported_usd' | 'estimate_only_usd' | 'reserved_usd'>): { stated: string; estimate: string; reserved: string | null } {
  return {
    stated: fmtUsd(s.provider_reported_usd),
    estimate: fmtUsd(s.estimate_only_usd),
    reserved: Number(s.reserved_usd) > 0 ? fmtUsd(s.reserved_usd) : null,
  };
}

/* ---------- Engagement (Dinesh's API PR #101, NRC-45) ---------- */

/** Why one figure of one post is missing, in plain words. A missing figure is never shown as 0. */
export const METRIC_REASON_WORD: Record<string, string> = {
  UNSUPPORTED_METRIC: 'The network does not give this figure',
  DATA_DELAYED: 'The network has not reported it yet',
  NOT_COLLECTED_YET: 'Not collected yet',
  PERMISSION_MISSING: 'The account did not allow reading figures',
  TOKEN_INVALID: 'The account needs reconnecting',
  TOKEN_UNREADABLE: 'The account needs reconnecting',
  ACCOUNT_NOT_CONNECTED: 'The account is not connected',
  THROTTLED: 'Meta limited reading for now; tried again at the next collection',
  META_ERROR: 'Meta answered with an error; tried again at the next collection',
  POST_DELETED: 'The post was deleted; figures kept from before',
  STORY_EXPIRED: 'The story ended after 24 hours; figures kept from before',
  UNSUPPORTED_FORMAT: 'Not read for this kind of post',
};
export const reasonWord = (r: string | null, t: Tx = plainTx): string => t(r ? METRIC_REASON_WORD[r] ?? 'Not available' : 'Not available');

const countFmt = new Intl.NumberFormat('en-US');

/** A figure as written: a count, or a watch time; null is "Not available", never 0. */
export function figureText(value: number | null, unit: 'count' | 'milliseconds', t: Tx = plainTx): string {
  if (value == null) return t('Not available');
  return unit === 'milliseconds' ? durationText(value, t) : countFmt.format(value);
}

/** One post's figure: its value, or "Not available" with the reason. */
export function postFigure(m: { value: number | null; unit: 'count' | 'milliseconds'; reason: string | null } | undefined, t: Tx = plainTx): { text: string; note?: string } {
  if (!m) return { text: t('Not available') };
  return m.value == null ? { text: t('Not available'), note: reasonWord(m.reason, t) } : { text: figureText(m.value, m.unit, t) };
}

/**
 * A network's total for one figure. Reach is never added up (the same person reached by two posts
 * would count twice), and a figure no post reported has no total.
 */
export function totalText(m: { additive: boolean; total: number | null; unit: 'count' | 'milliseconds'; posts_reporting: number; posts_unavailable: number }, t: Tx = plainTx): { text: string; note: string } {
  const posts = (k: number): string => t(k === 1 ? '{n} post' : '{n} posts', { n: k });
  const from = m.posts_unavailable ? t('From {posts}; {n} without it', { posts: posts(m.posts_reporting), n: m.posts_unavailable }) : t('From {posts}', { posts: posts(m.posts_reporting) });
  if (!m.additive) return { text: t('Not added up'), note: t('People reached by two posts would count twice, so see each post') };
  if (m.total == null) return { text: t('Not available'), note: m.posts_reporting ? from : t('No post reported it') };
  return { text: figureText(m.total, m.unit, t), note: from };
}
