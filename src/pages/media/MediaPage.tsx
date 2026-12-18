import { RevealGroup, RevealImage, RevealVideo } from '@/components/media/RevealImage';
import { useUrlChoice } from '@/lib/urlState';
import { useMemo, useState, type ReactElement } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { ImageFrame, videoFrameRatio } from '@/components/media/ImageFrame';
import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { Center } from '@astryxdesign/core/Center';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { FileInput, TextInput } from '@/components/ui/fields';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Lightbox } from '@astryxdesign/core/Lightbox';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Section } from '@astryxdesign/core/Section';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@/components/ui/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { MEDIA_DEFAULT_SIZE, MEDIA_PAGE_SIZES, assetKeys, assetsApi, useMediaPage, type MediaItem } from '@/api/assets';
import { isApiError } from '@/api/errors';
import { clientFileProblem, mediaFileProblem, uploadLimitWords, type Upload } from '@/api/uploads';
import { workspaceApi } from '@/api/workspace';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { InfoTip } from '@/components/ui/InfoTip';
import { TERMS } from '@/config/help';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Alert, EmptyState, ListArea, ListPager, PageHeader, Seg } from '@/components/ui/Misc';
import { DRAWER_WIDTH, Drawer, Modal } from '@/components/ui/Overlay';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { fmtDateTime } from '@/lib/utils';
import { useT } from '@/context/LanguageContext';
import type { Tx } from '@/pages/create/tx';
import { useWorkspaceMutation } from '@/pages/shared/queries';
import { InDevelopment, InDevelopmentDialog, QueryState, fmtBytes, useInDevelopment } from '@/pages/shared/ui';
import { AUTHORIZATION, IDENTIFIABLE_WORD, UPLOAD_STATE, authorizationBlocks, mediaDraftHref, mediaName, mediaSource, videoLength } from './mediaLabels';
import { ReleaseQuestions } from './ReleaseQuestions';
import { Person } from '@/lib/people';
import { NO_RELEASE_ANSWERS, authorizationOf, releaseErrors, type ReleaseAnswers } from './releaseRules';
import { UPLOAD_STEP_WORD, useMediaUpload, useUploadLimits, useUploads } from './useUploads';

const KINDS = ['all', 'image', 'video'] as const;
type Kind = (typeof KINDS)[number];
type Layout = 'grid' | 'table';

const ORIGIN: Record<MediaItem['origin'], string> = { generated: 'Generated', uploaded: 'Uploaded', converted: 'Converted for Instagram' };
const author = (m: MediaItem): string => m.created_by_name ?? m.created_by;

/**
 * Media library (NRC-18): generated images and checked uploads of this
 * organisation, newest first (GET /media). Uploading runs on Firoz's NRC-3
 * upload API; uploads still being checked are listed above the library.
 * Removing files and video come later (config/inDevelopment.ts).
 */
export default function MediaPage(): ReactElement {
  const mediaVideoInDev = useInDevelopment('mediaVideo');
  const t = useT();
  const { can } = useAuth();
  const { context } = useSession();
  // GET /media pages with a cursor and sends no total: the cursors of the pages seen so far, the first is null.
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [limit, setLimit] = useState<number>(MEDIA_DEFAULT_SIZE);
  const [kind, setKindRaw] = useUrlChoice<Kind>('type', 'all', KINDS);
  // The server keeps to one kind (GET /media?kind=); a new kind starts again at the newest page.
  const media = useMediaPage(cursors[cursors.length - 1], limit, kind === 'all' ? undefined : kind);
  const setKind = (k: Kind) => { setKindRaw(k); setCursors([null]); };
  const [search, setSearch] = useState('');
  const [layout, setLayout] = useState<Layout>('grid');
  const [openId, setOpenId] = useState<string | null>(null);
  /** The file shown large, from the icon on its picture. */
  const [viewing, setViewing] = useState<MediaItem | null>(null);
  const [uploading, setUploading] = useState(false);

  const all = useMemo(() => media.data?.items ?? [], [media.data]);
  const next = media.data?.next_cursor ?? null;
  // The API can send a next cursor on its last page: read the next page ahead (same key as when it is
  // opened) and turn Next on only when it has files, so Next never opens an empty page.
  const ahead = useQuery({
    queryKey: [...assetKeys.mediaLibrary(context.tenant.tenant_id), next, limit, kind],
    queryFn: ({ signal }) => assetsApi.media(next, limit, signal, kind === 'all' ? undefined : kind),
    enabled: next !== null,
  });
  const hasMore = next !== null && (ahead.data?.items.length ?? 0) > 0;
  const toPage = (n: number) => {
    if (n > cursors.length) { if (hasMore && next) setCursors([...cursors, next]); }
    else setCursors(cursors.slice(0, Math.max(1, n)));
  };
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((m) => !q || `${mediaName(m, t)} ${author(m)} ${m.creative_id ?? ''}`.toLowerCase().includes(q));
  }, [all, search, t]);
  const open = all.find((m) => m.asset_id === openId);

  return (
    <VStack gap={8}>
      <PageHeader title="Media" description="Generated images and your team's uploads, newest first."
        actions={can('creative:write') ? <Button variant="primary" icon="up" data-tour="upload-media" tip={mediaVideoInDev ? 'Add an image from your computer to the library' : 'Add an image or video from your computer'} onClick={() => setUploading(true)}>Upload</Button> : undefined} />

      <UploadsNotice />

      <VStack gap={4}>
        <HStack gap={3} vAlign="end" wrap="wrap" data-tour="media-filters">
          {/* All holds images and videos together, newest first. */}
          <Seg<Kind> label="Type" value={kind} onChange={setKind} options={[
            { id: 'all', label: 'All', icon: 'sets' }, { id: 'image', label: 'Images', icon: 'img' }, { id: 'video', label: 'Videos', icon: 'video' },
          ]} />
          <StackItem size="fill">{null}</StackItem>
          <VStack width={300} maxWidth="100%">
            <TextInput label={t('Search this page')} labelTooltip={t('Find a file on this page by draft, file name or person. Type a few letters.')} type="search" placeholder={t('Search this page by draft, file or person')} value={search} onChange={setSearch} hasClear
              startIcon={<Icon name="search" />} />
          </VStack>
          <Seg<Layout> label="Layout" value={layout} onChange={setLayout} options={[
            { id: 'grid', label: 'Grid', icon: 'columns' }, { id: 'table', label: 'Table', icon: 'menu' },
          ]} />
        </HStack>
        <ListArea
          pager={!(kind === 'video' && mediaVideoInDev) && media.isSuccess
            ? <ListPager page={cursors.length} pageSize={limit} shown={all.length} hasMore={hasMore} sizes={MEDIA_PAGE_SIZES} what="files"
                onPage={toPage} onPageSize={(n) => { setLimit(n); setCursors([null]); }} />
            : null}>
        {kind === 'video' && mediaVideoInDev
          ? <InDevelopment feature="Video" description="Videos in the media library are being built and will be available soon. Images are ready now." />
          : (
        <QueryState query={media} what="the media library">
          {() => !rows.length
            ? <EmptyState icon="img" data-tour="media-files" title={search ? 'No files on this page match' : kind === 'video' ? 'No videos yet' : 'No media yet'} description={search ? 'Try another search, or another page.' : kind === 'video' ? 'Videos you upload, and videos made for a post, appear here.' : 'Images generated from a brief and checked uploads appear here.'} />
            : layout === 'grid'
              ? (
                <Grid columns={{ minWidth: 220, repeat: 'fill' }} gap={4} data-tour="media-files">
                  <RevealGroup resetKey={rows.map((m) => m.asset_id).join()}>{rows.map((m, i) => <MediaTile key={m.asset_id} m={m} index={i} onOpen={() => setOpenId(m.asset_id)} onPreview={() => setViewing(m)} />)}</RevealGroup>
                </Grid>
              )
              : <Table<MediaItem> data={rows} data-tour="media-files" columns={mediaColumns((m) => setOpenId(m.asset_id), t)} idKey="asset_id" density="balanced" dividers="rows" hasHover />}
        </QueryState>
          )}
        </ListArea>
      </VStack>

      {/* Uploads not in the library yet, and refused ones, under the files (Praneeth, 15 Dec 2026). */}
      <UploadsInProgress />

      {viewing?.download_url && (
        <Lightbox isOpen onOpenChange={(o) => { if (!o) setViewing(null); }} hasZoom
          media={{ src: viewing.download_url, alt: mediaName(viewing, t), caption: mediaName(viewing, t), type: viewing.kind === 'video' ? 'video' : 'image' }} />
      )}
      {open && <MediaDrawer m={open} onClose={() => setOpenId(null)} />}
      {uploading && <UploadDialog onClose={() => setUploading(false)} />}
    </VStack>
  );
}

/** The first rows of the grid load at once; lower ones load as they come near the screen. */
const EAGER_TILES = 10;

/** One file in the grid: the Astryx card-grid tile (picture, then name, person and date). */
function MediaTile({ m, index, onOpen, onPreview }: { m: MediaItem; index: number; onOpen: () => void; onPreview: () => void }) {
  const t = useT();
  const release = m.authorization ? AUTHORIZATION[m.authorization.status] : null;
  return (
    <ClickableCard label={t('{name}. Open details', { name: mediaName(m, t) })} onClick={onOpen} padding={0}>
      <div data-tile="">
        <AspectRatio ratio={4 / 3} fit="cover">
          {!m.download_url
            ? <Center axis="both" height="100%"><Icon name={m.kind === 'video' ? 'play' : 'img'} size={24} color="secondary" /></Center>
            : m.kind === 'video'
              ? <RevealVideo src={m.download_url} index={index} />
              : <RevealImage src={m.download_url} alt="" index={index} eager={index < EAGER_TILES} />}
        </AspectRatio>
        {m.download_url && m.kind === 'video' && <span data-tile-play="" aria-hidden="true"><span><Icon name="play" size={20} color="inherit" /></span></span>}
        {m.download_url && (
          <span data-tile-preview="">
            <Button size="sm" variant="secondary" icon="eye" iconOnly aria-label={t('Preview {name}', { name: mediaName(m, t) })} onClick={onPreview} />
          </span>
        )}
      </div>
      <Section variant="transparent" padding={4}>
        <VStack gap={1}>
          <Text type="body" weight="semibold" maxLines={1}>{mediaName(m, t)}</Text>
          <Text type="supporting" color="secondary" maxLines={1}>
            {m.video ? `${t('Video · {length}', { length: videoLength(m.video.duration_ms) })} · ` : ''}<Person id={m.created_by} name={m.created_by_name} /> · <Timestamp value={m.created_at} format="relative" type="supporting" color="secondary" />
          </Text>
          {m.authorization && release && authorizationBlocks(m.authorization.status) && (
            <HStack><Badge variant={release.tone}>{release.word}</Badge></HStack>
          )}
        </VStack>
      </Section>
    </ClickableCard>
  );
}

function mediaColumns(onOpen: (m: MediaItem) => void, t: Tx): TableColumn<MediaItem>[] {
  return [
    { key: 'asset_id', header: t('File'), width: proportional(3, { minWidth: 220 }), renderCell: (m) => <Link onClick={() => onOpen(m)}>{mediaName(m, t)}</Link> },
    { key: 'origin', header: t('Origin'), width: pixel(120), renderCell: (m) => t(ORIGIN[m.origin]) },
    {
      key: 'authorization', header: t('Release'), width: pixel(170),
      renderCell: (m) => (m.authorization ? <Badge variant={AUTHORIZATION[m.authorization.status].tone}>{AUTHORIZATION[m.authorization.status].word}</Badge> : <Text type="body" color="secondary">{t('Not needed')}</Text>),
    },
    { key: 'width_px', header: t('Size'), width: pixel(160), renderCell: (m) => `${m.video ? `${videoLength(m.video.duration_ms)} · ` : ''}${m.width_px}×${m.height_px} · ${fmtBytes(m.size_bytes)}` },
    { key: 'created_by', header: t('Made by'), width: pixel(180), renderCell: (m) => <Person id={m.created_by} name={m.created_by_name} /> },
    { key: 'created_at', header: t('Made'), width: pixel(160), renderCell: (m) => <Timestamp value={m.created_at} format="relative" /> },
  ];
}

function MediaDrawer({ m, onClose }: { m: MediaItem; onClose: () => void }) {
  const mediaRemoveInDev = useInDevelopment('mediaRemove');
  const t = useT();
  const { can } = useAuth();
  const { context } = useSession();
  const { toast } = useToast();
  const [confirm, setConfirm] = useState(false);
  const archive = useWorkspaceMutation((id: string) => workspaceApi.archiveMedia(id), ['media-library']);
  const restore = useWorkspaceMutation((id: string) => workspaceApi.restoreMedia(id), ['media-library']);
  const draftHref = mediaDraftHref(m);
  const uploaded = m.origin === 'uploaded';
  const study = m.study_id ? context.studies.find((s) => s.study_id === m.study_id) : undefined;
  const a = m.authorization;
  return (
    <Drawer open onClose={onClose} title={mediaName(m, t)} subtitle={`${m.video ? t('Video · {length}', { length: videoLength(m.video.duration_ms) }) : t('Image')} · ${m.width_px}×${m.height_px} · ${fmtBytes(m.size_bytes)}`}
      footer={can('media:archive') ? <Button variant="danger-outline" tip="Take this file out of the library so new posts cannot use it" onClick={() => setConfirm(true)}>Remove from library</Button> : undefined}
      // The image fills the panel edge to edge, at most 420px tall (a tall one is cropped); Preview shows it whole.
      media={m.download_url && m.kind === 'video' ? (
        // At most IMAGE_MAX_HEIGHT tall and whole, so a 9:16 reel fits without scrolling. Never plays by
        // itself; when the person presses play it plays with sound, with the browser's controls.
        <ImageFrame ratio={videoFrameRatio(m.width_px / m.height_px)} fit="contain">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption -- the API gives no captions file for an uploaded video yet */}
          <video src={m.download_url} controls preload="metadata" playsInline aria-label={t('Video {name}', { name: mediaName(m, t) })} />
        </ImageFrame>
      ) : m.download_url ? (
        <ImageFrame ratio={m.width_px / m.height_px} fillWidth={DRAWER_WIDTH}
          preview={{ src: m.download_url, alt: uploaded ? t('Uploaded file {name}', { name: mediaName(m, t) }) : t('Generated for {name}', { name: mediaName(m, t) }), caption: `${mediaName(m, t)} · ${m.width_px}×${m.height_px}` }}>
          <img src={m.download_url} alt={uploaded ? t('Uploaded file {name}', { name: mediaName(m, t) }) : t('Generated for {name}', { name: mediaName(m, t) })} />
        </ImageFrame>
      ) : undefined}>
      <VStack gap={5}>
        {!m.download_url && <EmptyState icon="img" title="Preview not available" description={uploaded ? 'The link to this file could not be made. Close and open it again.' : 'The link to this image could not be made. Open the draft to see it.'} />}
        <MetadataList title={t('File')}>
          <MetadataListItem label={t('Origin')}>{t(ORIGIN[m.origin])}</MetadataListItem>
          <MetadataListItem label={t('Type')}>{m.mime_type}</MetadataListItem>
          {m.video && <MetadataListItem label={t('Length')}>{videoLength(m.video.duration_ms)}</MetadataListItem>}
          {m.video && <MetadataListItem label={t('Sound')}>{m.video.has_audio ? t('Yes') : t('No')}</MetadataListItem>}
          <MetadataListItem label={uploaded ? t('Uploaded') : t('Made')}>{author(m)} · {fmtDateTime(m.created_at)}</MetadataListItem>
          {uploaded && <MetadataListItem label={t('Study')}>{study?.study_title ?? t('A study you cannot see')}</MetadataListItem>}
          <MetadataListItem label={t('From')}>
            {draftHref ? <Link href={draftHref}>{mediaSource(m, t)}</Link> : mediaSource(m, t)}
          </MetadataListItem>
        </MetadataList>
        {a && (
          <VStack gap={3}>
            <MetadataList title={t('Release')}>
              <MetadataListItem label={t('Status')}>
                <HStack gap={1} vAlign="center">
                  <Badge variant={AUTHORIZATION[a.status].tone}>{AUTHORIZATION[a.status].word}</Badge>
                  <InfoTip text={TERMS.media.releaseStatus.meaning} label={t('What "{label}" means', { label: t('Release status') })} />
                </HStack>
              </MetadataListItem>
              <MetadataListItem label={t('Person can be identified')}>{t(IDENTIFIABLE_WORD[a.identifiable_person])}</MetadataListItem>
              <MetadataListItem label={t('Release reference')}>{a.usage_authorization_ref ?? t('None recorded')}</MetadataListItem>
              <MetadataListItem label={t('Covers')}>{a.permitted_channels.length ? a.permitted_channels.map((c) => (c === 'facebook' ? 'Facebook' : c)).join(', ') : t('No channel recorded')}</MetadataListItem>
              <MetadataListItem label={t('Ends')}>{a.expires_at ? fmtDateTime(a.expires_at) : t('Does not expire')}</MetadataListItem>
            </MetadataList>
            {authorizationBlocks(a.status) && (
              <Alert tone="blocked" title={a.status === 'EXPIRED' ? 'The release has ended' : 'No release on record'}>
                {t('A post using this file cannot be approved or published until a valid release is recorded.')}
              </Alert>
            )}
            <Text type="supporting" color="secondary">{t('These details are what the uploader declared. A recorded reference is not a check of the release itself.')}</Text>
          </VStack>
        )}
      </VStack>
      {confirm && mediaRemoveInDev && (
        <InDevelopmentDialog feature="Remove from library" description="Removing files from the library is being built and will be available soon." onClose={() => setConfirm(false)} />
      )}
      <AlertDialog isOpen={confirm && !mediaRemoveInDev} onOpenChange={setConfirm} title={t('Remove this file?')}
        description={t('It will no longer be available for new posts.')}
        actionLabel={t('Remove')} isActionLoading={archive.isPending}
        onAction={async () => {
          try {
            await archive.mutateAsync([m.asset_id]);
            setConfirm(false);
            onClose();
            // A soft delete: Undo puts the file back (POST /assets/{id}/restore).
            toast(t('File removed from the library'), 'done', (
              <Button size="sm" variant="secondary" onClick={() => {
                restore.mutateAsync([m.asset_id]).then(
                  () => toast(t('File restored'), 'done'),
                  (e: unknown) => toast(isApiError(e) ? e.message : t('Could not restore the file'), 'blocked'),
                );
              }}>Undo</Button>
            ));
          }
          catch (e) { setConfirm(false); toast(isApiError(e) ? e.message : t('Could not remove the file'), 'blocked'); }
        }} />
    </Drawer>
  );
}

/** How long a refused upload stays listed: the API keeps it, and has no way to dismiss one. */
const REFUSED_DAYS = 7;
/** The states of an upload that is still on its way: the server has not finished with it. */
const ON_ITS_WAY: readonly Upload['status'][] = ['PENDING_UPLOAD', 'QUARANTINED', 'SCANNING'];

/** Uploads still on their way, and the ones that did not make it in the last REFUSED_DAYS. Read once when the page opens: a refused file does not leave the list while someone is looking at it. */
function useUploadGroups(): { moving: Upload[]; stopped: Upload[] } {
  const all = useUploads().data ?? [];
  const [since] = useState(() => Date.now() - REFUSED_DAYS * 24 * 3600 * 1000);
  return {
    moving: all.filter((u) => ON_ITS_WAY.includes(u.status)),
    stopped: all.filter((u) => u.status !== 'READY' && !ON_ITS_WAY.includes(u.status) && Date.parse(u.created_at) >= since),
  };
}

/**
 * One line under the header while uploads are on their way or refused (Prabhu's review of #65):
 * the upload cards sit below the library, so with a full page it is out of view.
 * The line says what changed without moving the images, and links down to the card.
 */
function UploadsNotice(): ReactElement | null {
  const t = useT();
  const groups = useUploadGroups();
  const moving = groups.moving.length;
  const refused = groups.stopped.length;
  if (!moving && !refused) return null;
  // The link goes to the card that needs the person: the refused files first.
  const target = t(refused ? 'Uploads not added' : 'Uploads in progress');
  const parts = [
    moving ? t(moving === 1 ? '{n} upload being checked' : '{n} uploads being checked', { n: moving }) : '',
    refused ? t('{n} not added', { n: refused }) : '',
  ].filter(Boolean);
  return (
    <HStack gap={2} vAlign="center" wrap="wrap" role="status" aria-label={t('Uploads')}>
      <Icon name={refused ? 'alert-circle' : 'clock'} size={16} color={refused ? 'warning' : 'secondary'} />
      <Text type="body">{parts.join(' · ')}</Text>
      <Link hasUnderline type="supporting" onClick={() => document.querySelector(`[aria-label="${target}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
        {t('See uploads')}
      </Link>
    </HStack>
  );
}

/**
 * Uploads that are not in the library, from the server's list, so a refresh shows the same state.
 * Two cards (Praneeth, 15 Dec 2026: a refused file is not "in progress"): uploads still on their way,
 * and uploads that did not make it (refused, or never sent), for REFUSED_DAYS after they started.
 */
function UploadsInProgress(): ReactElement | null {
  const t = useT();
  const { moving, stopped } = useUploadGroups();
  if (!moving.length && !stopped.length) return null;
  return (
    <VStack gap={4}>
      {moving.length > 0 && (
        <UploadsCard label="Uploads in progress" icon="up" info={TERMS.media.uploads.meaning} rows={moving}
          line="Files appear in the library once the server has checked them." />
      )}
      {stopped.length > 0 && (
        <UploadsCard label="Uploads not added" icon="warn" rows={stopped}
          line={t('These files were refused or never arrived, so they are not in the library. Upload a corrected file to use it. Each stays listed for {days} days.', { days: REFUSED_DAYS })} />
      )}
    </VStack>
  );
}

function UploadsCard({ label, icon, info, line, rows }: { label: string; icon: IconName; info?: string; line: string; rows: Upload[] }): ReactElement {
  const { context } = useSession();
  const t = useT();
  const studyTitle = (id: string) => context.studies.find((s) => s.study_id === id)?.study_title ?? t('A study you cannot see');
  const columns: TableColumn<Upload>[] = [
    { key: 'name', header: t('File'), width: proportional(2, { minWidth: 180 }), renderCell: (u) => <Text type="body" weight="semibold">{u.name}</Text> },
    { key: 'study_id', header: t('Study'), width: proportional(2, { minWidth: 160 }), renderCell: (u) => studyTitle(u.study_id) },
    {
      key: 'status', header: t('Status'), width: proportional(3, { minWidth: 240 }),
      renderCell: (u) => (
        <VStack gap={1} hAlign="start">
          <Badge variant={UPLOAD_STATE[u.status].tone}>{UPLOAD_STATE[u.status].word}</Badge>
          <Text type="supporting" color="secondary">{u.reason?.message ?? t(UPLOAD_STATE[u.status].hint)}</Text>
          {u.scan?.simulated && <Text type="supporting" color="secondary">{t('Scan simulated in this environment.')}</Text>}
        </VStack>
      ),
    },
    { key: 'created_at', header: t('Started'), width: pixel(140), renderCell: (u) => <Timestamp value={u.created_at} format="relative" /> },
  ];
  return (
    <Card aria-label={label} data-tour="uploads-progress">
      <CardHead title={label} icon={icon} info={info} />
      <Text type="body" color="secondary">{t(line)}</Text>
      <Table<Upload> data={rows} columns={columns} idKey="asset_id" density="balanced" dividers="rows" />
    </Card>
  );
}

function UploadDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const withVideo = !useInDevelopment('mediaVideo');
  const { toast } = useToast();
  const { context } = useSession();
  const limits = useUploadLimits();
  const { upload, step } = useMediaUpload();
  const studies = context.studies;
  const [file, setFile] = useState<File | null>(null);
  const [studyId, setStudyId] = useState(studies.length === 1 ? studies[0].study_id : '');
  const [release, setRelease] = useState<ReleaseAnswers>(NO_RELEASE_ANSWERS);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [refused, setRefused] = useState<Upload | null>(null);

  const clear = (k: string) => setErrors((x) => ({ ...x, [k]: '' }));

  const submit = async () => {
    const e: Record<string, string> = {};
    const lim = limits.data;
    if (!file) e.file = t('Choose a file to upload.');
    else if (lim) { const p = withVideo ? clientFileProblem(file, lim, t) : mediaFileProblem(file, lim, t); if (p) e.file = p; }
    if (!studyId) e.study = t('Choose the study the file is for.');
    Object.assign(e, releaseErrors(release));
    setErrors(e);
    const person = release.person;
    if (Object.values(e).some(Boolean) || !file || !lim || !person) return;
    setRefused(null);
    try {
      const u = await upload.mutateAsync([file, {
        study_id: studyId,
        authorization: authorizationOf({ ...release, person }),
      }]);
      if (u.status === 'REJECTED') { setRefused(u); return; }
      if (u.status === 'READY') toast(t('Uploaded and checked'), 'done', t('The file is in the library.'));
      else toast(t('Uploaded'), 'waiting', t('The server is still checking it. Follow it under Uploads in progress.'));
      onClose();
    } catch {
      // Shown in the dialog from upload.error; the same file and answers continue the same upload.
    }
  };

  const status = (k: string) => (errors[k] ? { type: 'error' as const, message: errors[k] } : undefined);
  const lim = limits.data;
  const running = upload.isPending;
  return (
    <Modal open onClose={onClose} title={t('Upload media')} size="lg"
      footer={(<><Button variant="ghost" onClick={onClose}>{running ? 'Close' : 'Cancel'}</Button><Button variant="primary" icon="up" loading={running} disabled={!lim} onClick={() => void submit()}>Upload</Button></>)}>
      <VStack gap={5}>
        {limits.isError && <Alert tone="blocked" title="Upload is not available">{t('The upload limits could not be read. Close this and try again.')}</Alert>}
        {/* Any video passes the picker, so an iPhone MOV gets the MP4 export advice from clientFileProblem instead of being dropped. */}
        <FileInput label={t('File')} labelTooltip={lim ? uploadLimitWords(lim, withVideo, t) : t('Reading what this environment accepts…')} mode="dropzone" accept={lim ? [...lim.image_types, ...(withVideo ? ['video/*'] : [])].join(',') : undefined} isRequired isDisabled={running}
          value={file} onChange={(f) => { setFile(Array.isArray(f) ? f[0] ?? null : f); clear('file'); setRefused(null); }}
          status={status('file')} statusVariant="detached" />
        <Select label={t('Study')} info={t('Decides who can see and use the file. Pick the study it belongs to.')} required value={studyId} disabled={running} onChange={(ev) => { setStudyId(ev.target.value); clear('study'); }}
          error={errors.study || undefined}>
          <option value="" disabled>{t('Choose a study')}</option>
          {studies.map((s) => <option key={s.study_id} value={s.study_id}>{s.study_title}</option>)}
        </Select>
        <ReleaseQuestions value={release} disabled={running} errors={errors}
          onChange={(next) => { setRelease(next); clear('person'); clear('ref'); clear('ends'); }} />
        {step && <Text type="body" color="secondary" role="status">{t(UPLOAD_STEP_WORD[step])}</Text>}
        {running && <Text type="supporting" color="secondary">{t('You can close this window; the server keeps checking the file and it is listed under Uploads in progress.')}</Text>}
        {refused && (
          <Alert tone="blocked" title="The server refused the file">{t('{reason} Choose another file to try again.', { reason: refused.reason?.message ?? t('It cannot be used.') })}</Alert>
        )}
        {upload.error && !running && (
          <Alert tone="blocked" title="The file was not uploaded">
            {t('{reason} Press Upload again to continue the same upload.', { reason: isApiError(upload.error) ? upload.error.message : t('Something went wrong while sending it.') })}
          </Alert>
        )}
      </VStack>
    </Modal>
  );
}
