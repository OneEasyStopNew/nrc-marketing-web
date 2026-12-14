import { z } from 'zod';
import { ApiError } from './errors';
import { http, requestWithMeta } from './http';
import * as S from './schemas.gen';

/**
 * Facebook Pages and Instagram accounts, and the Meta connect flow (NRC-13, in API main).
 * Connect: start, send the browser to `authorization_url` (a full-page navigation), Meta returns
 * to the API, which redirects to `{web app}{return_path}?meta_connection=<id>&meta_connect=<outcome>`.
 * Then read the connection, and bind only the accounts the person picks. Tokens never reach the
 * browser. Responses are checked against the generated schemas.
 */

export type ChannelAccountRead = S.ChannelAccountRead;
/**
 * NRC-31 (API PR #87, in API main 4d1d0c9): every account also says its connection state and
 * whether it can publish now. Read as optional so a server before that deploy reads as null.
 */
export const ConnectionState = z.enum(['ready', 'connected', 'test_only', 'waiting_for_platform_approval', 'scope_missing', 'expired', 'revoked', 'disconnected']);
export type ConnectionState = z.infer<typeof ConnectionState>;
const ListedAccount = S.ChannelAccountRead.extend({
  connection_state: ConnectionState.nullable().catch(null).default(null),
  publishing_available: z.boolean().nullable().default(null),
});
const AccountPage = S.ChannelAccountPage.extend({ items: z.array(ListedAccount) });
export type ListedAccount = z.infer<typeof ListedAccount>;
export type ChannelAccountPage = z.infer<typeof AccountPage>;
export type AccountCapabilityRead = S.AccountCapabilityRead;
export type MetaConnectStarted = S.MetaConnectStarted;
export type MetaConnectionRead = S.MetaConnectionRead;
export type ConnectCandidate = S.ConnectCandidate;
export type AccountSelection = S.AccountSelection;

const isSafeId = (id: string): boolean => id.trim() !== '' && !id.includes('/') && !id.includes('\\') && !id.includes('..');
const idOf = (id: string): string => {
  if (!isSafeId(id)) throw new ApiError(404);
  return encodeURIComponent(id);
};

/** A new key per action the person takes; the same key when retrying that same action. */
export const newConnectKey = (): string => `meta_${crypto.randomUUID().replace(/-/g, '')}`;

const account = (id: string, action: string): string => `/channel-accounts/${idOf(id)}/${action}`;

export const channelAccountsApi = {
  /** Facebook accounts first, then Instagram, by name. Disconnected accounts are included. Cursor paged: pass `next_cursor` as `cursor`. */
  list: (opts: { cursor?: string; limit?: number } = {}, signal?: AbortSignal): Promise<ChannelAccountPage> =>
    http.get('/channel-accounts', AccountPage, { query: { cursor: opts.cursor, limit: opts.limit }, signal }),

  /** What the app can publish to this account now, and why. */
  capabilities: async (accountId: string, signal?: AbortSignal): Promise<S.AccountCapabilityRead> =>
    http.get(account(accountId, 'capabilities'), S.AccountCapabilityRead, { signal }),

  /** Asks Meta for the account's current access and permissions. */
  check: async (accountId: string, idempotencyKey: string): Promise<S.ChannelAccountRead> =>
    (await requestWithMeta('POST', account(accountId, 'check'), S.ChannelAccountRead, { idempotencyKey })).data,

  /** Stops publishing and forgets the token. The account stays listed as DISCONNECTED; posts already live stay live. */
  disconnect: async (accountId: string, idempotencyKey: string): Promise<S.ChannelAccountRead> =>
    (await requestWithMeta('POST', account(accountId, 'disconnect'), S.ChannelAccountRead, { idempotencyKey })).data,

  /** Starts a Meta login that refreshes this one account (201). Send the browser to `authorization_url`. */
  reconnect: async (accountId: string, returnPath: string, idempotencyKey: string): Promise<S.MetaConnectStarted> =>
    (await requestWithMeta('POST', account(accountId, 'reconnect'), S.MetaConnectStarted, { body: { return_path: returnPath }, idempotencyKey })).data,

  /** Starts a Meta login to connect accounts (201). Send the browser to `authorization_url`. */
  connectStart: async (returnPath: string, idempotencyKey: string): Promise<S.MetaConnectStarted> =>
    (await requestWithMeta('POST', '/integrations/meta/connect', S.MetaConnectStarted, { body: { return_path: returnPath }, idempotencyKey })).data,

  /** The accounts a finished login offers. Only the person who started the login can read it. */
  connection: async (connectionId: string, signal?: AbortSignal): Promise<S.MetaConnectionRead> =>
    http.get(`/integrations/meta/connections/${idOf(connectionId)}`, S.MetaConnectionRead, { signal }),

  /** Binds the accounts the person picked. A login binds once; start another to add more. */
  bind: async (connectionId: string, accounts: AccountSelection[], idempotencyKey: string): Promise<S.ChannelAccountList> =>
    (await requestWithMeta('POST', `/integrations/meta/connections/${idOf(connectionId)}/accounts`, S.ChannelAccountList, { body: { accounts }, idempotencyKey })).data,
};

export { outcomeFromUrl, type ConnectOutcome, type ReturnedFromMeta } from '@/lib/metaReturn';
