import { useState, type ReactNode, type ReactElement } from 'react';
import { ChannelLabel } from '@/components/ui/PlatformLogo';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Link as AxLink } from '@astryxdesign/core/Link';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { Text } from '@/components/ui/Text';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useSession } from '@/auth/AuthProvider';
import { useT } from '@/context/LanguageContext';
import { assetDenied, assetKeys, assetsApi, manifestForDownload, useAsset, useDraftExport } from '@/api/assets';
import { creativesApi, currentParts, latestValidation } from '@/api/creatives';
import { http } from '@/api/http';
import { isApiError } from '@/api/errors';
import { isInProgress, passedAssessedChecks, worstOutcome } from '@/api/validations';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Alert, EmptyState, PageHeader, SkeletonRows, TwoColumn } from '@/components/ui/Misc';
import { useToast } from '@/components/ui/Toast';
import { AssetProvenance } from '@/components/media/GeneratedImagePreview';
import { imageAltForBrief } from '@/components/media/imageAlt';
import { runImageSimulation } from './imageSimulation';
import { saveFile } from '@/lib/download';
import { fmtDateTime } from '@/lib/utils';
import { useSimTools } from '@/pages/shared/ui';
import { knownRuns } from '@/pages/validation/knownRuns';
import { useValidationRun } from '@/pages/validation/useValidation';
import { formatLabel, languageLabel, PostPreview } from './parts';
import { useValidationReport } from './useValidationReport';

/**
 * /marketing/create/:creativeId/preview: the exact saved version as it would
 * be posted, with what it was checked against, and the review-draft export.
 * It stays a "Draft for review": reviewer approval is a later, separate step.
 */
// The simulation endpoint only acknowledges.
const SIM_ACK = z.object({ ok: z.literal(true) });

export default function FinalPreview(): ReactElement {
  const t = useT();
  const { creativeId = '' } = useParams();
  const { context } = useSession();
  const simTools = useSimTools();
  const qc = useQueryClient();
  const { toast } = useToast();
  const q = useQuery({
    queryKey: ['creative-preview', context.tenant.tenant_id, creativeId],
    queryFn: ({ signal }) => creativesApi.get(creativeId, signal),
    staleTime: 0,
  });
  const creative = q.data?.creative;
  // The image and the latest check of this exact version: from the draft when the API
  // names them there, else from the review package, else from a run started in this tab.
  const pkg = useDraftExport(creative && !creative.asset_id ? creative.id : undefined, creative?.version);
  const assetId = creative?.asset_id ?? pkg.data?.image.asset_id ?? null;
  const asset = useAsset(assetId);
  // An image the API now refuses is not described from the cache either.
  const image = assetDenied(asset.error) ? undefined : asset.data;
  const listed = creative ? latestValidation(creative) ?? pkg.data?.latest_validation ?? undefined : undefined;
  const known = creative && !listed ? knownRuns(context.tenant.tenant_id, creative.id).find((r) => r.kind !== 'video') : undefined;
  const run = useValidationRun(listed?.validation_run_id ?? known?.id);
  const latest = listed ?? run.data;
  const [exporting, setExporting] = useState(false);
  // What the preview resolved above, so the report describes the same run, image and parts (even an image that failed to load).
  const runId = listed?.validation_run_id ?? known?.id;
  const report = useValidationReport({
    creativeId,
    version: creative?.version ?? 0,
    runId,
    asset: assetId ? { id: assetId, checksumSha256: image?.checksum_sha256 ?? null } : undefined,
    partRunIds: creative ? currentParts(creative).map((p) => p.validation_run_id).filter((id) => id !== runId) : [],
  });

  const draftLink = `/marketing/create/${encodeURIComponent(creativeId)}`;
  const crumbs = [{ label: 'Create post', to: '/marketing/create' }, { label: 'Draft', to: draftLink }, { label: 'Final preview' }];

  if (!creative) {
    const notFound = q.isError && isApiError(q.error) && (q.error.kind === 'not_found' || q.error.kind === 'forbidden');
    return (
      <VStack gap={6}>
        <PageHeader title="Final preview" crumbs={crumbs} />
        <Card>
          {notFound
            ? <EmptyState icon="search" title="Draft not found" description="It does not exist, or it is not available to you in this organisation." />
            : q.isError
              ? <><Alert tone="blocked" title={t('The draft could not be loaded')} action={<Button size="sm" variant="secondary" icon="refresh" onClick={() => void q.refetch()}>Try again</Button>} /></>
              : <><SkeletonRows rows={5} /><VisuallyHidden><span role="status">{t('Loading the preview')}</span></VisuallyHidden></>}
        </Card>
      </VStack>
    );
  }

  const study = context.studies.find((s) => s.study_id === creative.study_id);
  const format = context.post_formats.find((f) => f.channel === creative.channel && f.post_format === creative.post_format);
  const current = latest && latest.is_current && latest.creative_version === creative.version ? latest : undefined;
  const fullRun = latest && run.data?.validation_run_id === latest.validation_run_id ? run.data : undefined;
  // The version is checked in parts (brief, caption, text on the image, image). Its result is the
  // worst of them, so a passed brief never hides a failed caption (NRC-30, staging 17 Dec 2026).
  const others = current ? currentParts(creative).filter((p) => p.validation_run_id !== current.validation_run_id) : [];
  const othersRunning = others.some((p) => isInProgress(p.state));
  const worst = current ? worstOutcome([current.outcome, ...others.map((p) => p.outcome)]) : null;
  const passed = !!current && !!fullRun && fullRun.is_current && passedAssessedChecks(fullRun) && worst === 'PASS';
  // Evidence opens the part that decided the result: the first failed one, else the first to review.
  const decidingRun = (current && [current, ...others].find((p) => p.outcome === worst && worst !== 'PASS')) ?? latest;
  const studyChanged = !!study && study.version !== creative.study_snapshot_version;
  const imageAfterEdit = !!image && Date.parse(creative.updated_at) > Date.parse(image.created_at);

  const download = async () => {
    setExporting(true);
    try {
      const manifest = await assetsApi.exportDraft(creative.id);
      const blob = new Blob([JSON.stringify(manifestForDownload(manifest), null, 2)], { type: 'application/json' });
      saveFile(`nrc-review-draft-${creative.id}-v${manifest.creative_version}.json`, blob);
      toast(t('Review draft for version {n} downloaded', { n: manifest.creative_version }), 'done', t('It is marked DRAFT. It is not an approval.'));
    } catch (e) {
      if (!isApiError(e)) throw e;
      if (e.kind === 'not_implemented') toast(t('Export is not available yet'), 'waiting', t('The export service is not connected in this build.'));
      else if (e.code === 'EXPORT_NOT_READY' || e.kind === 'invalid') toast(t('Nothing to export yet'), 'waiting', t('The draft needs an image first.'));
      else toast(t('The review draft could not be downloaded'), 'blocked', e.retryable ? t('Try again in a moment.') : e.message);
    } finally {
      setExporting(false);
    }
  };

  // Simulation only: the fake API answers the next image request this way, then the image is asked for again.
  const simulateImage = async (kind: string, done: string): Promise<void> => {
    if (!assetId) return; // the tools render only when the draft has an image
    await runImageSimulation({
      setMode: async (mode) => { await http.post('/__sim/next-image-link', SIM_ACK, { mode }); },
      refreshImage: () => qc.invalidateQueries({ queryKey: assetKeys.detail(context.tenant.tenant_id, assetId) }),
      toast,
      t,
    }, kind, done);
  };

  const validation: ReactNode = !latest
    ? <Badge>Not validated</Badge>
    : isInProgress(latest.state) || othersRunning
      ? <Badge variant="brand">Checking</Badge>
      : !current
        ? <HStack gap={2} vAlign="center" wrap="wrap"><Badge variant="waiting">Out of date</Badge><Text type="supporting" color="secondary">{t('Last checked version {n}', { n: latest.creative_version })}</Text></HStack>
        : passed
          ? <Badge variant="done">Passed the assessed checks</Badge>
          : worst === 'FAIL'
            ? <Badge variant="blocked">Failed</Badge>
            : <Badge variant="waiting">{worst === 'NEEDS_REVIEW' ? 'Needs review' : 'Not passed'}</Badge>;

  return (
    <VStack gap={6}>
      <PageHeader title="Final preview" crumbs={crumbs} badge={<Badge>Draft for review</Badge>}
        description={t('Exactly what version {n} would post. Nothing here can be edited; change the draft to change it.', { n: creative.version })}
        actions={(
          <>
            <Button variant="secondary" href={draftLink}>Back to the draft</Button>
            {/* Secondary: one primary per view. Disabled until a finished run exists; the Validation row says why. */}
            <Button variant="secondary" icon="dl" loading={report.downloading} disabled={!latest || isInProgress(latest.state) || othersRunning} onClick={() => void report.download()}>
              Download validation report
            </Button>
            <Button variant="primary" icon="dl" loading={exporting} disabled={!assetId} onClick={() => void download()}>
              Download review draft
            </Button>
          </>
        )} />

      {!assetId && !pkg.isFetching && (
        <Alert tone="info" title={t('No image yet')}>{t('The review draft can be downloaded once the image is generated.')}</Alert>
      )}
      {studyChanged && (
        <Alert tone="waiting" title={t('The study facts changed')}>
          {t('This draft was written against study snapshot version {a}; the current one is version {b}. Check the brief and validate again.', { a: creative.study_snapshot_version, b: study.version })}
        </Alert>
      )}
      {imageAfterEdit && (
        <Alert tone="waiting" title={t('The brief changed after the image was made')}>
          {t('Editing the brief does not change the image. Generate it again if it should match.')}
        </Alert>
      )}

      <TwoColumn mainLabel={t('Post preview')} sideLabel={t('Preview details')}>
        <section aria-label={t('Post preview')}><VStack gap={4}>
          {/* Provenance is in "What this preview is", so the image shows without its caption here. */}
          <PostPreview tenantName={context.tenant.name} caption={creative.caption ?? ''} format={format} full
            image={assetId ? { assetId, alt: imageAltForBrief(creative.current_prompt), provenance: false } : undefined} />
        </VStack></section>

        <VStack gap={4}>
          <Card>
            <CardHead title={t('What this preview is')} icon="info" />
            <CardBody>
              <MetadataList>
                <Pair k="Status"><HStack gap={2} vAlign="center" wrap="wrap"><Badge>Draft for review</Badge><Text type="supporting" color="secondary">{t('Not approved; not posted')}</Text></HStack></Pair>
                <Pair k="Draft version">{t('{n} · saved {date}', { n: creative.version, date: fmtDateTime(creative.updated_at) })}</Pair>
                <Pair k="Where it goes"><ChannelLabel text={`${formatLabel({ channel: creative.channel, post_format: creative.post_format, aspect_ratio: format?.aspect_ratio }, t)} · ${languageLabel(creative.language, t)}`} /></Pair>
                <Pair k="Study">{t('{study} · snapshot version {n}', { study: study?.study_title ?? t('No longer available'), n: creative.study_snapshot_version })}</Pair>
                <Pair k="Validation">
                  {validation}
                  {decidingRun && (
                    <AxLink href={`/marketing/validation/${encodeURIComponent(creative.id)}/${encodeURIComponent(decidingRun.validation_run_id)}`}>{t('Evidence')}</AxLink>
                  )}
                </Pair>
                <Pair k="Policy rules">{fullRun?.policy_bundle_version != null ? t('version {n}', { n: fullRun.policy_bundle_version }) : <Text type="body" color="secondary">{t('Not reported')}</Text>}</Pair>
                {/* A generated clip is the version's file too: named Video, not Image (15 Dec 2026). */}
                <Pair k={image?.mime_type.startsWith('video/') ? 'Video' : 'Image'}>
                  {image
                    ? <AssetProvenance asset={image} />
                    : <Text type="body" color="secondary">{t(!assetId ? 'None yet' : asset.isPending ? 'Loading' : 'Not available')}</Text>}
                </Pair>
              </MetadataList>
            </CardBody>
          </Card>

          {study && study.facts.required_disclosures.length > 0 && (
            <Card>
              <CardHead title={t('Required wording')} icon="lock" />
              <CardBody>
                <Text type="body" color="secondary">{t('Must appear exactly as written. Shown in full.')}</Text>
                {study.facts.required_disclosures.map((w, i) => <Text key={i} type="body" wordBreak="break-word">{w}</Text>)}
              </CardBody>
            </Card>
          )}

          {simTools && assetId && (
            <Card>
              <CardHead title="Simulation tools" icon="warn" />
              <CardBody>
                <Button variant="ghost" size="sm" onClick={() => void simulateImage('expired', 'The image link expired')}>Expire the image link</Button>
                <Button variant="ghost" size="sm" onClick={() => void simulateImage('expired-twice', 'The image link expired, and the next one too')}>Expire the image link twice</Button>
                <Button variant="ghost" size="sm" onClick={() => void simulateImage('unavailable', 'The image link expired and storage is not answering')}>Expire the link with storage unavailable</Button>
                <Button variant="ghost" size="sm" onClick={() => void simulateImage('other-organisation', 'The image now belongs to another organisation')}>Move the image to another organisation</Button>
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHead title={t('Approval')} icon="check" />
            <CardBody>
              <Text type="body" wordBreak="break-word">{t('Reviewer approval is a separate step. This page does not approve anything.')}</Text>
              <Text type="body" color="secondary">{t('Passing validation does not approve a post, and downloading the review draft does not publish it.')}</Text>
              <div><Button size="sm" variant="ghost" href={draftLink}>Change the draft</Button></div>
            </CardBody>
          </Card>
        </VStack>
      </TwoColumn>
    </VStack>
  );
}

function Pair({ k, children }: { k: string; children: ReactNode }) {
  const t = useT();
  return (
    <MetadataListItem label={t(k)}>{children}</MetadataListItem>
  );
}
