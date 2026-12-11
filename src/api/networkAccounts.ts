import { ApiError } from './errors';
import { http, requestWithMeta } from './http';
import * as S from './schemas.gen';
import type { Network } from '@/lib/networkReturn';

/**
 * Connecting Threads, TikTok, LinkedIn and YouTube accounts (NRC-34 to NRC-37, in API main) and X
 * accounts (NRC-71, API PR #97; behind config/inDevelopment.ts xConnect until it merges). The
 * same browser flow as Meta (channelAccounts.ts): start, send the browser to `authorization_url`,
 * the network returns to the API, which redirects to
 * `{web app}{return_path}?<network>_connection=<id>&<network>_connect=<outcome>`; then read the
 * connection and bind what the person chose. Tokens never reach the browser.
 *
 * Each network checks and reconnects on its own address: the Meta check refuses these accounts
 * (ACCOUNT_CHANNEL_MISMATCH). TikTok disconnects on its own address (it revokes the grant); the
 * others use the shared /channel-accounts disconnect. Listing and capabilities are shared too.
 */

export type { Network } from '@/lib/networkReturn';
export type NetworkConnectStarted = S.ThreadsConnectStarted;
export type ThreadsConnectionRead = S.ThreadsConnectionRead;
export type TikTokConnectionRead = S.TikTokConnectionRead;
export type LinkedInConnectionRead = S.LinkedInConnectionRead;
export type YouTubeConnectionRead = S.YouTubeConnectionRead;
export type XConnectionRead = S.XConnectionRead;
export type TikTokCreatorOptions = S.TikTokCreatorOptions;
export type LinkedInAccountRead = S.LinkedInAccountRead;

/** A finished login, with the network it belongs to so the reader knows its shape. */
export type NetworkConnection =
  | { network: 'threads'; read: S.ThreadsConnectionRead }
  | { network: 'tiktok'; read: S.TikTokConnectionRead }
  | { network: 'linkedin'; read: S.LinkedInConnectionRead }
  | { network: 'youtube'; read: S.YouTubeConnectionRead }
  | { network: 'x'; read: S.XConnectionRead };

/** A checked account; TikTok also says what its post screen may offer. */
export interface CheckedAccount { account: S.ChannelAccountRead; tiktok?: S.TikTokCreatorOptions }

const isSafeId = (id: string): boolean => id.trim() !== '' && !id.includes('/') && !id.includes('\\') && !id.includes('..');
const idOf = (id: string): string => {
  if (!isSafeId(id)) throw new ApiError(404);
  return encodeURIComponent(id);
};

/** YouTube calls a connected account a channel in its addresses. */
const accountPath = (network: Network, accountId: string): string =>
  `/integrations/${network}/${network === 'youtube' ? 'channels' : 'accounts'}/${idOf(accountId)}`;

const STARTED: Record<Network, typeof S.ThreadsConnectStarted> = {
  threads: S.ThreadsConnectStarted, tiktok: S.TikTokConnectStarted, linkedin: S.LinkedInConnectStarted, youtube: S.YouTubeConnectStarted, x: S.XConnectStarted,
};

export const isNetwork = (channel: string): channel is Network =>
  channel === 'threads' || channel === 'tiktok' || channel === 'linkedin' || channel === 'youtube' || channel === 'x';

export const networkAccountsApi = {
  /** Starts a login to connect an account (201). Send the browser to `authorization_url`. */
  start: async (network: Network, returnPath: string, idempotencyKey: string): Promise<NetworkConnectStarted> =>
    (await requestWithMeta('POST', `/integrations/${network}/connect`, STARTED[network], { body: { return_path: returnPath }, idempotencyKey })).data,

  /** What a finished login found. Only the person who started it can read it. */
  connection: async (network: Network, connectionId: string, signal?: AbortSignal): Promise<NetworkConnection> => {
    const path = `/integrations/${network}/connections/${idOf(connectionId)}`;
    switch (network) {
      case 'threads': return { network, read: await http.get(path, S.ThreadsConnectionRead, { signal }) };
      case 'tiktok': return { network, read: await http.get(path, S.TikTokConnectionRead, { signal }) };
      case 'linkedin': return { network, read: await http.get(path, S.LinkedInConnectionRead, { signal }) };
      case 'youtube': return { network, read: await http.get(path, S.YouTubeConnectionRead, { signal }) };
      case 'x': return { network, read: await http.get(path, S.XConnectionRead, { signal }) };
    }
  },

  /** Binds the Threads profile the login returned, once the person confirmed it. */
  confirmThreads: async (connectionId: string, threadsUserId: string, idempotencyKey: string): Promise<S.ChannelAccountRead[]> =>
    [(await requestWithMeta('POST', `/integrations/threads/connections/${idOf(connectionId)}/confirm`, S.ChannelAccountRead,
      { body: { threads_user_id: threadsUserId }, idempotencyKey })).data],

  /** Binds the X account the login returned, once the person confirmed it. The API refuses any other account. */
  confirmX: async (connectionId: string, xUserId: string, idempotencyKey: string): Promise<S.ChannelAccountRead[]> =>
    [(await requestWithMeta('POST', `/integrations/x/connections/${idOf(connectionId)}/confirm`, S.ChannelAccountRead,
      { body: { x_user_id: xUserId }, idempotencyKey })).data],

  /** Connects the TikTok account the login found, once the person confirmed it. */
  confirmTikTok: async (connectionId: string, idempotencyKey: string): Promise<S.ChannelAccountRead[]> =>
    [(await requestWithMeta('POST', `/integrations/tiktok/connections/${idOf(connectionId)}/confirm`, S.TikTokAccountRead, { idempotencyKey })).data.account],

  /** Binds only the LinkedIn Pages (or member) the person picked. */
  bindLinkedIn: async (connectionId: string, providerAccountIds: string[], idempotencyKey: string): Promise<S.ChannelAccountRead[]> =>
    (await requestWithMeta('POST', `/integrations/linkedin/connections/${idOf(connectionId)}/accounts`, S.ChannelAccountList,
      { body: { accounts: providerAccountIds.map((id) => ({ provider_account_id: id })) }, idempotencyKey })).data.items,

  /** Connects the one YouTube channel the person picked. */
  bindYouTube: async (connectionId: string, channelId: string, idempotencyKey: string): Promise<S.ChannelAccountRead[]> =>
    [(await requestWithMeta('POST', `/integrations/youtube/connections/${idOf(connectionId)}/channel`, S.ChannelAccountRead,
      { body: { channel_id: channelId }, idempotencyKey })).data],

  /** Asks the network for the account's current access and permissions. */
  check: async (account: { id: string; channel: Network }, idempotencyKey: string): Promise<CheckedAccount> => {
    const path = `${accountPath(account.channel, account.id)}/check`;
    if (account.channel === 'tiktok') {
      const r = (await requestWithMeta('POST', path, S.TikTokAccountRead, { idempotencyKey })).data;
      return { account: r.account, tiktok: r.tiktok };
    }
    return { account: (await requestWithMeta('POST', path, S.ChannelAccountRead, { idempotencyKey })).data };
  },

  /** Starts a login that refreshes this one account (201). Send the browser to `authorization_url`. */
  reconnect: async (account: { id: string; channel: Network }, returnPath: string, idempotencyKey: string): Promise<NetworkConnectStarted> =>
    (await requestWithMeta('POST', `${accountPath(account.channel, account.id)}/reconnect`, STARTED[account.channel],
      { body: { return_path: returnPath }, idempotencyKey })).data,

  /** Stops publishing and forgets the token. The account stays listed as DISCONNECTED; posts already live stay live. */
  disconnect: async (account: { id: string; channel: Network }, idempotencyKey: string): Promise<S.ChannelAccountRead> =>
    (await requestWithMeta('POST', account.channel === 'tiktok' ? `${accountPath('tiktok', account.id)}/disconnect` : `/channel-accounts/${idOf(account.id)}/disconnect`,
      S.ChannelAccountRead, { idempotencyKey })).data,

  /** A LinkedIn account's author, the API version used, and which statistics it may read. */
  linkedInAccount: async (accountId: string, signal?: AbortSignal): Promise<S.LinkedInAccountRead> =>
    http.get(accountPath('linkedin', accountId), S.LinkedInAccountRead, { signal }),
};
