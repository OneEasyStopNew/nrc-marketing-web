/**
 * Where to send a user after sign-in. Only same-origin application paths under
 * an allowed prefix are kept; anything else falls back to the home page. The
 * query string and hash are dropped so nothing typed into a form or a token
 * fragment rides along through the identity provider and back. The one exception
 * is the outcome of a Meta login on the accounts page (NRC-13) and on the Ads page
 * of a social set (the ads login, NRC-51), and of a Threads, TikTok, LinkedIn or YouTube
 * login on the accounts page (NRC-34 to NRC-37): the browser left the app for Meta, so its
 * tokens in memory are gone and the person signs in again before the page opens. * The connection id and outcome are rebuilt from values that passed a strict check,
 * and are not tokens.
 */
import { outcomeFromUrl, outcomeQuery } from '@/lib/metaReturn';
import { networkReturnFromUrl, networkReturnQuery } from '@/lib/networkReturn';

export const HOME_PATH = '/marketing';
const ACCOUNTS_PATH = '/marketing/integrations';
/** The Ads page of one social set, where the ads login returns (pages/ads/adAccountRules adsSetPath). */
const ADS_SET_PATH = /^\/marketing\/ads\/sets\/[A-Za-z0-9_-]{1,64}$/;
const ALLOWED_PREFIXES = ['/marketing'];

export function safeReturnTo(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return HOME_PATH;
  let path: string;
  let search = '';
  try {
    const base = 'https://app.invalid';
    const u = new URL(raw, base);
    if (u.origin !== base) return HOME_PATH;
    path = u.pathname;
    search = u.search;
  } catch {
    return HOME_PATH;
  }
  // The backend sends a Meta login that fails its state check to its own /accounts.
  const onAccounts = path === ACCOUNTS_PATH || path === '/accounts';
  const meta = onAccounts ? outcomeFromUrl(search) : null;
  if (meta) return ACCOUNTS_PATH + outcomeQuery(meta);
  // Threads, TikTok, LinkedIn and YouTube logins return the same way, under their own names (NRC-34 to NRC-37).
  const network = onAccounts ? networkReturnFromUrl(search) : null;
  if (network) return ACCOUNTS_PATH + networkReturnQuery(network);
  if (path === '/accounts') return HOME_PATH;
  const adsMeta = ADS_SET_PATH.test(path) ? outcomeFromUrl(search) : null;
  if (adsMeta) return path + outcomeQuery(adsMeta);
  const allowed = ALLOWED_PREFIXES.some((p) => path === p || path.startsWith(p + '/'));
  return allowed ? path.replace(/\/+$/, '') || HOME_PATH : HOME_PATH;
}
