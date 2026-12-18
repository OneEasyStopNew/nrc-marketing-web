import type { AdControls, AdRun, Recruitment } from '@/api/adRuns';
import { isApiError } from '@/api/errors';
import type { Capability } from '@/api/session';
import type { BadgeVariant } from '@/components/ui/Badge';
import { billingLink, en, type Tr } from './adAccountRules';

export { en, type Tr };

/**
 * Words and checks for running a post as a Meta ad (NRC-55 on the backend's NRC-52 and NRC-54).
 * The API decides; these only hide buttons that would be refused. Copy says what happened, what it
 * blocks and what to do.
 */

/* ---------- Money ---------- */

const symbolOf = (currency: string): string =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? `${currency} `;
const group = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** Budgets and caps come in the basic unit (cents for USD): 2000 is "$20.00". */
export const fmtCents = (amount: number, currency = 'USD'): string =>
  `${symbolOf(currency)}${group(String(Math.trunc(amount / 100)))}.${String(Math.abs(amount) % 100).padStart(2, '0')}`;

/** The spend reports send major units as a decimal string ("212.35"): shown as is, never through a float. */
export function fmtDecimal(amount: string, currency = 'USD'): string {
  const [whole, frac = ''] = amount.trim().split('.');
  return `${symbolOf(currency)}${group(whole)}.${frac.padEnd(2, '0')}`;
}

/** What a person typed ("20", "20.50", "1,500") in cents, or null when it is not an amount. */
export function toCents(typed: string): number | null {
  const t = typed.trim().replace(/,/g, '');
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(t);
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}

export const budgetWords = (type: AdRun['budget_type'], amount: number, currency = 'USD', t: Tr = en): string =>
  t(type === 'DAILY' ? '{amount} a day' : '{amount} in total', { amount: fmtCents(amount, currency) });

/* ---------- Dates ---------- */

const MAX_DAYS = 92;
const localDay = (iso: string): Date => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };

/**
 * The run's start and end from two picked days (local time): it starts at the start of the first day,
 * or at the next quarter hour when that is today, and ends at the end of the last day. The API checks
 * the rest (a daily run lasts at least 24 hours).
 */
export function runWindow(start: string, end: string, now = new Date(), t: Tr = en): { start_at: string; end_at: string } | string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const first = localDay(start);
  const last = localDay(end);
  if (first < today) return t('The start date has passed. Choose today or later.');
  if (last < first) return t('The end date is before the start date.');
  const startAt = first.getTime() === today.getTime()
    ? new Date(Math.ceil((now.getTime() + 1) / 900_000) * 900_000)
    : first;
  const endAt = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
  if ((endAt.getTime() - startAt.getTime()) / 86_400_000 > MAX_DAYS) return t('An ad runs for {days} days at most.', { days: MAX_DAYS });
  return { start_at: startAt.toISOString(), end_at: endAt.toISOString() };
}

/* ---------- State ---------- */

const PAUSE_WORD: Record<NonNullable<AdRun['pause_reason']>, string> = {
  MANUAL: 'Paused',
  EMERGENCY_STOP: 'Paused by the emergency stop',
  RECRUITMENT_ENDED: 'Paused: the study stopped recruiting',
};

/**
 * A lost Meta answer leaves the run UNKNOWN with a code naming the step Meta did not confirm
 * (API main, app/services/ad_runs.py); reconcile settles it. OUTCOME_UNKNOWN is the lost answer
 * while creating. A code not listed here keeps the general words.
 */
const UNCONFIRMED: Record<string, { label: string; title: string; text: string }> = {
  // Dinesh's fix/NRC-52-unconfirmed-compensating-pause (docs/ads.md): the API's worker retries the pause.
  PAUSE_UNCONFIRMED: {
    label: 'Pause requested',
    title: 'Pause requested, may still be spending until Meta confirms',
    text: 'NRC keeps sending the pause until Meta confirms it, and this page updates by itself. Pause again sends it once more now.',
  },
  ACTIVATION_UNCONFIRMED: {
    label: 'Activation not confirmed',
    title: 'Meta did not confirm the activation',
    text: 'The ad may already be running. Check with Meta looks it up and never sends it twice. Pause stops it either way.',
  },
  BUDGET_UNCONFIRMED: {
    label: 'Budget change not confirmed',
    title: 'Meta did not confirm the budget change',
    text: 'Meta may still be using the old budget. Check with Meta looks it up and never sends the change twice.',
  },
  // API PR #96: Meta refused the stop for good; the worker stops retrying and a person has to act.
  PAUSE_REFUSED: {
    label: 'Pause refused',
    title: 'Meta refused the pause, the ad may still be spending',
    text: 'Meta refused the pause, so the ad may still be spending. NRC does not retry it by itself.',
  },
};

/** The heading and the next step for an UNKNOWN run, by its state code. */
export function unknownWords(code: string | null, t: Tr = en): { title: string; text: string } {
  const known = code ? UNCONFIRMED[code] : undefined;
  return known ? { title: t(known.title), text: t(known.text) } : { title: t("Meta's answer was lost"), text: t('Check with Meta looks the ad up again and never sends it twice.') };
}

/** The notice of an UNKNOWN run: a refused pause needs a person (operator_action), the others wait on Meta. */
export function unknownNotice(r: Pick<AdRun, 'state_code' | 'state_message' | 'operator_action'>, t: Tr = en): { tone: 'waiting' | 'blocked'; title: string; text: string } {
  if (r.operator_action === 'PAUSE_IN_ADS_MANAGER' || r.state_code === 'PAUSE_REFUSED') {
    const words = UNCONFIRMED.PAUSE_REFUSED;
    return {
      tone: 'blocked',
      title: t(r.operator_action === 'PAUSE_IN_ADS_MANAGER' ? 'Pause this ad in Meta Ads Manager, then press Pause again' : words.title),
      // The API's message says what to do and ends with Meta's reason: shown as it is.
      text: r.state_message ?? t(words.text),
    };
  }
  const w = unknownWords(r.state_code ?? null, t);
  // For an unconfirmed pause the API's message explains the retry; for the others it is Meta's answer.
  return { tone: 'waiting', title: w.title, text: w.text + (r.state_message && r.state_code !== 'PAUSE_UNCONFIRMED' ? ' ' + t("Meta's last answer: {answer}.", { answer: r.state_message }) : '') };
}

/**
 * Meta has not settled a change yet, so the run is read again until it has: while creating, while a
 * change is in flight, and while a pause is unconfirmed (refreshed until PAUSED, docs/ads.md).
 */
export const stillSettling = (r: Pick<AdRun, 'state' | 'state_code' | 'pending_operation'>): boolean =>
  r.state === 'CREATING' || !!r.pending_operation || (r.state === 'UNKNOWN' && r.state_code === 'PAUSE_UNCONFIRMED');

/**
 * Something on Meta may be delivering: the API always accepts Pause then. API #96 says so itself
 * (may_be_spending), and that answer is used when it is sent. An API before #96 does not send it, so
 * it is worked out: a lost or refused pause after a lost activation leaves activated_at null, and the
 * ad may still deliver.
 */
const MAY_DELIVER_CODES = new Set(['ACTIVATION_UNCONFIRMED', 'PAUSE_UNCONFIRMED', 'PAUSE_REFUSED']);
const mayDeliver = (r: Pick<AdRun, 'state' | 'state_code' | 'activated_at' | 'may_be_spending'>): boolean =>
  typeof r.may_be_spending === 'boolean'
    ? r.may_be_spending
    : r.state === 'ACTIVE' || (r.state === 'UNKNOWN' && (!!r.activated_at || MAY_DELIVER_CODES.has(r.state_code ?? '')));

export function runStateLook(r: Pick<AdRun, 'state' | 'pause_reason' | 'activated_at'> & { state_code?: string | null; may_be_spending?: boolean }): { label: string; variant: BadgeVariant } {
  switch (r.state) {
    case 'ACTIVE': return { label: 'Running', variant: 'done' };
    case 'CREATING': return { label: 'Being created', variant: 'waiting' };
    case 'FAILED': return { label: 'Failed', variant: 'blocked' };
    case 'UNKNOWN': {
      const named = r.state_code ? UNCONFIRMED[r.state_code]?.label : undefined;
      if (r.state_code === 'PAUSE_REFUSED') return { label: named ?? 'Pause refused', variant: 'blocked' };
      return { label: named ?? (r.may_be_spending ? 'May still be spending' : 'Outcome not known'), variant: 'waiting' };
    }
    case 'PAUSED':
      if (!r.activated_at && !r.pause_reason) return { label: 'Paused, waiting for activation', variant: 'waiting' };
      return { label: PAUSE_WORD[r.pause_reason ?? 'MANUAL'], variant: 'neutral' };
  }
}

/* ---------- What the signed-in person may do ---------- */

/** actsAlone: one-person mode lets this login activate, resume and approve its own (NRC-65, acts_alone in /context). */
export interface Viewer { me: string; can: (c: Capability) => boolean; actsAlone?: boolean }
export type RunAction = 'activate' | 'resume' | 'pause' | 'retry' | 'reconcile' | 'requestBudget' | 'approveBudget' | 'rejectBudget';

/**
 * Which buttons to show for one run. Activate and resume need approval:decide and someone other than
 * the creator; approving a budget needs someone other than who asked. While a change to Meta is in
 * flight (pending_operation) only Pause stays. With ads off (501 on every command) nothing shows.
 */
export function runActions(r: AdRun, controls: AdControls, v: Viewer): Record<RunAction, boolean> {
  const on = controls.ads_mode !== 'off';
  const free = on && !r.pending_operation;
  const publisher = v.can('publication:manage');
  const approver = v.can('approval:decide');
  const second = approver && (v.actsAlone === true || r.created_by !== v.me) && !controls.stopped;
  const pending = r.pending_budget;
  return {
    activate: free && r.state === 'PAUSED' && !r.activated_at && second,
    resume: free && r.state === 'PAUSED' && !!r.activated_at && second,
    pause: on && mayDeliver(r) && (publisher || approver),
    retry: free && r.state === 'FAILED' && publisher,
    reconcile: on && r.state === 'UNKNOWN' && publisher,
    requestBudget: free && (r.state === 'ACTIVE' || r.state === 'PAUSED') && !pending && publisher,
    approveBudget: free && !!pending && approver && (v.actsAlone === true || pending.requested_by !== v.me) && !controls.stopped,
    rejectBudget: free && !!pending && (approver || pending.requested_by === v.me),
  };
}

/* ---------- Words ---------- */

/** The worker acts with no person (the auto-pause when a study stops recruiting). */
export const actorWord = (actor: string | null, t: Tr = en): string => actor ?? t('System');

const TITLE: Record<string, string> = {
  SECOND_PERSON_REQUIRED: 'A second person must do this',
  VERSION_CONFLICT: 'Someone changed this ad first',
  AD_RUN_STATE_CONFLICT: 'A change to this ad is still being sent to Meta',
  ADS_STOPPED: 'The emergency stop is on',
  SPEND_CAP_EXCEEDED: 'This would pass the study\'s monthly ad cap',
  AD_NOT_ALLOWED: 'This post cannot run as an ad',
  AD_RUN_EXISTS: 'This post already runs as an ad',
  AD_INPUT_INVALID: 'Check the audience, budget and dates',
  META_REFUSED: 'Meta refused the change',
  AD_ACCOUNT_NOT_READY: 'The ad account cannot run ads now',
  NOT_IMPLEMENTED: 'Ads are switched off here',
  PRECONDITION_REQUIRED: 'Reload the ad and try again',
  // NRC-63 (API PR #86): the apply link of a study or a post.
  APPLY_LINK_NOT_ALLOWED: 'This apply link is not on an allowed site',
  APPLY_LINK_NEEDS_IMAGE_POST: 'A post with its own link must be text or one image to run as a link ad',
  MEDIA_STORAGE_UNAVAILABLE: 'The post image could not be read for Meta',
};

interface CapDetails { month?: string; cap?: number; committed?: number; requested?: number; currency?: string }

/** Activate or resume refused while a stop is open (API #96: 409 AD_RUN_STATE_CONFLICT, details.state_code). */
const STOP_OPEN: Record<string, string> = {
  PAUSE_UNCONFIRMED: 'Meta has not confirmed the last pause',
  PAUSE_REFUSED: 'Meta refused the last pause',
};

/** The sites to try instead, from the evidence of a site the audience policy refused. */
export function siteHint(details: unknown, t: Tr = en): string {
  const d = details as { rule?: unknown; evidence?: { known_site_keys?: unknown; study_sites?: unknown } } | undefined;
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []);
  if (d?.rule === 'SITE_PRESET_UNKNOWN') {
    const keys = list(d.evidence?.known_site_keys);
    return keys.length ? ' ' + t('Sites set up here: {sites}.', { sites: keys.join(', ') }) : '';
  }
  if (d?.rule === 'SITE_NOT_IN_STUDY') {
    const sites = list(d.evidence?.study_sites);
    return sites.length ? ' ' + t("This study's sites: {sites}.", { sites: sites.join(', ') }) : '';
  }
  return '';
}

/** A refused ad command: a title, the server's own words (with the figures of a cap refusal) and the reference. */
export function adRunProblem(e: unknown, t: Tr = en): { title: string; text: string; reference?: string; billing?: string } {
  if (!isApiError(e)) return { title: t('The change was not made'), text: t('Try again in a moment.') };
  let text = e.message;
  if (e.code === 'SPEND_CAP_EXCEEDED') {
    const d = (e.details ?? {}) as CapDetails;
    if (d.cap != null && d.committed != null && d.requested != null) {
      text += ' ' + t('Cap for {month}: {cap}. Already committed: {committed}. This asks for {requested}.', {
        month: d.month ?? t('this month'), cap: fmtCents(d.cap, d.currency), committed: fmtCents(d.committed, d.currency), requested: fmtCents(d.requested, d.currency),
      });
    }
  }
  if (e.code === 'AD_RUN_STATE_CONFLICT') {
    const code = (e.details as { state_code?: unknown } | undefined)?.state_code;
    const stop = typeof code === 'string' ? STOP_OPEN[code] : undefined;
    if (stop) return { title: t(stop), text: `${text} ${t('Nothing was activated.')}`, reference: e.requestId };
  }
  // A site refused by the audience policy (API ad_audience): name the sites that would work.
  if (e.code === 'AD_NOT_ALLOWED') text += siteHint(e.details, t);
  // AD_ACCOUNT_NOT_READY (PR 84) carries billing_url when the fix is a payment in Meta.
  const billing = e.code === 'AD_ACCOUNT_NOT_READY' ? billingLink((e.details as { billing_url?: unknown } | undefined)?.billing_url) : null;
  return {
    title: t(TITLE[e.code] ?? (e.status === 501 ? TITLE.NOT_IMPLEMENTED : 'The change was not made')), text, reference: e.requestId,
    ...(billing ? { billing } : {}),
  };
}

/* ---------- Results (NRC-63, API PR #86) ---------- */

/** Clicks per impression as a percent with one decimal ("1.4%"), or a dash before any impression. */
export const clickRate = (clicks: number, impressions: number): string =>
  impressions > 0 ? `${(Math.round((clicks / impressions) * 1000) / 10).toFixed(1)}%` : '–';

/**
 * Enrolled people (NRC-54): the count once NRC's figures are reported; until recruitment is live the
 * API answers NOT_REPORTED (Dinesh, 10 Dec), and an older API sends nothing. An empty count is never 0.
 */
export function enrolledWords(r: Recruitment, t: Tr = en): string {
  return r?.status === 'REPORTED' && r.enrolled != null ? r.enrolled.toLocaleString('en-US') : t('Shown once recruitment is live');
}

/** "10 Dec to 11 Dec" for the synced days, or one day when they are the same. */
export function syncedDays(first: string | null, last: string | null, t: Tr = en): string | null {
  if (!first || !last) return null;
  const day = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
  return first === last ? day(first) : t('{first} to {last}', { first: day(first), last: day(last) });
}
