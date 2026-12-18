import { useEffect, useRef, useState } from 'react';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { useToast, type ToastKind } from '@/components/ui/Toast';
import { creativesApi, currentParts, latestValidation } from '@/api/creatives';
import { isApiError, type ApiError, type ErrorKind } from '@/api/errors';
import { isInProgress, validationsApi } from '@/api/validations';
import { saveFile } from '@/lib/download';
import { useT } from '@/context/LanguageContext';
import { buildValidationReport, validationReportFileName } from '@/pages/validation/report';

/**
 * Downloads the validation evidence report for what the preview shows (NRC-30).
 * It only reads the persisted run through the API; it never starts a model run.
 * Everything happens in the click handler. The report is built from a fresh
 * read of the draft and the run, and is refused when any of them no longer
 * matches the preview, so versions are never mixed.
 */

export interface ReportPreview {
  creativeId: string;
  /** Creative version shown on the preview. */
  version: number;
  /** The run the preview shows, however the preview found it (draft, review package or this tab). */
  runId: string | undefined;
  /** The image the preview shows; its id even when the image itself failed to load. */
  asset: { id: string; checksumSha256: string | null } | undefined;
  /**
   * The other current parts the preview shows (caption, text on the image, image), as run ids in checklist
   * order without `runId`. The report is refused unless the draft still names exactly these (NRC-30).
   */
  partRunIds: readonly string[];
}

interface Notice {
  title: string;
  detail: string;
  tone: ToastKind;
}

const STALE: Notice = {
  title: 'The draft changed while the report was prepared',
  detail: 'Refresh the preview and download the report again.',
  tone: 'waiting',
};
const NO_RESULT: Notice = { title: 'There is no validation result to report', detail: 'Validate the draft first.', tone: 'waiting' };
const STILL_RUNNING: Notice = {
  title: 'The validation is still running',
  detail: 'Download the report once it has finished.',
  tone: 'waiting',
};
const NOT_AVAILABLE_TO_YOU: Notice = {
  title: 'This validation result is not available to you',
  detail: 'It does not exist, or it is not available to you in this organisation.',
  tone: 'blocked',
};
const TRY_AGAIN: Notice = { title: 'The validation report could not be downloaded', detail: 'Try again in a moment.', tone: 'blocked' };

/**
 * One entry per ErrorKind, so a new kind fails typecheck here. Undefined means
 * "no toast": http.ts already handles the 401.
 */
const NOTICE_FOR: Record<ErrorKind, (e: ApiError) => Notice | undefined> = {
  not_implemented: () => ({
    title: 'The validation report is not available yet',
    detail: 'Validation results are not connected in this build.',
    tone: 'waiting',
  }),
  forbidden: () => NOT_AVAILABLE_TO_YOU,
  not_found: () => NOT_AVAILABLE_TO_YOU,
  network: () => TRY_AGAIN,
  unavailable: () => TRY_AGAIN,
  throttled: () => TRY_AGAIN,
  stale: () => STALE,
  unauthenticated: () => undefined,
  // ApiError messages are already generic (they never carry the response body).
  // The API answered in a shape this build doesn't understand: its generic message says to reload.
  contract: (e) => ({ ...TRY_AGAIN, detail: e.message }),
  conflict: (e) => ({ ...TRY_AGAIN, detail: e.message }),
  invalid: (e) => ({ ...TRY_AGAIN, detail: e.message }),
  server: (e) => ({ ...TRY_AGAIN, detail: e.message }),
};

/** The draft read has no timeout of its own; a hung read must not keep the button busy forever. */
export const REPORT_DRAFT_READ_TIMEOUT_MS = 15_000;

/** Abort reason when the preview moves to another draft, version, run or image while a download waits. */
const PREVIEW_CHANGED = 'preview-changed';

/**
 * What the preview shows: a download is only valid for the same draft, version, image and every part's run.
 * The image checksum is left out on purpose: it arrives when the image loads, which is not a change.
 */
const previewKey = (p: ReportPreview): string =>
  [p.creativeId, p.version, p.runId ?? '', p.asset?.id ?? '', ...p.partRunIds].join('|');

const sameRuns = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((id, i) => id === b[i]);

export function useValidationReport(preview: ReportPreview): { download: () => Promise<void>; downloading: boolean } {
  const t = useT();
  const { toast } = useToast();
  const { context } = useSession();
  const { mode } = useAuth();
  const [downloading, setDownloading] = useState(false);
  // A ref, not state: two clicks in the same tick both see the old state value.
  const inFlight = useRef(false);
  const controller = useRef<AbortController | undefined>(undefined);

  const key = previewKey(preview);
  // What the preview shows now, for a download that started on an earlier render.
  const shown = useRef(key);

  // Leaving the page cancels the reads and silences the result: syncs with an external resource (the network).
  useEffect(() => () => controller.current?.abort(), []);
  // The preview moved to another draft, version, run or image without leaving the page (Vishnu, PR #69):
  // a download still waiting is for what it showed before, so it stops and asks for a refresh.
  useEffect(() => {
    shown.current = key;
    controller.current?.abort(PREVIEW_CHANGED);
  }, [key]);

  const show = (n: Notice): void => toast(t(n.title), n.tone, t(n.detail));

  const download = async (): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    const ctl = new AbortController();
    controller.current = ctl;
    const { signal } = ctl;
    const started = key;
    // Stopped because the preview changed: say so. Stopped because the page was left: stay silent.
    const stopped = (): void => {
      if (signal.reason === PREVIEW_CHANGED) show(STALE);
    };
    setDownloading(true);
    try {
      const runId = preview.runId;
      if (!runId) return show(NO_RESULT);
      // A timeout surfaces as a network ApiError (retryable), not as our own abort.
      const { creative } = await creativesApi.get(
        preview.creativeId,
        AbortSignal.any([signal, AbortSignal.timeout(REPORT_DRAFT_READ_TIMEOUT_MS)]),
      );
      if (signal.aborted) return stopped();
      // The preview finds its run and image in the draft, else the review package, else this tab's runs.
      // So only what the draft itself names can contradict the preview; silence in the draft is not a change.
      if (creative.version !== preview.version) return show(STALE);
      if (creative.asset_id && creative.asset_id !== preview.asset?.id) return show(STALE);
      const listed = latestValidation(creative);
      if (listed && listed.validation_run_id !== runId) return show(STALE);

      const run = await validationsApi.get(runId, signal);
      if (signal.aborted) return stopped();
      if (run.validation_run_id !== runId || run.creative_version > creative.version) return show(STALE);
      // An image check of another image would describe a picture the preview no longer shows.
      if (run.asset_id && run.asset_id !== preview.asset?.id) return show(STALE);
      if (isInProgress(run.state)) return show(STILL_RUNNING);

      const study = context.studies.find((s) => s.study_id === creative.study_id);
      const isCurrent = run.is_current && run.creative_version === creative.version;
      // The other parts of this version (caption, text on the image, image), each read fresh, so the
      // report carries every part's result and a passed brief never hides a failed caption (NRC-30).
      // A historical report stays about its own run: parts of a newer version are not mixed in.
      const otherIds = isCurrent ? currentParts(creative).map((p) => p.validation_run_id).filter((id) => id !== runId) : [];
      // A part replaced, added or dropped since the preview read the draft: the report would describe other checks.
      if (isCurrent && !sameRuns(otherIds, preview.partRunIds)) return show(STALE);
      const otherRuns = await Promise.all(otherIds.map((id) => validationsApi.get(id, signal)));
      if (signal.aborted) return stopped();
      for (const [i, other] of otherRuns.entries()) {
        // Each answer must be the run that was asked for, as the preview's own run is checked above.
        if (other.validation_run_id !== otherIds[i]) return show(STALE);
        if (!other.is_current || other.creative_version !== creative.version) return show(STALE);
        if (other.asset_id && other.asset_id !== preview.asset?.id) return show(STALE);
      }
      if (otherRuns.some((other) => isInProgress(other.state))) return show(STILL_RUNNING);
      const draft = { id: creative.id, version: creative.version, studySnapshotVersion: creative.study_snapshot_version };
      const report = buildValidationReport({
        run,
        otherRuns,
        creative: draft,
        study: study ? { title: study.study_title } : undefined,
        tenantName: context.tenant.name,
        asset: preview.asset,
        isCurrent,
        simulation: mode === 'simulation',
        generatedAt: new Date(),
      });
      // Last check before the file is saved: the preview still shows what this report is about.
      if (shown.current !== started) return show(STALE);
      saveFile(validationReportFileName({ creative: draft, run }), new Blob([report], { type: 'text/html;charset=utf-8' }));
      if (isCurrent) {
        toast(t('Validation report for version {n} downloaded', { n: run.creative_version }), 'done', t('It is a draft for review, not an approval.'));
      } else {
        toast(
          t('Historical validation report for version {n} downloaded', { n: run.creative_version }),
          'waiting',
          t('It is not the current result. Validate again for the current version.'),
        );
      }
    } catch (e) {
      // Our own abort: silent when the user left, the refresh notice when the preview changed.
      if (signal.aborted) return stopped();
      if (!isApiError(e)) {
        // Handled here, not rethrown: the caller uses `void download()`, so a rethrow is an unhandled rejection
        // (CLAUDE.local.md). Same dev-only logging as ErrorBoundary; there is no error tracker yet.
        if (import.meta.env.DEV) console.error('Validation report failed', e);
        show(TRY_AGAIN);
        return;
      }
      const notice = NOTICE_FOR[e.kind](e);
      if (notice) show(notice);
    } finally {
      // Still on the page (not aborted, or aborted by a preview change): free the button.
      if (!signal.aborted || signal.reason === PREVIEW_CHANGED) setDownloading(false);
      inFlight.current = false;
    }
  };

  return { download, downloading };
}
