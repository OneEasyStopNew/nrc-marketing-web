import { z } from 'zod';
import { http } from './http';
import type { AnalyticsQuery } from './analytics';

/**
 * Dashboards export (NRC-46 button, NRC-45 API: Dinesh's API PR #114, not merged). One file of all
 * three analytics reports (generation, validation, social) for the chosen dates and study, built
 * in the background:
 *   POST /analytics/exports            202, state queued (needs Idempotency-Key)
 *   GET  /analytics/exports/{id}       queued, running, ready, failed (failure_code) or expired
 *   GET  /analytics/exports/{id}/download   ready only: a link for a few minutes; 409 before, 410 after
 * Only the person who asked sees an export; at most 3 build at once per organisation (429).
 *
 * The shapes below are #114's contracts/openapi.json, written out by hand because the generated
 * schemas follow API main. Replace them with the generated ones once #114 merges.
 * The download link is short-lived: never store it, log it or put it in an address.
 */

export const ExportFormat = z.enum(['csv', 'json']);
export type ExportFormat = z.infer<typeof ExportFormat>;
const STATES = ['queued', 'running', 'ready', 'failed', 'expired'] as const;
export type ExportState = (typeof STATES)[number] | (string & {});
/** A state this web does not know yet is kept as its text, never a failed read. */
const ExportStateWord = z.enum(STATES).or(z.string()) as unknown as z.ZodType<ExportState, ExportState>;

const instant = z.iso.datetime({ offset: true });

export const AnalyticsExportRead = z.object({
  export_id: z.string(),
  state: ExportStateWord,
  format: ExportFormat.or(z.string()),
  filters: z.object({
    from_date: z.string(),
    to_date: z.string(),
    time_zone: z.string(),
    study_id: z.string().nullable(),
  }),
  study_count: z.number().int(),
  includes_spend: z.boolean(),
  failure_code: z.string().nullable(),
  size_bytes: z.number().int().nullable(),
  checksum_sha256: z.string().nullable(),
  created_at: instant,
  started_at: instant.nullable(),
  completed_at: instant.nullable(),
  expires_at: instant.nullable(),
});
export type AnalyticsExportRead = z.infer<typeof AnalyticsExportRead>;

export const AnalyticsExportDownload = z.object({
  export_id: z.string(),
  format: ExportFormat.or(z.string()),
  file_name: z.string(),
  download_url: z.string(),
  download_url_expires_at: instant,
  size_bytes: z.number().int(),
  checksum_sha256: z.string(),
  expires_at: instant,
});
export type AnalyticsExportDownload = z.infer<typeof AnalyticsExportDownload>;

/** A new key per Start; the API answers a repeated key with the same export. */
export const newExportKey = (): string => `export_${crypto.randomUUID().replace(/-/g, '')}`;

/** Still being built: keep asking. */
export const isBuilding = (e: AnalyticsExportRead): boolean => e.state === 'queued' || e.state === 'running';

const idOf = (id: string): string => encodeURIComponent(id);

export const analyticsExportsApi = {
  start: (q: AnalyticsQuery, format: ExportFormat, idempotencyKey: string): Promise<AnalyticsExportRead> =>
    http.post('/analytics/exports', AnalyticsExportRead,
      { from_date: q.from_date, to_date: q.to_date, time_zone: q.time_zone, study_id: q.study_id ?? null, format }, { idempotencyKey }),
  get: (id: string, signal?: AbortSignal): Promise<AnalyticsExportRead> =>
    http.get(`/analytics/exports/${idOf(id)}`, AnalyticsExportRead, { signal }),
  download: (id: string): Promise<AnalyticsExportDownload> =>
    http.get(`/analytics/exports/${idOf(id)}/download`, AnalyticsExportDownload),
};
