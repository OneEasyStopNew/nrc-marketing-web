import { z } from 'zod';
import { ApiError } from './errors';
import { http, requestWithMeta } from './http';
import * as S from './schemas.gen';

/**
 * Meta ads (backend NRC-52 and NRC-54, in API main since 7 Dec 2026).
 *
 * An ad run takes a published, approved Facebook post and runs it as a Meta ad. It is created
 * PAUSED; a second person with approval:decide activates it. Commands that change a run send
 * If-Match with the run's version, except pause and reconcile (stopping spend never waits for a
 * reload). The emergency stop pauses every ad of the organisation.
 *
 * Money: run budgets and study caps are whole numbers in the basic unit (cents for USD); the
 * spend reports (ad-spend, ad-campaigns, ads) send decimal strings in major units ("212.35").
 */

/**
 * Dinesh's API PR #96 adds may_be_spending (the ad may still deliver) and operator_action (a person
 * has to act, e.g. PAUSE_IN_ADS_MANAGER). An API before #96 sends neither, so both are read as optional.
 */
export const AdRunIn = S.AdRunRead.extend({ may_be_spending: z.boolean().optional(), operator_action: S.AdOperatorAction.nullable().optional() });
export const AdRunPageIn = S.AdRunPage.extend({ items: z.array(AdRunIn) });
export type AdRun = z.infer<typeof AdRunIn>;
export type AdRunPage = z.infer<typeof AdRunPageIn>;
export type AdRunState = S.AdRunState;
export type AdRunCreate = S.AdRunCreate;
export type AdRunEvent = S.AdRunEventList['items'][number];
export type AdControls = S.AdControlsRead;
/**
 * NRC-65 (Dinesh's API branch feature/NRC-65-irb-optional, not merged yet): the IRB number is
 * optional, so a study may have null. Read leniently now; the write sends null when it is blank.
 * An API before that change refuses a blank IRB number, and the page shows its message.
 */
/**
 * NRC-63 (Dinesh's API PR #86, feature/NRC-63-apply-link, not merged yet): a study may have an apply
 * page (`apply_url`) that its ads send people to with a campaign code. Missing on an API before #86,
 * so it reads as null. The write sends it only when there is one to set or clear: an API before #86
 * refuses unknown fields (RequestModel, extra="forbid").
 */
const StudyAdSettingsRead = S.StudyAdSettingsRead.extend({
  irb_number: z.string().nullable(),
  apply_url: z.string().nullable().default(null),
});
export type StudyAdSettings = z.infer<typeof StudyAdSettingsRead>;
export type StudyAdSettingsWrite = Omit<S.StudyAdSettingsWrite, 'irb_number'> & { irb_number: string | null; apply_url?: string | null };

/**
 * What one ad brought in (NRC-63, PR #86: GET /ad-runs/{id}/results), from NRC-54's synced Meta
 * figures. `spend` is a decimal string in major units ("10.35"). `leads` stays null until NRC's apply
 * form passes the campaign code through; read leniently so a later number does not break the page.
 * An API before #86 answers 404.
 */
/**
 * NRC-54 recruitment figures (Dinesh's API branch feature/NRC-54-recruitment-results): leads,
 * screened and enrolled that NRC imports per campaign code. NOT_REPORTED (all counts null) until
 * recruitment is live, which is the answer for 15 Dec. An API before the branch sends none, and an
 * object this page cannot read is treated the same, so the spend figures always load.
 */
const RecruitmentIn = z.object({
  status: z.enum(['REPORTED', 'NOT_REPORTED']),
  enrolled: z.number().int().nonnegative().nullable(),
}).optional().catch(undefined);
export type Recruitment = z.infer<typeof RecruitmentIn>;
const AdSpendSummaryIn = S.AdSpendSummaryRead.extend({ recruitment: RecruitmentIn });

const AdRunResultsRead = z.object({
  ad_run_id: z.string(),
  publication_id: z.string(),
  apply_url: z.string().nullable(),
  campaign_code: z.string().nullable(),
  currency: z.string(),
  spend: z.union([z.string(), z.number()]).transform(String),
  impressions: z.number().int().nonnegative(),
  clicks: z.number().int().nonnegative(),
  days_synced: z.number().int().nonnegative(),
  first_day: z.string().nullable(),
  last_day: z.string().nullable(),
  last_synced_at: z.string().nullable(),
  leads: z.number().int().nonnegative().nullable().catch(null),
  recruitment: RecruitmentIn,
});
export type AdRunResults = z.infer<typeof AdRunResultsRead>;
export type AdSpendSummary = z.infer<typeof AdSpendSummaryIn>;
export type AdCampaignPage = S.AdCampaignPage;
export type AdCampaign = S.AdCampaignPage['items'][number];
export type AdPage = S.AdPage;
export type AdSpendSync = S.AdSpendSyncRequestRead;

const idOf = (id: string): string => {
  if (id.trim() === '' || id.includes('/') || id.includes('\\') || id.includes('..')) throw new ApiError(404);
  return encodeURIComponent(id);
};
const ifMatch = (version: number): string => `"${version}"`;
const run = (id: string, action = ''): string => `/ad-runs/${idOf(id)}${action ? `/${action}` : ''}`;
const set = (id: string, rest: string): string => `/social-sets/${idOf(id)}/${rest}`;

/** A new key per "Run as ad" click; the same key when retrying that same click. */
export const newAdRunKey = (): string => `adrun_${crypto.randomUUID().replace(/-/g, '')}`;

export interface AdRunQuery {
  state?: AdRunState;
  studyId?: string;
  /** `next_before` of the last page: the next (older) page. */
  before?: string;
  limit?: number;
}

/** Days in the ad account's time zone, `to` inclusive, at most 93 days. */
export interface SpendWindow { from: string; to: string }
export interface SpendPageQuery extends SpendWindow { cursor?: string; limit?: number }

const versioned = (fn: string) => async (id: string, version: number): Promise<AdRun> =>
  http.post(run(id, fn), AdRunIn, undefined, { etag: ifMatch(version) });

export const adRunsApi = {
  /** 201 PAUSED, or FAILED / UNKNOWN when a Meta step went wrong (not an error). */
  create: (body: AdRunCreate, idempotencyKey: string): Promise<AdRun> =>
    http.post('/ad-runs', AdRunIn, body, { idempotencyKey }),
  /** Newest first, keyset paged. Reading never calls Meta. */
  list: (q: AdRunQuery = {}, signal?: AbortSignal): Promise<AdRunPage> =>
    http.get('/ad-runs', AdRunPageIn, { query: { state: q.state, study_id: q.studyId, before: q.before, limit: q.limit }, signal }),
  get: async (id: string, signal?: AbortSignal): Promise<AdRun> => http.get(run(id), AdRunIn, { signal }),
  /** Who did what and when; a null actor is the system (auto-pause). */
  events: async (id: string, signal?: AbortSignal): Promise<S.AdRunEventList> => http.get(run(id, 'events'), S.AdRunEventList, { signal }),
  /** NRC-63 (PR #86): spend, impressions and clicks of the run's ad. 404 on an API before #86. */
  results: async (id: string, signal?: AbortSignal): Promise<AdRunResults> => http.get(run(id, 'results'), AdRunResultsRead, { signal }),

  /** Second person, approval:decide, not the creator. */
  activate: versioned('activate'),
  /** Same rules as activate. */
  resume: versioned('resume'),
  /** FAILED only: continues from the step that failed. */
  retry: versioned('retry'),
  /** Second person, not the requester; applies it on Meta. */
  approveBudget: versioned('budget-change/approve'),
  /** An approver, or the requester withdrawing it. Nothing goes to Meta. */
  rejectBudget: versioned('budget-change/reject'),
  /** The new budget in cents; same budget type as the run. Waits for a second person. */
  requestBudget: async (id: string, version: number, budgetAmount: number): Promise<AdRun> =>
    http.post(run(id, 'budget-change'), AdRunIn, { budget_amount: budgetAmount }, { etag: ifMatch(version) }),
  /** No If-Match: stopping spend never waits for a reload. */
  pause: async (id: string): Promise<AdRun> => http.post(run(id, 'pause'), AdRunIn),
  /** UNKNOWN only: asks Meta, never sends again. */
  reconcile: async (id: string): Promise<AdRun> => http.post(run(id, 'reconcile'), AdRunIn),
};

export const adControlsApi = {
  /** ads_mode (off, simulator, live) decides whether ad buttons show; stopped blocks activation. */
  get: (signal?: AbortSignal): Promise<AdControls> => http.get('/ad-controls', S.AdControlsRead, { signal }),
  /** Pauses every ad of the organisation on Meta. The reason is 1 to 500 characters. */
  stop: (reason: string): Promise<AdControls> => http.post('/ad-controls/stop', S.AdControlsRead, { reason }),
  /** Lifts the stop; nothing is resumed. */
  lift: (): Promise<AdControls> => http.post('/ad-controls/lift', S.AdControlsRead),
};

export const studyAdSettingsApi = {
  /** 404 when none are set yet: an ad cannot run until an administrator sets them. */
  get: async (studyId: string, signal?: AbortSignal): Promise<StudyAdSettings> =>
    (await requestWithMeta('GET', `/studies/${idOf(studyId)}/ad-settings`, StudyAdSettingsRead, { signal })).data,
  /** The first write has no version; later ones send the version the form was opened with. */
  put: async (studyId: string, body: StudyAdSettingsWrite, version: number | null): Promise<StudyAdSettings> =>
    requestWithMeta('PUT', `/studies/${idOf(studyId)}/ad-settings`, StudyAdSettingsRead, { body, ...(version == null ? {} : { etag: ifMatch(version) }) })
      .then((r) => r.data),
};

const windowQuery = (q: SpendPageQuery | SpendWindow) => ({
  from_date: q.from, to_date: q.to, cursor: 'cursor' in q ? q.cursor : undefined, limit: 'limit' in q ? q.limit : undefined,
});

/** Administrators only. Figures are from the last sync (about every hour); nothing here calls Meta. */
export const adSpendApi = {
  summary: async (setId: string, w: SpendWindow, signal?: AbortSignal): Promise<AdSpendSummary> =>
    http.get(set(setId, 'ad-spend'), AdSpendSummaryIn, { query: windowQuery(w), signal }),
  campaigns: async (setId: string, q: SpendPageQuery, signal?: AbortSignal): Promise<AdCampaignPage> =>
    http.get(set(setId, 'ad-campaigns'), S.AdCampaignPage, { query: windowQuery(q), signal }),
  /** `campaignId` is Meta's campaign id (digits). */
  ads: async (setId: string, campaignId: string, q: SpendPageQuery, signal?: AbortSignal): Promise<AdPage> =>
    http.get(set(setId, `ad-campaigns/${idOf(campaignId)}/ads`), S.AdPage, { query: windowQuery(q), signal }),
  /** 202: the set is synced first on the next run (every 15 minutes). 429 AD_SPEND_SYNC_TOO_SOON: wait. */
  sync: async (setId: string): Promise<AdSpendSync> => http.post(set(setId, 'ad-spend/sync'), S.AdSpendSyncRequestRead),
};
