import type { AnalyticsExportRead, ExportFormat } from '@/api/analyticsExports';
import type { AnalyticsQuery } from '@/api/analytics';
import { isApiError } from '@/api/errors';
import { plainTx, type Tx } from '@/pages/create/tx';

/** Why a build failed, in plain words (API #114 failure_code); a code this web does not know is shown as itself. */
export function failureText(code: string | null, t: Tx = plainTx): string {
  switch (code) {
    case 'STORAGE_UNAVAILABLE': return t('The file could not be saved.');
    case 'ATTEMPTS_EXHAUSTED': return t('Building the file failed several times.');
    case null: return t('The file was not built.');
    default: return t('The file was not built ({code}).', { code });
  }
}

/** A file size the way people read it: 48213 bytes is "47 KB". */
export function sizeText(bytes: number | null): string | null {
  if (bytes == null) return null;
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1_048_576) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

/** What one export covers, from the filters the API fixed when it was asked for. */
export function coverText(e: AnalyticsExportRead, studyTitle: (id: string) => string | undefined, t: Tx = plainTx): string {
  const f = e.filters;
  const study = f.study_id ? studyTitle(f.study_id) ?? t('One study') : e.study_count === 1 ? t('All studies (1)') : t('All studies ({n})', { n: e.study_count });
  return t('{from} to {to} ({zone}) · {study} · {format}', { from: f.from_date, to: f.to_date, zone: f.time_zone, study, format: String(e.format).toUpperCase() });
}

/** The word on the Export button while an export is open in the address. */
export function buttonText(e: AnalyticsExportRead | undefined, t: Tx = plainTx): string {
  if (!e) return t('Export');
  if (e.state === 'queued' || e.state === 'running') return t('Export: preparing');
  if (e.state === 'ready') return t('Export: ready');
  return t('Export');
}

/** The idempotency key of one export attempt, with the request it was made for. */
export interface ExportAttempt { fingerprint: string; key: string }

/** What makes two export requests the same: who asks, for which tenant, the filters and the format. */
export function exportFingerprint(tenantId: string, userSub: string, q: AnalyticsQuery, format: ExportFormat): string {
  return JSON.stringify([tenantId, userSub, q.from_date, q.to_date, q.time_zone, q.study_id ?? null, format]);
}

/**
 * The attempt to send. An unresolved attempt with the same request keeps its key, so a retry after
 * a lost response replays the first export (API #114) instead of queuing a second one. A changed
 * request, or no unresolved attempt, gets a new key.
 */
export function attemptFor(unresolved: ExportAttempt | null, fingerprint: string, newKey: () => string): ExportAttempt {
  return unresolved?.fingerprint === fingerprint ? unresolved : { fingerprint, key: newKey() };
}

/**
 * Whether a failed start settles the attempt, so the next export gets a new key: the API refused
 * it (a 4xx: nothing was queued). A lost response, a network failure, a timeout, a 5xx or an answer
 * the app could not read leaves it open: the server may have queued the export, so the retry must
 * carry the same key. Success needs no check: the caller clears the attempt then.
 */
export function startSettled(error: unknown): boolean {
  return isApiError(error) && error.status >= 400 && error.status < 500 && error.status !== 408;
}
