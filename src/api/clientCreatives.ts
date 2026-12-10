import { ApiError } from './errors';
import { http, requestWithMeta } from './http';
import * as S from './schemas.gen';
import type { Channel, Language } from './session';

/**
 * Checking a post the client already made, without generating anything (NRC-40, frontend NRC-41).
 *
 * A client creative is the client's own caption plus READY uploads of the same study (NRC-3,
 * api/uploads.ts). It is origin CLIENT_UPLOAD and workflow_mode VALIDATION_ONLY. Every version is
 * kept: a manual replacement or an accepted correction makes a new one and invalidates the reports
 * of the earlier one. A report combines the caption, image, video, disclosure and cross-media
 * checks; a component that is pending, not available, unreadable or without rules blocks
 * readiness. A PASS is never an approval.
 *
 * Correction proposals (NRC-11) and paid regeneration answer "not available" until the backend
 * wires them; the screens show that reason instead of hiding the step.
 */

export type ClientCreative = S.ClientCreativeRead;
export type ClientVersion = S.ClientCreativeVersionRead;
export type ClientMedia = S.ClientMediaRead;
export type ClientReport = S.ValidationReportRead;
export type ReportSummary = S.ValidationReportSummary;
export type ReportComponent = S.ComponentReport;
export type ComponentKind = S.ComponentKind;
export type CorrectionProposal = S.CorrectionProposalRead;
export type CorrectionPage = S.CorrectionProposalPage;
export type RegenerationEstimate = S.RegenerationEstimate;

/** Backend limits (ClientCreativeCreate): the caption in characters, the carousel in images. */
export const CLIENT_CAPTION_MAX = 2200;
export const MAX_IMAGES = 10;
export const NOTE_MAX = 500;
export const REGENERATION_PROMPT_MAX = 4000;

/**
 * A new post. Like a draft, the screen may offer a language or channel the contract does not list
 * yet (api/session.ts LanguageOption); the real API refuses it with a field error until it adds it.
 */
export type ClientCreativeCreate = Omit<S.ClientCreativeCreate, 'language' | 'channel'> & { language: Language; channel: Channel };

/** A post with the ETag to send as If-Match on its next change. */
export interface VersionedCreative {
  creative: ClientCreative;
  etag: string;
}

const versioned = (r: { data: ClientCreative; etag: string | null }): VersionedCreative => ({ creative: r.data, etag: r.etag ?? ifMatch(r.data.version) });

/** The quoted version the API wants in If-Match, e.g. "3". */
export const ifMatch = (version: number): string => `"${version}"`;

/** A new key per intended command; the same key only when retrying that command. */
export const newClientKey = (what: string): string => `${what}_${crypto.randomUUID().replace(/-/g, '')}`;

/** An id is one path segment: anything else is answered as not found without a call. */
const idOf = (id: string): string => {
  if (id.trim() === '' || id.includes('/') || id.includes('\\') || id.includes('..')) throw new ApiError(404);
  return encodeURIComponent(id);
};
const path = (id: string, rest = ''): string => `/client-creatives/${idOf(id)}${rest ? `/${rest}` : ''}`;

export const clientCreativesApi = {
  /** Version 1 from pasted text and uploads. Only from an explicit "Save and check". */
  create: async (body: ClientCreativeCreate, idempotencyKey: string): Promise<VersionedCreative> =>
    versioned(await requestWithMeta('POST', '/client-creatives', S.ClientCreativeRead, { body, idempotencyKey })),

  /** The current version, its content status and the latest report in short. */
  get: async (id: string, signal?: AbortSignal): Promise<VersionedCreative> =>
    versioned(await requestWithMeta('GET', path(id), S.ClientCreativeRead, { signal })),

  /** One saved version as it was. Versions are numbered 1, 2, 3… with no gaps. */
  version: async (id: string, version: number, signal?: AbortSignal): Promise<ClientVersion> =>
    http.get(path(id, `versions/${version}`), S.ClientCreativeVersionRead, { signal }),

  /** A new caption and/or new uploads as the next version, checked at once (see latest_report). 412 when `etag` is stale. */
  replace: async (id: string, etag: string, body: S.ManualReplacement, idempotencyKey: string): Promise<VersionedCreative> =>
    versioned(await requestWithMeta('POST', path(id, 'versions'), S.ClientCreativeRead, { body, etag, idempotencyKey })),

  /** Checks one version into one combined report. Never generates anything. */
  startReport: async (id: string, version: number, idempotencyKey: string): Promise<ClientReport> =>
    (await requestWithMeta('POST', path(id, 'validation-reports'), S.ValidationReportRead, { body: { version }, idempotencyKey })).data,

  report: async (id: string, reportId: string, signal?: AbortSignal): Promise<ClientReport> =>
    http.get(path(id, `validation-reports/${idOf(reportId)}`), S.ValidationReportRead, { signal }),

  /** Collects the pending components of a RUNNING report; a settled report comes back as it is. */
  refreshReport: async (id: string, reportId: string): Promise<ClientReport> =>
    http.post(path(id, `validation-reports/${idOf(reportId)}/refresh`), S.ValidationReportRead),

  /** Proposals for a version (the current one by default); `available` is false until NRC-11 is wired. */
  proposals: async (id: string, q: { version?: number; cursor?: string; limit?: number } = {}, signal?: AbortSignal): Promise<CorrectionPage> =>
    http.get(path(id, 'correction-proposals'), S.CorrectionProposalPage, { query: { version: q.version, cursor: q.cursor, limit: q.limit }, signal }),

  /** Asks NRC-11 for corrections of the current report's findings (501 while not available). */
  requestProposals: async (id: string, idempotencyKey: string): Promise<CorrectionPage> =>
    (await requestWithMeta('POST', path(id, 'correction-proposals'), S.CorrectionProposalPage, { idempotencyKey })).data,

  /** Makes the next version from the proposal and checks it; the original is kept. If-Match is the proposal's base version. */
  accept: async (id: string, proposalId: string, baseVersion: number, note: string | null, idempotencyKey: string): Promise<S.CorrectionAccepted> =>
    (await requestWithMeta('POST', path(id, `correction-proposals/${idOf(proposalId)}/accept`), S.CorrectionAccepted, {
      body: { note }, etag: ifMatch(baseVersion), idempotencyKey,
    })).data,

  /** The content stays as it is. */
  reject: async (id: string, proposalId: string, note: string | null, idempotencyKey: string): Promise<CorrectionProposal> =>
    (await requestWithMeta('POST', path(id, `correction-proposals/${idOf(proposalId)}/reject`), S.CorrectionProposalRead, { body: { note }, idempotencyKey })).data,

  /** The most a paid regeneration may cost, shown before the opt-in. Calls no provider. */
  estimate: async (id: string, signal?: AbortSignal): Promise<RegenerationEstimate> =>
    http.get(path(id, 'regeneration-estimate'), S.RegenerationEstimate, { signal }),

  /** The paid opt-in for one media item, with the estimate that was shown (501 while not available). */
  regenerate: async (id: string, etag: string, body: S.RegenerationRequestCreate, idempotencyKey: string): Promise<S.RegenerationAccepted> =>
    (await requestWithMeta('POST', path(id, 'regeneration-requests'), S.RegenerationAccepted, { body, etag, idempotencyKey })).data,
};
