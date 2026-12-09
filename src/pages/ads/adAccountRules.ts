import { isApiError } from '@/api/errors';
import type { AdAccountPayment, SocialSetAdAccountRead } from '@/api/adAccounts';
import { accountProblem, type AccountProblem } from '@/pages/accounts/accountRules';
import { translate, type Vars } from '@/i18n/translate';

/**
 * Words and checks of the ad account card (NRC-51, API PR #55). Copy says what happened, what it
 * blocks and what to do.
 */

/** The `t` of useT(); English when none is given, so these words read the same in tests. */
export type Tr = (text: string, vars?: Vars) => string;
export const en: Tr = (text, vars) => translate('en', text, vars);

export const ADS_PATH = '/marketing/ads';

/**
 * The Ads page of one social set. It is also the return path of the ads login, so Meta sends the
 * browser back to the set it was started for. Null for an id the API would not accept in a return
 * path (letters, digits, _ and - only).
 */
export function adsSetPath(setId: string): string | null {
  return /^[A-Za-z0-9_-]{1,64}$/.test(setId) ? `${ADS_PATH}/sets/${setId}` : null;
}

const FAILED: Record<string, string> = {
  login_cancelled: 'The Meta login was cancelled, so no ad account was connected. Start again with Connect ad account when you are ready.',
  state_expired: 'The Meta login took too long and expired. No ad account was connected. Start again with Connect ad account.',
  meta_error: 'Meta did not complete the login. No ad account was connected. Try again; if it fails again, tell the team.',
  no_ad_accounts: 'Meta found no ad account for that login. Nothing was connected. Log in as a person with access to NRC\'s ad account, directly or through the Business portfolio.',
};

/** What a failed ads login means. The backend sends `reason=invalid_state` with no connection when the login link is not valid. */
export function adsFailedMessage(errorCode: string | null, reason: string | undefined): string {
  if (errorCode && FAILED[errorCode]) return FAILED[errorCode];
  if (!errorCode && reason === 'invalid_state') return 'The Meta login link was not valid or was already used. No ad account was connected. Start again with Connect ad account.';
  return 'The Meta login did not finish. No ad account was connected. Start again with Connect ad account.';
}

/**
 * What to tell the person when an ad account request is refused. `start` is the first call: a 404
 * or 405 there means this server has no ad account endpoints yet (PR #55 not deployed).
 */
export function adAccountProblem(e: unknown, step: 'start' | 'other'): AccountProblem {
  if (isApiError(e)) {
    const reference = e.requestId;
    if (step === 'start' && (e.status === 404 || e.status === 405)) return { message: 'This server cannot connect ad accounts yet. Nothing was changed.', reference };
    if (e.status === 404) return { message: 'This Meta login or ad account is no longer available. Nothing was changed. Reload the page and start again.', reference };
    if (e.code === 'CONNECT_SESSION_CLOSED') return { message: 'This Meta login can no longer connect an ad account: it was used or it expired. Start again with Connect ad account.', reference };
    if (e.code === 'ACCOUNT_NOT_OFFERED') return { message: 'That ad account was not in this Meta login. Nothing was connected. Start again and allow access to it.', reference };
  }
  return accountProblem(e);
}

const CURRENCY_DIGITS = new Map<string, number>();
/** Meta keeps money in the currency's basic unit (cents for USD); this is the amount as money, in the viewer's locale. */
export function moneyFromBasicUnits(amount: number, currency: string, locale?: string): string {
  try {
    let digits = CURRENCY_DIGITS.get(currency);
    if (digits === undefined) {
      digits = new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
      CURRENCY_DIGITS.set(currency, digits);
    }
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount / 10 ** digits);
  } catch {
    return `${amount} ${currency}`;
  }
}

/** "$15.00 spent of a $1,000.00 cap", or "… · no spending cap". */
export function spendText(a: Pick<SocialSetAdAccountRead, 'amount_spent' | 'spend_cap' | 'currency'>, locale?: string, t: Tr = en): string {
  const spent = t('{amount} spent', { amount: moneyFromBasicUnits(a.amount_spent, a.currency, locale) });
  return a.spend_cap == null ? t('{spent} · no spending cap', { spent }) : t('{spent} of a {cap} cap', { spent, cap: moneyFromBasicUnits(a.spend_cap, a.currency, locale) });
}

/** Meta's name for a value ("PENDING_RISK_REVIEW") as words ("Pending risk review"). */
const words = (name: string): string => {
  const w = name.toLowerCase().replace(/_/g, ' ');
  return w.charAt(0).toUpperCase() + w.slice(1);
};

/** Meta's account status, and the reason when Meta disabled the account. */
export function metaStatusText(a: Pick<SocialSetAdAccountRead, 'account_status_name' | 'disable_reason' | 'disable_reason_name'>, t: Tr = en): string {
  const status = a.account_status_name === 'UNKNOWN' ? t('Not known') : words(a.account_status_name);
  return a.disable_reason !== 0 ? t('{status} · reason: {reason}', { status, reason: words(a.disable_reason_name).toLowerCase() }) : status;
}

/**
 * Meta's billing settings, only when the address is https on facebook.com (Prabhu's PR 84 sends
 * business.facebook.com/billing_hub/...). Anything else is not offered as a link.
 */
export function billingLink(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    return u.protocol === 'https:' && (host === 'facebook.com' || host.endsWith('.facebook.com')) ? u.href : null;
  } catch { return null; }
}

const PAYMENT_TITLE: Record<Exclude<AdAccountPayment['state'], 'OK'>, string> = {
  PAYMENT_FAILED: 'Meta could not take the payment',
  UNDER_REVIEW: 'Meta is reviewing this ad account',
  DISABLED: 'Meta disabled this ad account',
  CLOSED: 'This ad account is closed',
  UNKNOWN: 'Meta did not say if ads can be paid for',
};

export interface PaymentNotice { tone: 'blocked' | 'waiting'; title: string; text: string; billing: string | null }

/**
 * What the ad account card says about money: nothing when payments are fine and the limit is far
 * away; a warning near the spending limit (80% or more); a block when Meta will not deliver.
 * Ads cannot be turned on while blocked; pausing still works.
 */
export function paymentNotice(p: AdAccountPayment | null, currency: string, locale?: string, t: Tr = en): PaymentNotice | null {
  if (!p) return null;
  const billing = billingLink(p.billing_url);
  if (p.state === 'OK') {
    if (!p.near_cap) return null;
    const left = p.remaining_before_cap == null ? '' : ' ' + t('{amount} left.', { amount: moneyFromBasicUnits(Math.max(0, p.remaining_before_cap), currency, locale) });
    return {
      tone: 'waiting', title: t('Close to the account spending limit'), billing,
      text: t("{pct}% of the limit set in Meta is spent.{left} When it is reached, Meta pauses every ad of this account. Raise the limit in Meta's billing settings.", { pct: p.cap_used_pct ?? 80, left }),
    };
  }
  const fallback = p.state === 'UNKNOWN'
    ? t('Check the account in Meta before turning ads on.')
    : t('Ads cannot be turned on until this is fixed in Meta. Pausing still works.');
  return { tone: p.state === 'UNKNOWN' ? 'waiting' : 'blocked', title: t(PAYMENT_TITLE[p.state]), text: p.message ?? fallback, billing };
}
