import type { ReactElement, ReactNode } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { Text } from '@/components/ui/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { useT } from '@/context/LanguageContext';
import { useSession } from '@/auth/AuthProvider';
import { useAsset } from '@/api/assets';
import { creativesApi, type CreativeVersion } from '@/api/creatives';
import { isApiError } from '@/api/errors';
import { ImageFrame } from '@/components/media/ImageFrame';
import { Button } from '@/components/ui/Button';
import { Card, CardHead } from '@/components/ui/Card';
import { Alert, EmptyState, PageHeader, SkeletonRows } from '@/components/ui/Misc';
import { fmtDateTime } from '@/lib/utils';
import { ValidationBadge } from '@/pages/shared/ui';
import { Person } from '@/lib/people';

/**
 * One saved version of a draft, read only: its text, its own image and its own checks. The media
 * library links here, so an image of version 2 opens version 2 and not the draft's latest version.
 * The latest version opens the draft page itself, where it can be edited and validated. Saved
 * versions never change, so nothing here can be edited.
 */
export function VersionView(): ReactElement {
  const t = useT();
  const { creativeId = '', version: raw = '' } = useParams();
  const { context } = useSession();
  const wanted = /^[1-9]\d*$/.test(raw) ? Number(raw) : null;
  const draftHref = `/marketing/create/${encodeURIComponent(creativeId)}`;

  const draft = useQuery({
    queryKey: ['creative', context.tenant.tenant_id, creativeId],
    queryFn: ({ signal }) => creativesApi.get(creativeId, signal),
    enabled: wanted !== null,
  });
  // The history is newest first and `cursor` returns the versions below it, so one item is the version.
  const saved = useQuery({
    queryKey: ['creative-version', context.tenant.tenant_id, creativeId, wanted],
    queryFn: async ({ signal }) => {
      const page = await creativesApi.versions(creativeId, { cursor: (wanted ?? 0) + 1, limit: 1, signal });
      return page.items.find((v) => v.version === wanted) ?? null;
    },
    enabled: wanted !== null,
  });

  if (wanted === null) return <NotFound draftHref={draftHref} />;
  const failed = draft.error ?? saved.error;
  if (failed) {
    if (isApiError(failed) && (failed.kind === 'not_found' || failed.kind === 'forbidden')) return <NotFound draftHref={draftHref} />;
    return (
      <Page>
        <Alert tone="blocked" title={t('This version could not be loaded')}
          action={<Button variant="secondary" size="sm" icon="refresh" onClick={() => { void draft.refetch(); void saved.refetch(); }}>Try again</Button>}>
          {isApiError(failed) ? failed.message : t('Try again in a moment.')}
        </Alert>
      </Page>
    );
  }
  if (!draft.data || saved.data === undefined) {
    return <Page><Card><SkeletonRows rows={5} /><VisuallyHidden><span role="status">{t('Loading the version')}</span></VisuallyHidden></Card></Page>;
  }
  if (saved.data === null) return <NotFound draftHref={draftHref} />;
  // The latest version is the draft itself, with its checks and editing.
  if (wanted === draft.data.creative.version) return <Navigate to={draftHref} replace />;

  const v = saved.data;
  return (
    <Page version={v.version} draftHref={draftHref}>
      <Alert tone="info" title={<>{t('This is version {n}, saved {date} by', { n: v.version, date: fmtDateTime(v.created_at) })} <Person id={v.created_by} name={v.created_by_name} /></>}
        action={<Button variant="secondary" size="sm" href={draftHref}>Open the latest version</Button>}>
        {t('The draft is now on version {n}. Saved versions do not change, so this one can only be read. Open the latest version to edit or validate the draft.', { n: draft.data.creative.version })}
      </Alert>
      <Card>
        <CardHead title="Image" icon="img" />
        <VersionImage version={v} />
      </Card>
      <Card>
        <CardHead title="Text" icon="doc" />
        <Field label="Brief">{v.current_prompt}</Field>
        <Field label="Caption">{v.caption?.trim() || t('No caption')}</Field>
        {v.image_text?.trim() && <Field label="Text on the image">{v.image_text}</Field>}
      </Card>
      <Card>
        <CardHead title="Checks" icon="check" />
        <VersionChecks creativeId={creativeId} version={v.version} />
      </Card>
    </Page>
  );
}

const KIND_WORD = { brief: 'Brief', text: 'Caption', image_text: 'Text on the image', image: 'Image' } as const;

/**
 * The checks of this version as they were (API #82: GET /creatives/{id}?creative_version=N), each
 * with a link to its evidence. An API from before #82 answers with the newest version instead;
 * then nothing is shown as if it belonged to this version.
 */
function VersionChecks({ creativeId, version }: { creativeId: string; version: number }): ReactElement {
  const t = useT();
  const { context } = useSession();
  const checks = useQuery({
    queryKey: ['creative-version-checks', context.tenant.tenant_id, creativeId, version],
    queryFn: ({ signal }) => creativesApi.getVersion(creativeId, version, signal),
  });
  if (checks.isError) {
    return (
      <Alert tone="blocked" title={t('The checks of this version could not be loaded')}
        action={<Button variant="secondary" size="sm" icon="refresh" onClick={() => void checks.refetch()}>Try again</Button>}>
        {isApiError(checks.error) ? checks.error.message : t('Try again in a moment.')}
      </Alert>
    );
  }
  if (!checks.data) return <SkeletonRows rows={3} />;
  if (checks.data.version !== version) {
    return <Text type="body" color="secondary">{t('Check results of earlier versions are not available yet. Open the latest version to see its results.')}</Text>;
  }
  const runs = checks.data.validation_runs ?? [];
  if (runs.length === 0) return <Text type="body" color="secondary">{t('No checks were run on version {n}.', { n: version })}</Text>;
  return (
    <VStack gap={3}>
      {runs.map((r) => (
        <HStack key={r.validation_run_id} gap={3} vAlign="center" wrap="wrap">
          <StackItem size="fill"><Text type="body">{t(KIND_WORD[r.input_kind])}</Text></StackItem>
          <ValidationBadge value={r.outcome ?? 'RUNNING'} />
          <Link href={`/marketing/validation/${encodeURIComponent(creativeId)}/${encodeURIComponent(r.validation_run_id)}`}>{t('Evidence')}</Link>
        </HStack>
      ))}
    </VStack>
  );
}

/** The image made for this version: the newest one, as the API names it in the version history. */
function VersionImage({ version }: { version: CreativeVersion }): ReactElement {
  const t = useT();
  const asset = useAsset(version.asset_id);
  if (!version.asset_id) {
    return <EmptyState icon="img" kind="none" title={t('No image was made for version {n}', { n: version.version })} />;
  }
  if (asset.isError) {
    return (
      <Alert tone="blocked" title={t('The image could not be loaded')}
        action={<Button variant="secondary" size="sm" icon="refresh" onClick={() => void asset.refetch()}>Try again</Button>} />
    );
  }
  const a = asset.data;
  if (!a) return <SkeletonRows rows={4} />;
  if (!a.download_url) {
    return <EmptyState icon="img" kind="none" title="Preview not available" description="The link to this image could not be made. Reload the page." />;
  }
  const alt = t('Image made for version {n}', { n: version.version });
  return (
    <ImageFrame ratio={a.width_px / a.height_px} fit="contain" preview={{ src: a.download_url, alt, caption: t('Version {n} · {w}×{h}', { n: version.version, w: a.width_px, h: a.height_px }) }}>
      <img src={a.download_url} alt={alt} />
    </ImageFrame>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }): ReactElement {
  const t = useT();
  return (
    <VStack gap={1}>
      <Text type="supporting" weight="semibold" color="secondary">{t(label)}</Text>
      <Text type="body">{children}</Text>
    </VStack>
  );
}

function NotFound({ draftHref }: { draftHref: string }): ReactElement {
  return (
    <Page>
      <Card>
        <EmptyState icon="search" title="Version not found"
          description="This version does not exist, or the draft is not available to you in this organisation."
          action={<Button variant="secondary" size="sm" href={draftHref}>Open the draft</Button>} />
      </Card>
    </Page>
  );
}

function Page({ children, version, draftHref }: { children: ReactNode; version?: number; draftHref?: string }): ReactElement {
  const t = useT();
  return (
    <VStack gap={6}>
      <PageHeader title="Create post" crumbs={[
        { label: 'Create post', to: '/marketing/create' },
        { label: 'Draft', to: draftHref },
        { label: version ? t('Version {n}', { n: version }) : t('Version') },
      ]} />
      {children}
    </VStack>
  );
}
