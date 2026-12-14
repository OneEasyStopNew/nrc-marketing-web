import { z } from 'zod';
import { ApiError } from './errors';
import { http } from './http';

/**
 * Meta policy alerts and the weekly "review Meta's ad rules" reminder (NRC-70, API PR #126).
 * The server opens an alert when its hourly ad spend sync sees Meta disapprove an ad, with Meta's
 * own reasons, so the browser never asks Meta itself. The reminder is kept per login on the server.
 * Capability policy_alert:manage (roles policy_admin and admin). Responses are checked against these
 * schemas, written from the API's contract until the generated schemas include them.
 */

/** What an alert is about. A kind this build does not know yet is shown as a generic Meta alert. */
export const PolicyAlertKind = z.string();

export const PolicyAlertRead = z.object({
  id: z.string(),
  social_set_id: z.string(),
  ad_account_id: z.string(),
  kind: PolicyAlertKind,
  meta_ad_id: z.string(),
  ad_name: z.string(),
  reasons: z.array(z.string()),
  opened_at: z.iso.datetime({ offset: true }),
  last_seen_at: z.iso.datetime({ offset: true }),
  resolved_at: z.iso.datetime({ offset: true }).nullable(),
  dismissed_at: z.iso.datetime({ offset: true }).nullable(),
  dismissed_by: z.string().nullable(),
});
export type PolicyAlertRead = z.infer<typeof PolicyAlertRead>;

export const PolicyReviewLink = z.object({ label: z.string(), url: z.string() });
export type PolicyReviewLink = z.infer<typeof PolicyReviewLink>;

export const PolicyReminderRead = z.object({
  due: z.boolean(),
  last_dismissed_at: z.iso.datetime({ offset: true }).nullable(),
  next_due_at: z.iso.datetime({ offset: true }).nullable(),
});
export type PolicyReminderRead = z.infer<typeof PolicyReminderRead>;

export const PolicyAlertList = z.object({
  items: z.array(PolicyAlertRead),
  next_cursor: z.string().nullable(),
  review_links: z.array(PolicyReviewLink),
  reminder: PolicyReminderRead,
});
export type PolicyAlertList = z.infer<typeof PolicyAlertList>;

/** Home shows the first page: the newest alerts that nobody dismissed. */
export const ALERTS_ON_HOME = 20;

const idOf = (id: string): string => {
  if (id.trim() === '' || id.includes('/') || id.includes('\\') || id.includes('..')) throw new ApiError(404);
  return encodeURIComponent(id);
};

export const policyAlertsApi = {
  /** Open (not dismissed) alerts, newest first, plus the review links and this login's reminder. */
  list: (signal?: AbortSignal): Promise<PolicyAlertList> =>
    http.get('/policy-alerts', PolicyAlertList, { query: { limit: ALERTS_ON_HOME }, signal }),

  /** Hides the alert for everyone in the organisation. Repeating it changes nothing. */
  dismiss: (alertId: string): Promise<PolicyAlertRead> =>
    http.post(`/policy-alerts/${idOf(alertId)}/dismiss`, PolicyAlertRead),

  /** Records that this login reviewed Meta's rules now; the reminder comes back after the interval. */
  dismissReminder: (): Promise<PolicyReminderRead> =>
    http.post('/policy-review-reminder/dismiss', PolicyReminderRead),
};
