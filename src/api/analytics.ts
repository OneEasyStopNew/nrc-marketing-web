import { z } from 'zod';
import { http } from './http';
import * as S from './schemas.gen';

/**
 * Dashboards (NRC-46) on the analytics API (NRC-45, Dinesh): GET /analytics/generation,
 * /analytics/validation and /analytics/social. Each needs analytics:read; provider spend also
 * needs spend:read, and is answered as unavailable without it.
 *
 * A figure the API cannot give comes as { status: 'unavailable', reason, message, depends_on }:
 * show the message, never a 0. Network figures are per network only and never added up.
 */

/*
 * Dinesh's API PR #101 (NRC-45, feature/NRC-45-meta-engagement, not merged) turns five figures
 * from "always unavailable" into "available, or unavailable": the cost per usable image, image
 * checks, approvals, publications and Meta engagement. The schemas generated from API main accept
 * only the unavailable shape, so on an API with #101 every Dashboards tab would fail to load.
 * These readers take both. Written from #101's contracts/openapi.json and checked on its own
 * samples (__fixtures__/analytics.nrc45.json). Once #101 is in API main, run `npm run gen:api`
 * and use the generated schemas instead.
 */
const available = z.literal('available').optional();
const orUnavailable = <T extends z.ZodTypeAny>(a: T) => z.union([a, S.Unavailable]);

export const CostPerUsableOutput = z.object({
  status: available,
  currency: z.literal('USD').optional(),
  usable_outputs: z.number().int(),
  cost_usd: z.string().nullable(),
});
export const ImageOutcomes = S.InputKindOutcomes.extend({
  assets_checked: z.number().int(),
  assets_passed: z.number().int(),
  reused_runs: z.number().int(),
});
export const ApprovalCounts = z.object({
  status: available,
  approved: z.number().int(),
  approved_creatives: z.number().int(),
  fresh: z.number().int(),
  rejected: z.number().int(),
  changes_requested: z.number().int(),
});
export const PublicationCounts = z.object({
  status: available,
  published: z.number().int(),
  published_by_network: z.array(z.object({ network: S.AnalyticsNetwork, published: z.number().int() })),
  simulated: z.number().int(),
  unknown: z.number().int(),
  in_progress: z.number().int(),
  failed: z.number().int(),
});
export const MetricUnavailableReason = z.enum([
  'UNSUPPORTED_METRIC', 'DATA_DELAYED', 'NOT_COLLECTED_YET', 'PERMISSION_MISSING', 'TOKEN_INVALID', 'TOKEN_UNREADABLE',
  'ACCOUNT_NOT_CONNECTED', 'THROTTLED', 'META_ERROR', 'POST_DELETED', 'STORY_EXPIRED', 'UNSUPPORTED_FORMAT',
]);
export const CollectionError = z.enum(['PERMISSION_MISSING', 'TOKEN_INVALID', 'TOKEN_UNREADABLE', 'ACCOUNT_NOT_CONNECTED', 'THROTTLED', 'META_ERROR']);
const MetricUnit = z.enum(['count', 'milliseconds']);
export const PostMetric = z.object({
  metric: S.CanonicalMetric,
  unit: MetricUnit,
  status: z.enum(['available', 'unavailable']),
  value: z.number().int().nullable(),
  // A reason this build does not know still reads, as "not available".
  reason: z.union([MetricUnavailableReason, z.string()]).nullable(),
  provider_metric: z.string().nullable(),
  collected_at: z.string().nullable(),
});
export const PostFreshness = z.object({
  period: z.literal('lifetime').optional(),
  post_status: z.enum(['ACTIVE', 'DELETED', 'STORY_EXPIRED', 'UNSUPPORTED']).nullable(),
  collected_at: z.string().nullable(),
  last_attempt_at: z.string().nullable(),
  last_error: z.union([CollectionError, z.string()]).nullable(),
  api_version: z.string().nullable(),
  complete: z.boolean(),
});
export const PostEngagement = z.object({
  publication_id: z.string(),
  creative_id: z.string(),
  channel_account_id: z.string(),
  account_name: z.string(),
  network: S.AnalyticsNetwork,
  content_type: z.string(),
  published_at: z.string(),
  published_day: z.string(),
  permalink_url: z.string().nullable(),
  freshness: PostFreshness,
  metrics: z.array(PostMetric),
});
export const MetricTotal = z.object({
  metric: S.CanonicalMetric,
  unit: MetricUnit,
  additive: z.boolean(),
  total: z.number().int().nullable(),
  posts_reporting: z.number().int(),
  posts_unavailable: z.number().int(),
});
const group = { posts: z.number().int(), metrics: z.array(MetricTotal) };
export const SocialEngagement = z.object({
  status: available,
  networks_collected: z.array(S.AnalyticsNetwork),
  posts_total: z.number().int(),
  posts: z.array(PostEngagement),
  by_account: z.array(z.object({ channel_account_id: z.string(), account_name: z.string(), network: S.AnalyticsNetwork, ...group })),
  by_network: z.array(z.object({ network: S.AnalyticsNetwork, ...group })),
  by_day: z.array(z.object({ day: z.string(), network: S.AnalyticsNetwork, ...group })),
});

const GenerationSpendRead = S.GenerationSpend.extend({ cost_per_usable_output: orUnavailable(CostPerUsableOutput) });
export const GenerationAnalyticsRead = S.GenerationAnalytics.extend({ spend: orUnavailable(GenerationSpendRead) });
// ImageOutcomes first: InputKindOutcomes would also match it and drop the asset figures.
export const ValidationAnalyticsRead = S.ValidationAnalytics.extend({ image: z.union([ImageOutcomes, S.InputKindOutcomes, S.Unavailable]) });
export const SocialAnalyticsRead = S.SocialAnalytics.extend({
  approvals: orUnavailable(ApprovalCounts),
  publications: orUnavailable(PublicationCounts),
  engagement: orUnavailable(SocialEngagement),
});

export type GenerationAnalytics = z.infer<typeof GenerationAnalyticsRead>;
export type ValidationAnalytics = z.infer<typeof ValidationAnalyticsRead>;
export type SocialAnalytics = z.infer<typeof SocialAnalyticsRead>;
export type SocialEngagement = z.infer<typeof SocialEngagement>;
export type PostEngagement = z.infer<typeof PostEngagement>;
export type PostMetric = z.infer<typeof PostMetric>;
export type MetricTotal = z.infer<typeof MetricTotal>;
export type AnalyticsSourceRead = S.LiveSource | S.UnavailableSource;
export type Unavailable = S.Unavailable;

/** Local calendar days in the viewer's IANA time zone; to_date is inclusive, at most 366 days. */
export interface AnalyticsQuery {
  from_date: string;
  to_date: string;
  time_zone: string;
  study_id?: string;
}

const qs = (q: AnalyticsQuery): string => {
  const p = new URLSearchParams({ from_date: q.from_date, to_date: q.to_date, time_zone: q.time_zone });
  if (q.study_id) p.set('study_id', q.study_id);
  return p.toString();
};

export const analyticsApi = {
  generation: (q: AnalyticsQuery, signal?: AbortSignal): Promise<GenerationAnalytics> =>
    http.get(`/analytics/generation?${qs(q)}`, GenerationAnalyticsRead, { signal }),
  validation: (q: AnalyticsQuery, signal?: AbortSignal): Promise<ValidationAnalytics> =>
    http.get(`/analytics/validation?${qs(q)}`, ValidationAnalyticsRead, { signal }),
  social: (q: AnalyticsQuery, signal?: AbortSignal): Promise<SocialAnalytics> =>
    http.get(`/analytics/social?${qs(q)}`, SocialAnalyticsRead, { signal }),
};

/** An unavailable figure, told apart by its reason (status has a default and may be missing). */
export const isUnavailable = (x: object): x is Unavailable => 'reason' in x && 'message' in x;
