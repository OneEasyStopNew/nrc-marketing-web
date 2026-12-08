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

export type GenerationAnalytics = S.GenerationAnalytics;
export type ValidationAnalytics = S.ValidationAnalytics;
export type SocialAnalytics = S.SocialAnalytics;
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
    http.get(`/analytics/generation?${qs(q)}`, S.GenerationAnalytics, { signal }),
  validation: (q: AnalyticsQuery, signal?: AbortSignal): Promise<ValidationAnalytics> =>
    http.get(`/analytics/validation?${qs(q)}`, S.ValidationAnalytics, { signal }),
  social: (q: AnalyticsQuery, signal?: AbortSignal): Promise<SocialAnalytics> =>
    http.get(`/analytics/social?${qs(q)}`, S.SocialAnalytics, { signal }),
};

/** An unavailable figure, told apart by its reason (status has a default and may be missing). */
export const isUnavailable = (x: object): x is Unavailable => 'reason' in x && 'message' in x;
