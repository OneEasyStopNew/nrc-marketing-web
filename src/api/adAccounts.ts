import { z } from 'zod';
import { ApiError } from './errors';
import { http, requestWithMeta } from './http';
import * as S from './schemas.gen';

/**
 * The Meta ad account of a social set (NRC-51, API PR #55). One ad account per social set.
 * Connect: start an ads login (it asks Meta only for business_management, ads_read and
 * ads_management), send the browser to `authorization_url`, and Meta returns to
 * `{web app}{return_path}?meta_connection=<id>&meta_connect=select_accounts|failed`. Then read the
 * login, bind the ad account the person picks, and check its health. Every call needs
 * membership:manage (administrator). Nothing here creates or spends on Meta, and tokens never
 * reach the browser. Responses are checked against the generated schemas.
 */

export type SocialSetPage = S.SocialSetPage;
export type SocialSetRead = S.SocialSetRead;
export type MetaAdsConnectionRead = S.MetaAdsConnectionRead;
export type AdAccountFacts = S.AdAccountFacts;
/**
 * Payment state of the ad account (NRC-62, Prabhu's API PR 84, not merged yet): Meta's account
 * status and the spend against the account spending limit, plus billing_url to Meta's billing
 * settings. Read only: Marketing never adds or moves money. Optional until PR 84 ships, so the
 * page reads an API without it as "not reported".
 */
export const PaymentState = z.enum(['OK', 'PAYMENT_FAILED', 'UNDER_REVIEW', 'DISABLED', 'CLOSED', 'UNKNOWN']);
export type PaymentState = z.infer<typeof PaymentState>;
export const AdAccountPayment = z.object({
  state: PaymentState,
  message: z.string().nullable(),
  spend_cap: z.number().int().nullable(),
  amount_spent: z.number().int(),
  remaining_before_cap: z.number().int().nullable(),
  cap_used_pct: z.number().int().nullable(),
  near_cap: z.boolean(),
  billing_url: z.string(),
});
export type AdAccountPayment = z.infer<typeof AdAccountPayment>;
const AdAccountRead = S.SocialSetAdAccountRead.extend({ payment: AdAccountPayment.nullable().default(null) });
const HealthRead = S.AdAccountHealthRead.extend({ ad_account: AdAccountRead });
export type SocialSetAdAccountRead = z.infer<typeof AdAccountRead>;
export type AdAccountHealthRead = z.infer<typeof HealthRead>;
export type RejectedAdRead = S.RejectedAdRead;
export type AdAccountBindRequest = S.AdAccountBindRequest;

const idOf = (id: string): string => {
  if (id.trim() === '' || id.includes('/') || id.includes('\\') || id.includes('..')) throw new ApiError(404);
  return encodeURIComponent(id);
};
const adAccount = (setId: string, action = ''): string => `/social-sets/${idOf(setId)}/ad-account${action ? `/${action}` : ''}`;

/** Social sets are few (one per brand or region); the API's largest page is 100. */
export const SOCIAL_SET_PAGE = 100;

export const adAccountsApi = {
  /** The social sets the caller can see (administrators see every set), first page. */
  socialSets: (signal?: AbortSignal): Promise<S.SocialSetPage> =>
    http.get('/social-sets', S.SocialSetPage, { query: { limit: SOCIAL_SET_PAGE }, signal }),

  /** Starts the ads login (201). Send the browser to `authorization_url`. */
  connectStart: async (returnPath: string, idempotencyKey: string): Promise<S.MetaConnectStarted> =>
    (await requestWithMeta('POST', '/integrations/meta/ads/connect', S.MetaConnectStarted, { body: { return_path: returnPath }, idempotencyKey })).data,

  /** The ad accounts a finished ads login offers. Only the administrator who started it can read it. */
  connection: async (connectionId: string, signal?: AbortSignal): Promise<S.MetaAdsConnectionRead> =>
    http.get(`/integrations/meta/ads/connections/${idOf(connectionId)}`, S.MetaAdsConnectionRead, { signal }),

  /** The set's ad account as stored at the last bind or check. 404 NOT_FOUND: the set has none. */
  get: async (setId: string, signal?: AbortSignal): Promise<SocialSetAdAccountRead> =>
    http.get(adAccount(setId), AdAccountRead, { signal }),

  /** Binds one ad account of the login to the set; binding again replaces it. A login binds once. */
  bind: async (setId: string, body: S.AdAccountBindRequest, idempotencyKey: string): Promise<SocialSetAdAccountRead> =>
    (await requestWithMeta('PUT', adAccount(setId), AdAccountRead, { body, idempotencyKey })).data,

  /** Health check: asks Meta for access, account status and recently rejected ads. 503: Meta did not answer, nothing changed. */
  check: async (setId: string, idempotencyKey: string): Promise<AdAccountHealthRead> =>
    (await requestWithMeta('POST', adAccount(setId, 'check'), HealthRead, { idempotencyKey })).data,

  /** Unbinds the ad account and forgets its token. It stays listed as DISCONNECTED; ads on Meta are not touched. */
  disconnect: async (setId: string, idempotencyKey: string): Promise<SocialSetAdAccountRead> =>
    (await requestWithMeta('POST', adAccount(setId, 'disconnect'), AdAccountRead, { idempotencyKey })).data,
};
