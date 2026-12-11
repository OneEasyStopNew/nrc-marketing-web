import { isApiError } from '@/api/errors';
import type { RequiredField } from '@/api/workspace';
import type { AccountSelection, ConnectCandidate } from '@/api/channelAccounts';
import type { Network } from '@/lib/networkReturn';

/**
 * Words and checks of the Connected accounts page (NRC-13). Copy says what happened, what it
 * blocks and what to do.
 */

/** The address to send the browser to for Meta, or null when it is not one to trust: https, or this app itself (the simulation). */
export function loginTarget(address: string, appOrigin: string): string | null {
  let url: URL;
  try { url = new URL(address); } catch { return null; }
  if (url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === appOrigin)) return url.toString();
  return null;
}

/** Whose login it was: Meta, or one of the networks connected on their own (NRC-34 to NRC-37). */
export type LoginNetwork = 'meta' | Network;

/** The name of the login each network uses. YouTube logs in with Google. */
export const LOGIN_NAME: Record<LoginNetwork, string> = { meta: 'Meta', threads: 'Threads', tiktok: 'TikTok', linkedin: 'LinkedIn', youtube: 'Google', x: 'X' };

const FAILED: Record<string, (who: string) => string> = {
  login_cancelled: (who) => `The ${who} login was cancelled, so nothing was connected. Start again with Connect an account when you are ready.`,
  state_expired: (who) => `The ${who} login took too long and expired. Nothing was connected. Start again with Connect an account.`,
  meta_error: (who) => `${who} did not complete the login. Nothing was connected. Try again; if it fails again, tell the team and give the reference.`,
  no_pages: () => 'Meta found no Facebook Pages for that login. Nothing was connected. Log in as a person who manages a Page, and allow access to it.',
  account_not_offered: () => 'The login did not include the account you wanted to reconnect. Nothing changed. Start Reconnect again and allow that account.',
  account_disconnected: () => 'The account was disconnected while the login was open, so nothing was reconnected. Start Reconnect again if you still want it.',
  account_limit_reached: () => 'The organisation has reached its limit of connected accounts, so nothing was connected. Disconnect one, or ask an administrator to raise the limit.',
  no_refresh_token: (who) => `${who} did not give lasting access, so nothing was connected. Start again and allow every permission ${who} asks for.`,
  x_error: (who) => `${who} did not complete the login. Nothing was connected. Try again; if it fails again, tell the team and give the reference.`,
  account_mismatch: (who) => `That login was for another ${who} account than the one being reconnected. Nothing was reconnected. Start Reconnect again and log in as that account.`,
};

/** What a failed login means. The backend sends `reason=invalid_state` with no connection when the login link is not valid. */
export function failedMessage(errorCode: string | null, reason: string | undefined, network: LoginNetwork = 'meta'): string {
  const who = LOGIN_NAME[network];
  if (errorCode && FAILED[errorCode]) return FAILED[errorCode](who);
  if (!errorCode && reason === 'invalid_state') return `The ${who} login link was not valid or was already used. Nothing was connected. Start again with Connect an account.`;
  return `The ${who} login did not finish. Nothing was connected. Start again with Connect an account.`;
}

export function returnedMessage(outcome: 'reconnected'): string {
  return outcome === 'reconnected'
    ? 'The account was reconnected. Its access is refreshed; check its status below.'
    : '';
}

export interface AccountProblem { message: string; reference?: string }

/** What to tell the person when a request is refused. A 403 is shown, never a sign-out. */
export function accountProblem(e: unknown, network: LoginNetwork = 'meta'): AccountProblem {
  if (!isApiError(e)) return { message: 'That did not work and nothing was changed. Try again.', reference: undefined };
  const reference = e.requestId;
  if (e.status === 403) return { message: 'Your role cannot do this. Ask an administrator who manages members.', reference };
  if (e.status === 501) return { message: `${e.message} Nothing was changed. Ask the team to finish setting up the ${LOGIN_NAME[network]} app.`, reference };
  if (e.status === 503) return { message: `${e.message} Nothing was changed. Try again in a moment.`, reference };
  return { message: e.message, reference };
}

/** The accounts to bind: only the picked ones, never one that is already connected. */
export function pickedSelections(candidates: ConnectCandidate[], picked: ReadonlySet<string>): AccountSelection[] {
  return candidates
    .filter((c) => picked.has(c.provider_account_id) && !c.already_connected)
    .map((c) => ({ channel: c.channel, provider_account_id: c.provider_account_id }));
}

/** What each network wants with a post, in words (used by the publications screen). */
export const FIELD_LABEL: Record<RequiredField, string> = { title: 'Title', privacy: 'Privacy setting', ai_disclosure: 'AI-content answer' };
