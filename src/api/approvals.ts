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
 * One approval for several accounts (NRC-68, Dinesh's API PR #93, not merged): a manifest for two or
 * more accounts is approval-manifest-v2, listing them in placement.channel_accounts, and two new
 * blockers name the account they are about. A single-account manifest stays v1 exactly as before.
 * The generated schemas read both. #93 always sends channel_account_ids on a decision; today's API
 * does not, so it is optional here and coveredAccounts falls back to the manifest.
 */
export const ManifestSchema = S.ApprovalManifestRead.extend({
  gap_acknowledgements_required: z.array(S.RequiredGapAcknowledgement).default([]),
});
export const ApprovalSchema = S.ApprovalRead.extend({
  gap_acknowledgements: z.array(S.GapAcknowledgement).default([]),
  channel_account_ids: z.array(z.string()).optional(),
  post_for_ad: z.boolean().default(false),
  irb: S.IrbApproval.nullable().default(null),
});
export const HistorySchema = S.ApprovalHistory.extend({ items: z.array(ApprovalSchema) });

export type ApprovalManifestRead = z.infer<typeof ManifestSchema>;
export type ApprovalRead = z.infer<typeof ApprovalSchema>;
export type ApprovalHistory = z.infer<typeof HistorySchema>;
export type ApprovalBlocker = S.ApprovalBlocker;
export type EffectiveApproval = S.EffectiveApproval;
export type RequiredGapAcknowledgement = S.RequiredGapAcknowledgement;
export type GapAcknowledgementCreate = S.GapAcknowledgementCreate;
/** channel_account_ids instead of channel_account_id for two or more accounts (#93); never both. */
export type ApprovalCreate = S.ApprovalCreate;

/** ACCOUNT_FORMAT_NOT_SUPPORTED: the draft's format can't go to that account; CHANNEL_RULES_NOT_CHECKED: a rule for its network was not checked. Both name the account. */
export const ACCOUNT_BLOCKERS: readonly S.BlockerCode[] = ['ACCOUNT_FORMAT_NOT_SUPPORTED', 'CHANNEL_RULES_NOT_CHECKED'];
/** The most accounts one approval covers (#93). */
export const MAX_APPROVAL_ACCOUNTS = 10;

/** The accounts a manifest or decision covers, in order: the decision's list, else v2's list, else v1's one account. */
export function coveredAccounts(
  m: { placement: { channel_account_id: string | null; channel_accounts?: { channel_account_id: string }[] | null } },
  ids?: string[] | null,
): string[] {
  if (ids?.length) return ids;
  if (m.placement.channel_accounts?.length) return m.placement.channel_accounts.map((a) => a.channel_account_id);
  return m.placement.channel_account_id ? [m.placement.channel_account_id] : [];
}
export type ChannelAccountRead = S.ChannelAccountRead;
/** A generated post (creative) or a checked client post (client_creative, NRC-40 on API #99). */
export type CreativeKind = S.CreativeKind;

const isSafeId = (id: string): boolean => id.trim() !== '' && !id.includes('/') && !id.includes('\\') && !id.includes('..');
const idOf = (id: string): string => {
  if (!isSafeId(id)) throw new ApiError(404);
  return encodeURIComponent(id);
};

/** A new key per decision the reviewer makes; the same key when retrying the same decision. */
export const newApprovalKey = (): string => `approval_${crypto.randomUUID().replace(/-/g, '')}`;

/** Where a post's review lives: /creatives/{id} or, for a checked client post, /client-creatives/{id}. */
const base = (kind: CreativeKind): string => (kind === 'client_creative' ? '/client-creatives' : '/creatives');

export const approvalsApi = {
  /** The manifest of one version. Without an account it is shown with a PLACEMENT_MISSING blocker. */
  manifest: async (creativeId: string, opts: { version?: number; channelAccountId?: string; channelAccountIds?: string[]; kind?: CreativeKind } = {}, signal?: AbortSignal): Promise<ApprovalManifestRead> =>
    http.get(`${base(opts.kind ?? 'creative')}/${idOf(creativeId)}/approval-manifest`, ManifestSchema, {
      // One account keeps the v1 parameter, so today's API answers as before; two or more use #93's list.
      query: (opts.channelAccountIds?.length ?? 0) > 1
        ? { version: opts.version, channel_account_ids: opts.channelAccountIds }
        : { version: opts.version, channel_account_id: opts.channelAccountIds?.[0] ?? opts.channelAccountId },
      signal,
    }),

  /** Records one decision (201). The same key replays the decision already recorded. */
  decide: async (body: ApprovalCreate, idempotencyKey: string): Promise<ApprovalRead> =>
    (await requestWithMeta('POST', '/approvals', ApprovalSchema, { body, idempotencyKey })).data,

  /** Decisions of one post, newest first, with the effective state (fresh or not, and why). */
  history: async (creativeId: string, opts: { cursor?: number; limit?: number; kind?: CreativeKind } = {}, signal?: AbortSignal): Promise<ApprovalHistory> =>
    http.get(`${base(opts.kind ?? 'creative')}/${idOf(creativeId)}/approvals`, HistorySchema, { query: { cursor: opts.cursor, limit: opts.limit }, signal }),

  /** The Facebook Pages and Instagram accounts of the organisation (one source: channelAccounts.ts). */
  channelAccounts: channelAccountsApi.list,
};
