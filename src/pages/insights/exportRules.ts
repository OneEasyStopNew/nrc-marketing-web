import type { AnalyticsExportRead } from '@/api/analyticsExports';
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
  const study = f.study_id ? studyTitle(f.study_id) ?? t('One study') : t('All studies ({count})', { count: e.study_count });
  return `${t('{from} to {to} ({zone})', { from: f.from_date, to: f.to_date, zone: f.time_zone })} · ${study} · ${String(e.format).toUpperCase()}`;
}

/** The word on the Export button while an export is open in the address. */
export function buttonText(e: AnalyticsExportRead | undefined, t: Tx = plainTx): string {
  if (!e) return t('Export');
  if (e.state === 'queued' || e.state === 'running') return t('Export: preparing');
  if (e.state === 'ready') return t('Export: ready');
  return t('Export');
}
