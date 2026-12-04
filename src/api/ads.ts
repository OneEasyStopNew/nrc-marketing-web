import { z } from 'zod';
import { stagingLabel } from '@/lib/utils';
import { http } from './http';

/**
 * Meta ads (NRC-55 screens; backend NRC-51 account, NRC-52 run as ad,
 * NRC-53 audience and copy rules, NRC-54 spend sync).
 *
 * PROPOSED CONTRACT. None of these endpoints exists yet; the shapes are the
 * frontend's proposal for the backend owners to confirm or change. Until then
 * the page is gated (config/inDevelopment.ts, ads) and only the simulation answers.
 *
 * Money is a decimal string in the ad account's currency, never a float.
 * Every list is paged on the server (page, page_size, total) so it holds
 * thousands of campaigns.
 */

const isoDateTime = z.iso.datetime({ offset: true });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** A non-negative decimal amount with up to 2 places, e.g. "25.00". */
const Money = z.string().regex(/^\d+(\.\d{1,2})?$/);

/* ---------- Ad account (NRC-51) ---------- */

/** Mirrors the NRC-13 connection states, plus NOT_CONNECTED before an admin binds one. */
export const AdAccountState = z.enum(['NOT_CONNECTED', 'TEST_ONLY', 'PENDING_APP_REVIEW', 'CONNECTED', 'PERMISSION_MISSING', 'EXPIRED']);
export type AdAccountState = z.infer<typeof AdAccountState>;

const AdRejectionSchema = z.object({
  campaign_id: z.string().nullable(),
  ad_name: z.string(),
  reason: z.string(),
  at: isoDateTime,
});

const EmergencyStopSchema = z.object({
  stopped_by: z.string(),
  stopped_at: isoDateTime,
  reason: z.string(),
  /** Campaigns the stop paused. */
  campaigns_paused: z.number().int(),
});
export type EmergencyStop = z.infer<typeof EmergencyStopSchema>;

const AdAccountSchema = z.object({
  state: AdAccountState,
  /** Meta's "act_…" id; null until bound. */
  ad_account_id: z.string().nullable(),
  name: z.string().transform(stagingLabel).nullable(),
  currency: z.string().nullable(),
  timezone: z.string().nullable(),
  /** Meta's own account status ("ACTIVE", "DISABLED", "UNSETTLED", ...). */
  meta_status: z.string().nullable(),
  disable_reason: z.string().nullable(),
  /** The account-wide spend cap set in Meta, when one is set. */
  spend_cap: Money.nullable(),
  amount_spent: Money.nullable(),
  /** Granted Meta permissions, e.g. ads_management, ads_read. */
  permissions: z.array(z.string()),
  /** Rejections Meta reported recently. */
  recent_rejections: z.array(AdRejectionSchema),
  /** Set while the tenant-wide emergency stop is on: no ad can run. */
  emergency_stop: EmergencyStopSchema.nullable(),
  checked_at: isoDateTime,
});
export type AdAccount = z.infer<typeof AdAccountSchema>;

/* ---------- Site presets and eligible posts (NRC-52/53) ---------- */

const SitePresetSchema = z.object({
  preset_id: z.string(),
  label: z.string().transform(stagingLabel),
  /** Radius around the site, in miles. */
  radius_mi: z.number(),
});
export type SitePreset = z.infer<typeof SitePresetSchema>;

const EligiblePostSchema = z.object({
  publication_id: z.string(),
  creative_id: z.string(),
  creative_version: z.number().int(),
  study_id: z.string(),
  study_title: z.string().transform(stagingLabel),
  /** IRB approval number on the study; null blocks running it as an ad. */
  irb_number: z.string().nullable(),
  /** The study's approved age range; the audience must stay inside it. */
  study_min_age: z.number().int().nullable(),
  study_max_age: z.number().int().nullable(),
  caption: z.string(),
  language: z.enum(['en', 'es']),
  page_name: z.string().transform(stagingLabel),
  published_at: isoDateTime,
  permalink: z.string().nullable(),
  /** Campaigns already made from this post. */
  campaigns: z.number().int(),
});
export type EligiblePost = z.infer<typeof EligiblePostSchema> & Record<string, unknown>;

/* ---------- Campaigns (NRC-52/54) ---------- */

/** PENDING_ACTIVATION: created paused, waiting for a second person. */
export const CampaignStatus = z.enum(['PENDING_ACTIVATION', 'ACTIVE', 'PAUSED', 'STOPPED', 'COMPLETED', 'REJECTED', 'UNKNOWN']);
export type CampaignStatus = z.infer<typeof CampaignStatus>;

/** A change that waits for a second person with approval:decide. */
export const ChangeKind = z.enum(['ACTIVATE', 'PAUSE', 'RESUME', 'BUDGET']);
export type ChangeKind = z.infer<typeof ChangeKind>;

const BudgetSchema = z.object({
  type: z.enum(['DAILY', 'LIFETIME']),
  amount: Money,
});
export type Budget = z.infer<typeof BudgetSchema>;

const PendingChangeSchema = z.object({
  change_id: z.string(),
  kind: ChangeKind,
  /** Only for BUDGET. */
  new_budget: BudgetSchema.nullable(),
  requested_by: z.string(),
  requested_at: isoDateTime,
  note: z.string().nullable(),
  /** The signed-in person asked for it, so they cannot approve it. */
  is_own: z.boolean(),
});
export type PendingChange = z.infer<typeof PendingChangeSchema>;

/** Freshness of the synced figures, like the NRC-45 source freshness. */
export const SyncFreshness = z.enum(['FRESH', 'STALE', 'UNAVAILABLE']);
export type SyncFreshness = z.infer<typeof SyncFreshness>;

const ResultsSchema = z.object({
  spend: Money,
  impressions: z.number().int(),
  clicks: z.number().int(),
  /** What Meta counts as a result for this campaign (e.g. link clicks, leads). */
  results: z.number().int(),
  result_label: z.string(),
  last_synced_at: isoDateTime.nullable(),
  freshness: SyncFreshness,
  /** Spend runs ahead of the budget for the days passed. */
  pacing_alert: z.boolean(),
});
export type CampaignResults = z.infer<typeof ResultsSchema>;

const AuditSchema = z.object({
  at: isoDateTime,
  actor: z.string(),
  action: z.string(),
});
export type AuditEntry = z.infer<typeof AuditSchema>;

const CampaignSchema = z.object({
  campaign_id: z.string(),
  name: z.string(),
  status: CampaignStatus,
  /** Why it is in this status, in words (rejected by Meta, study closed, emergency stop). */
  status_reason: z.string().nullable(),
  study_id: z.string(),
  study_title: z.string().transform(stagingLabel),
  irb_number: z.string().nullable(),
  source_post: z.object({
    publication_id: z.string(),
    creative_id: z.string(),
    creative_version: z.number().int(),
    caption: z.string(),
    page_name: z.string().transform(stagingLabel),
    permalink: z.string().nullable(),
  }),
  audience: z.object({
    site_preset: SitePresetSchema,
    age_min: z.number().int(),
    age_max: z.number().int(),
    language: z.enum(['en', 'es']),
  }),
  budget: BudgetSchema,
  currency: z.string(),
  start_date: isoDate,
  end_date: isoDate.nullable(),
  /** This study's monthly ad cap and what is used this month. */
  monthly_cap: z.object({ cap: Money, used: Money }).nullable(),
  results: ResultsSchema,
  pending_change: PendingChangeSchema.nullable(),
  created_by: z.string(),
  created_at: isoDateTime,
  updated_at: isoDateTime,
});
export type Campaign = z.infer<typeof CampaignSchema> & Record<string, unknown>;

const CampaignDetailSchema = CampaignSchema.extend({ audit: z.array(AuditSchema) });
export type CampaignDetail = z.infer<typeof CampaignDetailSchema>;

const pageOf = <S extends z.ZodType>(item: S) => z.object({
  items: z.array(item),
  total: z.number().int(),
  page: z.number().int(),
  page_size: z.number().int(),
});

const CampaignPageSchema = pageOf(CampaignSchema).extend({
  /** Counts per status for the same filters, for the tabs. */
  counts: z.record(z.string(), z.number().int()),
});
export type CampaignPage = z.infer<typeof CampaignPageSchema>;

const EligiblePageSchema = pageOf(EligiblePostSchema);
export type EligiblePage = z.infer<typeof EligiblePageSchema>;

/* ---------- Rule check (NRC-53) ---------- */

/** One broken rule, with the evidence behind it, like the NRC-19 findings. */
const ViolationSchema = z.object({
  rule_id: z.string(),
  rule_title: z.string(),
  /** Which input broke it: audience, copy, study or budget. */
  field: z.enum(['audience', 'copy', 'study', 'budget', 'dates']),
  message: z.string(),
  /** The words or values that matched the rule. */
  evidence: z.string(),
  source: z.string().nullable(),
});
export type Violation = z.infer<typeof ViolationSchema>;

const RuleCheckSchema = z.object({
  allowed: z.boolean(),
  violations: z.array(ViolationSchema),
});
export type RuleCheck = z.infer<typeof RuleCheckSchema>;

/* ---------- Requests ---------- */

export interface CampaignDraft {
  publication_id: string;
  site_preset_id: string;
  age_min: number;
  age_max: number;
  language: 'en' | 'es';
  budget: Budget;
  start_date: string;
  end_date: string | null;
}

export interface EligibleQuery {
  q?: string;
  /** One post, when "Run as ad" is opened from that publication. Empty page when it may not run as an ad. */
  publication_id?: string;
  page: number;
  page_size: number;
}

export const CAMPAIGN_SORTS = ['updated_at', 'spend', 'start_date', 'name'] as const;
export type CampaignSort = (typeof CAMPAIGN_SORTS)[number];

export interface CampaignQuery {
  status?: CampaignStatus | 'NEEDS_APPROVAL';
  study_id?: string;
  site_preset_id?: string;
  q?: string;
  from?: string;
  to?: string;
  sort?: string;
  page: number;
  page_size: number;
}

const qs = (o: object): string => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const adsApi = {
  account: (signal?: AbortSignal): Promise<AdAccount> => http.get('/ads/account', AdAccountSchema, { signal }),
  sitePresets: (signal?: AbortSignal): Promise<SitePreset[]> => http.get('/ads/site-presets', z.array(SitePresetSchema), { signal }),
  /** Published, approved Facebook Page posts that may run as an ad. */
  eligiblePosts: (q: EligibleQuery, signal?: AbortSignal): Promise<EligiblePage> =>
    http.get(`/ads/eligible-posts${qs(q)}`, EligiblePageSchema, { signal }),
  campaigns: (q: CampaignQuery, signal?: AbortSignal): Promise<CampaignPage> => http.get(`/ads/campaigns${qs(q)}`, CampaignPageSchema, { signal }),
  campaign: (id: string, signal?: AbortSignal): Promise<CampaignDetail> => http.get(`/ads/campaigns/${encodeURIComponent(id)}`, CampaignDetailSchema, { signal }),
  /** Runs the NRC-53 audience and copy rules without creating anything. */
  check: (draft: CampaignDraft): Promise<RuleCheck> => http.post('/ads/campaigns/check', RuleCheckSchema, draft),
  /** Creates the campaign PAUSED (PENDING_ACTIVATION). 422 AD_RULES_FAILED carries the violations in details. */
  create: (draft: CampaignDraft, idempotencyKey: string): Promise<CampaignDetail> =>
    http.post('/ads/campaigns', CampaignDetailSchema, draft, { idempotencyKey }),
  /** Asks for activate, pause, resume or a budget change; a second person decides. */
  requestChange: (id: string, body: { kind: ChangeKind; new_budget?: Budget; note?: string }): Promise<CampaignDetail> =>
    http.post(`/ads/campaigns/${encodeURIComponent(id)}/changes`, CampaignDetailSchema, body),
  decide: (id: string, changeId: string, decision: 'approve' | 'reject', note?: string): Promise<CampaignDetail> =>
    http.post(`/ads/campaigns/${encodeURIComponent(id)}/changes/${encodeURIComponent(changeId)}/${decision}`, CampaignDetailSchema, { note }),
  /** Pauses every campaign in the organisation at once. No second person needed. */
  emergencyStop: (reason: string): Promise<AdAccount> => http.post('/ads/emergency-stop', AdAccountSchema, { reason }),
  liftEmergencyStop: (): Promise<AdAccount> => http.post('/ads/emergency-stop/lift', AdAccountSchema),
};

/* ---------- Formatting ---------- */

export const fmtMoney = (amount: string, currency = 'USD'): string =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: 2 }).format(Number(amount));

export const fmtCount = (n: number): string => n.toLocaleString('en-US');
