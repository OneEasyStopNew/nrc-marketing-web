import { useRef, useState, type ReactElement } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@/components/ui/Text';
import { useSession } from '@/auth/AuthProvider';
import type { AnalyticsQuery } from '@/api/analytics';
import { analyticsExportsApi, isBuilding, newExportKey, type AnalyticsExportRead, type ExportFormat } from '@/api/analyticsExports';
import { isApiError } from '@/api/errors';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert, Seg } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { useUrlFilters } from '@/lib/urlState';
import { fmtDateTime } from '@/lib/utils';
import { useT } from '@/context/LanguageContext';
import { pollDelay } from '@/pages/validation/useValidation';
import { attemptFor, buttonText, coverText, exportFingerprint, failureText, sizeText, startSettled, type ExportAttempt } from './exportRules';

const KEYS = ['export'] as const;
const FORMATS: { id: ExportFormat; label: string }[] = [{ id: 'csv', label: 'CSV' }, { id: 'json', label: 'JSON' }];

/** The API's own words for a refusal, or a plain fallback. */
const reason = (e: unknown, fallback: string): string => (isApiError(e) && e.message ? e.message : fallback);

/**
 * Export on Dashboards (NRC-46 on API #114): one file of all three reports for the dates and study
 * chosen, built in the background. The export id sits in the address (?export=…), so a refresh
 * or a tab change picks up the same export: the API has no list of exports to find it again.
 */
export function AnalyticsExport({ query }: { query: AnalyticsQuery }): ReactElement {
  const t = useT();
  const { context, me } = useSession();
  const qc = useQueryClient();
  const [{ export: exportId }, setUrl] = useUrlFilters(KEYS);
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<ExportFormat>('csv');
  const [starting, setStarting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The key of an export attempt that has no answer yet: a retry of the same request sends it again.
  const attempt = useRef<ExportAttempt | null>(null);

  const key = ['analytics-export', context.tenant.tenant_id, exportId] as const;
  const ex = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => analyticsExportsApi.get(exportId ?? '', signal),
    enabled: !!exportId,
    refetchInterval: (q) => (q.state.data && isBuilding(q.state.data) && !q.state.error ? pollDelay(q.state.dataUpdateCount) : false),
    staleTime: 0,
  });
  const current = exportId ? ex.data : undefined;
  const studyTitle = (id: string) => context.studies.find((s) => s.study_id === id)?.study_title;

  const forget = () => { attempt.current = null; setUrl({ export: undefined }); setProblem(null); };
  const start = async () => {
    setStarting(true);
    setProblem(null);
    const sent = attemptFor(attempt.current, exportFingerprint(context.tenant.tenant_id, me.user_id, query, format), newExportKey);
    attempt.current = sent;
    try {
      const made = await analyticsExportsApi.start(query, format, sent.key);
      attempt.current = null;
      qc.setQueryData(['analytics-export', context.tenant.tenant_id, made.export_id], made);
      setUrl({ export: made.export_id });
    } catch (e) {
      if (startSettled(e)) attempt.current = null;
      setProblem(reason(e, t('The export could not be started. Try again.')));
    } finally {
      setStarting(false);
    }
  };
  const download = async () => {
    if (!exportId) return;
    setDownloading(true);
    setProblem(null);
    try {
      const d = await analyticsExportsApi.download(exportId);
      // The link works for a few minutes only: used at once, never kept.
      const a = document.createElement('a');
      a.href = d.download_url;
      a.download = d.file_name;
      a.rel = 'noopener noreferrer';
      a.target = '_blank';
      a.click();
    } catch (e) {
      setProblem(reason(e, t('The file could not be downloaded. Try again.')));
      if (isApiError(e) && (e.status === 410 || e.status === 409)) void qc.invalidateQueries({ queryKey: key });
    } finally {
      setDownloading(false);
    }
  };

  const showChoice = !exportId || ex.isError;
  const footer = showChoice
    ? (<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      <Button variant="primary" icon="dl" loading={starting} onClick={() => void start()}>{exportId ? 'Start a new export' : 'Start export'}</Button></>)
    : current?.state === 'ready'
      ? (<><Button variant="ghost" onClick={forget}>New export</Button>
        <Button variant="primary" icon="dl" loading={downloading} onClick={() => void download()}>Download</Button></>)
      : current && !isBuilding(current)
        ? (<><Button variant="ghost" onClick={() => setOpen(false)}>Close</Button>
          <Button variant="primary" onClick={forget}>Start a new export</Button></>)
        : <Button variant="ghost" onClick={() => setOpen(false)}>Close</Button>;

  return (
    <>
      <Button variant="secondary" icon="dl" data-tour="analytics-export" tip="Build one file of all three reports, for the dates and study you chose."
        onClick={() => setOpen(true)}>{buttonText(current, t)}</Button>
      {open && (
        <Modal open onClose={() => setOpen(false)} title="Export dashboards" footer={footer}>
          <VStack gap={4}>
            {showChoice ? (
              <>
                <Text>{t('All three reports for {from} to {to}, {study}.', { from: query.from_date, to: query.to_date, study: query.study_id ? studyTitle(query.study_id) ?? t('one study') : t('all studies') })}</Text>
                <Seg<ExportFormat> label="Format" options={FORMATS} value={format} onChange={setFormat} />
                {ex.isError && <Alert tone="blocked" title="The last export is not available">{reason(ex.error, t('It could not be read.'))}</Alert>}
              </>
            ) : !current ? (
              <Text color="secondary">{t('Reading the export…')}</Text>
            ) : (
              <ExportState e={current} cover={coverText(current, studyTitle, t)} />
            )}
            {problem && <Alert tone="blocked" title="Not done">{problem}</Alert>}
          </VStack>
        </Modal>
      )}
    </>
  );
}

function ExportState({ e, cover }: { e: AnalyticsExportRead; cover: string }): ReactElement {
  const t = useT();
  const size = sizeText(e.size_bytes);
  return (
    <VStack gap={3}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        {isBuilding(e) ? <Badge variant="waiting">Preparing</Badge>
          : e.state === 'ready' ? <Badge variant="done">Ready</Badge>
            : e.state === 'failed' ? <Badge variant="blocked">Failed</Badge>
              : e.state === 'expired' ? <Badge variant="neutral">Expired</Badge>
                : <Badge variant="neutral">{String(e.state)}</Badge>}
        <Text type="supporting" color="secondary">{cover}</Text>
      </HStack>
      {isBuilding(e) && <Text>{t('The file is being built. You can close this; it keeps going, and a refresh finds it again.')}</Text>}
      {e.state === 'ready' && (
        <Text>{`${size ? `${size}. ` : ''}${e.expires_at ? t('Kept until {when}.', { when: fmtDateTime(e.expires_at) }) : ''}`}</Text>
      )}
      {e.state === 'failed' && <Alert tone="blocked" title="The export failed">{t('{reason} Start a new export.', { reason: failureText(e.failure_code, t) })}</Alert>}
      {e.state === 'expired' && <Alert tone="waiting" title="The export has expired">{t('The file was deleted. Start a new export.')}</Alert>}
      {!e.includes_spend && <Text type="supporting" color="secondary">{t('Spend is not in the file: your role cannot see spend.')}</Text>}
    </VStack>
  );
}
