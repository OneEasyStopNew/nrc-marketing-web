import { useState, type ReactElement } from 'react';
import { VStack } from '@astryxdesign/core/Layout';
import { Thumbnail } from '@astryxdesign/core/Thumbnail';
import { useSession } from '@/auth/AuthProvider';
import { useT } from '@/context/LanguageContext';
import { assetsApi, type MediaItem } from '@/api/assets';
import { uploadsApi } from '@/api/uploads';
import { isApiError } from '@/api/errors';
import { RadioList, RadioListItem } from '@/components/ui/fields';
import { Button } from '@/components/ui/Button';
import { Alert, EmptyState, ListArea, ListPager } from '@/components/ui/Misc';
import { useCursorList } from '@/lib/useCursorList';
import { mediaName } from '@/pages/media/mediaLabels';
import { QueryState } from '@/pages/shared/ui';
import type { Picked } from './UploadTiles';

const PAGE_SIZES = [5, 10] as const;

/** Files of the library this post can use: uploaded for its study, images or videos, still in the library. */
export const usableUploads = (items: MediaItem[], studyId: string): MediaItem[] =>
  items.filter((m) => m.origin === 'uploaded' && m.study_id === studyId && !m.archived && (m.mime_type.startsWith('image/') || m.mime_type.startsWith('video/')));

/**
 * "From Media" in Check a post I already have (Praneeth, 15 Dec 2026): a file already uploaded for
 * this study, instead of one from this computer. It joins the post as that upload, read again from
 * the server (GET /assets/uploads/{id}), so it is checked like any other.
 */
export function MediaChooser({ studyId, disabled, onPick }: {
  studyId: string;
  disabled?: boolean;
  onPick: (file: Picked) => void;
}): ReactElement {
  const { context } = useSession();
  const t = useT();
  const [chosen, setChosen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const media = useCursorList(['media', context.tenant.tenant_id, 'client-post-uploads', studyId], (q, s) => assetsApi.media(q.cursor ?? null, q.limit, s), PAGE_SIZES[1],
    (m) => usableUploads([m], studyId).length > 0);
  const choices = usableUploads(media.items, studyId);

  const add = async () => {
    const m = choices.find((c) => c.asset_id === chosen);
    if (!m) return;
    setAdding(true);
    setProblem(null);
    try {
      const upload = await uploadsApi.get(m.asset_id);
      onPick({
        localId: crypto.randomUUID(), name: mediaName(m, t), kind: m.mime_type.startsWith('video/') ? 'video' : 'image',
        bytes: upload.size_bytes ?? 0, previewUrl: m.download_url ?? '', uploading: false, upload,
      });
      setChosen(null);
    } catch (e) {
      setProblem(isApiError(e) ? e.message : 'The file could not be read. Try again.');
    } finally {
      setAdding(false);
    }
  };

  return (
    <VStack gap={3}>
      {problem && <Alert tone="blocked" title="The file was not added">{problem}</Alert>}
      <ListArea minHeight={Math.min(media.limit, 5) * 72}
        pager={media.query.isSuccess && (media.page > 1 || media.hasMore)
          ? <ListPager page={media.page} pageSize={media.limit} shown={media.items.length} hasMore={media.hasMore} sizes={PAGE_SIZES} what="library files" onPage={media.toPage} onPageSize={media.setLimit} />
          : null}>
        <QueryState query={media.query} what="the uploaded files">
          {() => choices.length
            ? (
              <RadioList label="Uploaded files of this study" labelTooltip="Images and videos uploaded for this study on the Media page. Choose one, then add it to the post." value={chosen ?? ''} onChange={setChosen}>
                {choices.map((m) => (
                  <RadioListItem key={m.asset_id} value={m.asset_id} label={mediaName(m, t)}
                    description={m.mime_type.startsWith('video/') ? 'Video' : t('{w}×{h} px', { w: m.width_px, h: m.height_px })}
                    endContent={m.mime_type.startsWith('image/') ? <Thumbnail src={m.download_url ?? undefined} alt={t('Uploaded file {name}', { name: mediaName(m, t) })} /> : undefined} />
                ))}
              </RadioList>
            )
            : (
              <EmptyState kind="none" icon="img" title={media.page > 1 || media.hasMore ? 'None on this page' : 'No uploaded files for this study'}
                description={media.hasMore
                  ? t('None of these {n} files was uploaded for this study. Look at the next page.', { n: media.limit })
                  : 'Upload one on the Media page for this study, or choose From this computer.'} />
            )}
        </QueryState>
      </ListArea>
      <Button variant="secondary" icon="plus" disabled={!chosen || disabled} loading={adding} onClick={() => void add()}>Add to the post</Button>
    </VStack>
  );
}
