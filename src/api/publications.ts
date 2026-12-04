import { ApiError } from './errors';
import { http, requestWithMeta } from './http';
import * as S from './schemas.gen';

/**
 * Publishing a post to Facebook (NRC-14 and NRC-49, backend PR #52). A publication records the
 * approval it rests on; the backend checks that approval again for the exact account, and the
 * worker checks it once more right before sending. Responses are checked against the generated
 * schemas. Cancel, reschedule and retry send If-Match with the version the person saw.
 */

export type PublicationRead = S.PublicationRead;
export type PublicationSummary = S.PublicationSummary;
export type PublicationAttemptRead = S.PublicationAttemptRead;
export type PublicationPage = S.PublicationPage;
export type PublicationCreate = S.PublicationCreate;
export type PublicationReschedule = S.PublicationReschedule;
export type PublicationReconcile = S.PublicationReconcile;
export type PublicationState = S.PublicationState;
export type PublishingControlsRead = S.PublishingControlsRead;

const isSafeId = (id: string): boolean => id.trim() !== '' && !id.includes('/') && !id.includes('\\') && !id.includes('..');
const idOf = (id: string): string => {
  if (!isSafeId(id)) throw new ApiError(404);
  return encodeURIComponent(id);
};

/** A new key per action the person takes; the same key when retrying that same action. */
export const newPublicationKey = (): string => `publish_${crypto.randomUUID().replace(/-/g, '')}`;

const ifMatch = (version: number): string => `"${version}"`;
const path = (id: string, action?: string): string => `/publications/${idOf(id)}${action ? `/${action}` : ''}`;

export interface PublicationQuery {
  state?: PublicationState;
  creativeId?: string;
  channelAccountId?: string;
  /** `next_before` of the last page: the next (older) page. */
  before?: string;
  limit?: number;
}

export const publicationsApi = {
  /** Records the publication and its first attempt (202). The same key replays the one already made. */
  create: async (body: PublicationCreate, idempotencyKey: string): Promise<PublicationRead> =>
    (await requestWithMeta('POST', '/publications', S.PublicationRead, { body, idempotencyKey })).data,

  /** Newest first, keyset paged: pass `next_before` as `before`. */
  list: (q: PublicationQuery = {}, signal?: AbortSignal): Promise<PublicationPage> =>
    http.get('/publications', S.PublicationPage, {
      query: { state: q.state, creative_id: q.creativeId, channel_account_id: q.channelAccountId, before: q.before, limit: q.limit ?? 50 }, signal,
    }),

  get: async (publicationId: string, signal?: AbortSignal): Promise<PublicationRead> => http.get(path(publicationId), S.PublicationRead, { signal }),

  /** QUEUED or SCHEDULED publications only. */
  reschedule: async (publicationId: string, version: number, body: PublicationReschedule, idempotencyKey: string): Promise<PublicationRead> =>
    (await requestWithMeta('POST', path(publicationId, 'reschedule'), S.PublicationRead, { body, etag: ifMatch(version), idempotencyKey })).data,

  /** Not once the post may be live (SUBMITTING, PROCESSING, UNKNOWN, PUBLISHED). */
  cancel: async (publicationId: string, version: number, idempotencyKey: string): Promise<PublicationRead> =>
    (await requestWithMeta('POST', path(publicationId, 'cancel'), S.PublicationRead, { etag: ifMatch(version), idempotencyKey })).data,

  /** Runs the approval guard and the publish gate again (202). Not for UNKNOWN: reconcile it. */
  retry: async (publicationId: string, version: number, idempotencyKey: string): Promise<PublicationRead> =>
    (await requestWithMeta('POST', path(publicationId, 'retry'), S.PublicationRead, { etag: ifMatch(version), idempotencyKey })).data,

  /** For UNKNOWN: look the Meta ids up again, or record what a person found on the Page (202). */
  reconcile: async (publicationId: string, body: PublicationReconcile, idempotencyKey: string): Promise<PublicationRead> =>
    (await requestWithMeta('POST', path(publicationId, 'reconcile'), S.PublicationRead, { body, idempotencyKey })).data,

  controls: (signal?: AbortSignal): Promise<PublishingControlsRead> => http.get('/publishing-controls', S.PublishingControlsRead, { signal }),

  /** Takes effect on the next dispatch step; nothing is cancelled. */
  pause: async (reason: string, idempotencyKey: string): Promise<PublishingControlsRead> =>
    (await requestWithMeta('POST', '/publishing-controls/pause', S.PublishingControlsRead, { body: { reason }, idempotencyKey })).data,

  /** Due posts are sent again; ones that waited too long are BLOCKED (SCHEDULE_MISSED). */
  resume: async (idempotencyKey: string): Promise<PublishingControlsRead> =>
    (await requestWithMeta('POST', '/publishing-controls/resume', S.PublishingControlsRead, { idempotencyKey })).data,
};
