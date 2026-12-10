import type { ReactElement, ReactNode } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { useSession } from '@/auth/AuthProvider';
import { useAsset } from '@/api/assets';
import { creativesApi, type CreativeVersion } from '@/api/creatives';
import { isApiError } from '@/api/errors';
import { ImageFrame } from '@/components/media/ImageFrame';
import { Button } from '@/components/ui/Button';
import { Card, CardHead } from '@/components/ui/Card';
import { Alert, EmptyState, PageHeader, SkeletonRows } from '@/components/ui/Misc';
import { fmtDateTime } from '@/lib/utils';

/**
 * One saved version of a draft, read only: its text and its own image (8 Dec 2026). The media
 * library links here, so an image of version 2 opens version 2 and not the draft's latest version.
 * The latest version opens the draft page itself, where it can be edited and validated. Saved
 * versions never change, so nothing here can be edited.
 */
export function VersionView(): ReactElement {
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
        <Alert tone="blocked" title="This version could not be loaded"
          action={<Button variant="secondary" size="sm" icon="refresh" onClick={() => { void draft.refetch(); void saved.refetch(); }}>Try again</Button>}>
          {isApiError(failed) ? failed.message : 'Try again in a moment.'}
        </Alert>
      </Page>
    );
  }
  if (!draft.data || saved.data === undefined) {
    return <Page><Card><SkeletonRows rows={5} /><VisuallyHidden><span role="status">Loading the version</span></VisuallyHidden></Card></Page>;
  }
  if (saved.data === null) return <NotFound draftHref={draftHref} />;
  // The latest version is the draft itself, with its checks and editing.
  if (wanted === draft.data.creative.version) return <Navigate to={draftHref} replace />;

  const v = saved.data;
  return (
    <Page version={v.version} draftHref={draftHref}>
      <Alert tone="info" title={`This is version ${v.version}, saved ${fmtDateTime(v.created_at)} by ${v.created_by_name ?? v.created_by}`}
        action={<Button variant="secondary" size="sm" href={draftHref}>Open the latest version</Button>}>
        The draft is now on version {draft.data.creative.version}. Saved versions do not change, so this one can only be read.
        Open the latest version to edit or validate the draft.
      </Alert>
      <Card>
        <CardHead title="Image" icon="img" />
        <VersionImage version={v} />
      </Card>
      <Card>
        <CardHead title="Text" icon="doc" />
        <Field label="Brief">{v.current_prompt}</Field>
        <Field label="Caption">{v.caption?.trim() || 'No caption'}</Field>
        {v.image_text?.trim() && <Field label="Text on the image">{v.image_text}</Field>}
      </Card>
      <Card>
        <CardHead title="Checks" icon="check" />
        <Text type="body" color="secondary">
          Check results are shown for the latest version only. Open the latest version to see its results or to validate it.
        </Text>
      </Card>
    </Page>
  );
}

/** The image made for this version: the newest one, as the API names it in the version history. */
function VersionImage({ version }: { version: CreativeVersion }): ReactElement {
  const asset = useAsset(version.asset_id);
  if (!version.asset_id) {
    return <EmptyState icon="img" kind="none" title={`No image was made for version ${version.version}`} />;
  }
  if (asset.isError) {
    return (
      <Alert tone="blocked" title="The image could not be loaded"
        action={<Button variant="secondary" size="sm" icon="refresh" onClick={() => void asset.refetch()}>Try again</Button>} />
    );
  }
  const a = asset.data;
  if (!a) return <SkeletonRows rows={4} />;
  if (!a.download_url) {
    return <EmptyState icon="img" kind="none" title="Preview not available" description="The link to this image could not be made. Reload the page." />;
  }
  const alt = `Image made for version ${version.version}`;
  return (
    <ImageFrame ratio={a.width_px / a.height_px} fit="contain" preview={{ src: a.download_url, alt, caption: `Version ${version.version} · ${a.width_px}×${a.height_px}` }}>
      <img src={a.download_url} alt={alt} />
    </ImageFrame>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <VStack gap={1}>
      <Text type="supporting" weight="semibold" color="secondary">{label}</Text>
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
  return (
    <VStack gap={6}>
      <PageHeader title="Create post" crumbs={[
        { label: 'Create post', to: '/marketing/create' },
        { label: 'Draft', to: draftHref },
        { label: version ? `Version ${version}` : 'Version' },
      ]} />
      {children}
    </VStack>
  );
}
