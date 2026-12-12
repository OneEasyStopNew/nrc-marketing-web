import { z } from 'zod';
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

/*
 * Gap acknowledgements (Dinesh's PR 70) ship with this web build, but the API may still answer
 * without them until that deploy: a missing list reads as no gaps. Remove the defaults once PR 70
 * is on every environment. The same goes for "Post for ad" and IRB (Dinesh's PR 81): a missing
 * answer reads as not for ad, with no IRB details.
 */
/*
 * API #93 names its manifest "approval-manifest-v2" with the same fields as v1, and the generated
 * schema allows only v1: read any name, so a manifest of a newer kind still opens for review.
 */
const ManifestSchema = S.ApprovalManifestRead.extend({
  manifest: S.ApprovalManifest.extend({ manifest_schema: z.string().optional() }),
  gap_acknowledgements_required: z.array(S.RequiredGapAcknowledgement).default([]),
}) as unknown as z.ZodType<S.ApprovalManifestRead>;
const ApprovalSchema = S.ApprovalRead.extend({
  gap_acknowledgements: z.array(S.GapAcknowledgement).default([]),
  post_for_ad: z.boolean().default(false),
  irb: S.IrbApproval.nullable().default(null),
});
const HistorySchema = S.ApprovalHistory.extend({ items: z.array(ApprovalSchema) });

export type ApprovalManifestRead = S.ApprovalManifestRead;
export type ApprovalRead = S.ApprovalRead;
export type ApprovalHistory = S.ApprovalHistory;
export type RequiredGapAcknowledgement = S.RequiredGapAcknowledgement;
export type GapAcknowledgementCreate = S.GapAcknowledgementCreate;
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
    http.get(`/creatives/${idOf(creativeId)}/approval-manifest`, ManifestSchema, {
      query: { version: opts.version, channel_account_id: opts.channelAccountId }, signal,
    }),

  /** Records one decision (201). The same key replays the decision already recorded. */
  decide: async (body: ApprovalCreate, idempotencyKey: string): Promise<ApprovalRead> =>
    (await requestWithMeta('POST', '/approvals', ApprovalSchema, { body, idempotencyKey })).data,

  /** Decisions of one post, newest first, with the effective state (fresh or not, and why). */
  history: async (creativeId: string, opts: { cursor?: number; limit?: number } = {}, signal?: AbortSignal): Promise<ApprovalHistory> =>
    http.get(`/creatives/${idOf(creativeId)}/approvals`, HistorySchema, { query: { cursor: opts.cursor, limit: opts.limit }, signal }),

  /** The Facebook Pages and Instagram accounts of the organisation (one source: channelAccounts.ts). */
  channelAccounts: channelAccountsApi.list,
};
