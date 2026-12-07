import { isApiError } from '@/api/errors';
import type { SocialSetAdAccountRead } from '@/api/adAccounts';
import { accountProblem, type AccountProblem } from '@/pages/accounts/accountRules';

/**
 * Words and checks of the ad account card (NRC-51, API PR #55). Copy says what happened, what it
 * blocks and what to do.
 */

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
export function spendText(a: Pick<SocialSetAdAccountRead, 'amount_spent' | 'spend_cap' | 'currency'>, locale?: string): string {
  const spent = `${moneyFromBasicUnits(a.amount_spent, a.currency, locale)} spent`;
  return a.spend_cap == null ? `${spent} · no spending cap` : `${spent} of a ${moneyFromBasicUnits(a.spend_cap, a.currency, locale)} cap`;
}

/** Meta's name for a value ("PENDING_RISK_REVIEW") as words ("Pending risk review"). */
const words = (name: string): string => {
  const w = name.toLowerCase().replace(/_/g, ' ');
  return w.charAt(0).toUpperCase() + w.slice(1);
};

/** Meta's account status, and the reason when Meta disabled the account. */
export function metaStatusText(a: Pick<SocialSetAdAccountRead, 'account_status_name' | 'disable_reason' | 'disable_reason_name'>): string {
  const status = a.account_status_name === 'UNKNOWN' ? 'Not known' : words(a.account_status_name);
  return a.disable_reason !== 0 ? `${status} · reason: ${words(a.disable_reason_name).toLowerCase()}` : status;
}
