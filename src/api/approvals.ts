import { ApiError } from './errors';
import { http, requestWithMeta } from './http';
import { channelAccountsApi } from './channelAccounts';
import * as S from './schemas.gen';

/**
 * The review of one post (NRC-12, in API main). A reviewer opens a post by its
 * creative id, picks the channel account it goes to, reads the approval manifest
 * (exactly what would be published) and records one decision bound to that
 * manifest. Responses are checked against the generated schemas.
 */

export type ApprovalManifestRead = S.ApprovalManifestRead;
export type ApprovalRead = S.ApprovalRead;
export type ApprovalHistory = S.ApprovalHistory;
export type ApprovalCreate = S.ApprovalCreate;
export type ChannelAccountRead = S.ChannelAccountRead;

const isSafeId = (id: string): boolean => id.trim() !== '' && !id.includes('/') && !id.includes('\\') && !id.includes('..');
const idOf = (id: string): string => {
  if (!isSafeId(id)) throw new ApiError(404);
  return encodeURIComponent(id);
};

/** A new key per decision the reviewer makes; the same key when retrying the same decision. */
export const newApprovalKey = (): string => `approval_${crypto.randomUUID().replace(/-/g, '')}`;

export const approvalsApi = {
  /** The manifest of one version. Without an account it is shown with a PLACEMENT_MISSING blocker. */
  manifest: async (creativeId: string, opts: { version?: number; channelAccountId?: string } = {}, signal?: AbortSignal): Promise<ApprovalManifestRead> =>
    http.get(`/creatives/${idOf(creativeId)}/approval-manifest`, S.ApprovalManifestRead, {
      query: { version: opts.version, channel_account_id: opts.channelAccountId }, signal,
    }),

  /** Records one decision (201). The same key replays the decision already recorded. */
  decide: async (body: ApprovalCreate, idempotencyKey: string): Promise<ApprovalRead> =>
    (await requestWithMeta('POST', '/approvals', S.ApprovalRead, { body, idempotencyKey })).data,

  /** Decisions of one post, newest first, with the effective state (fresh or not, and why). */
  history: async (creativeId: string, opts: { cursor?: number; limit?: number } = {}, signal?: AbortSignal): Promise<ApprovalHistory> =>
    http.get(`/creatives/${idOf(creativeId)}/approvals`, S.ApprovalHistory, { query: { cursor: opts.cursor, limit: opts.limit }, signal }),

  /** The Facebook Pages and Instagram accounts of the organisation (one source: channelAccounts.ts). */
  channelAccounts: channelAccountsApi.list,
};
