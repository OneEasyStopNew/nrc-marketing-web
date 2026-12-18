import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type ReactElement } from 'react';
import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { FileInput } from '@/components/ui/fields';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Lightbox } from '@astryxdesign/core/Lightbox';
import { Overlay } from '@astryxdesign/core/Overlay';
import { frameWidth } from '@/components/media/ImageFrame';
import { Text } from '@/components/ui/Text';
import { Thumbnail } from '@astryxdesign/core/Thumbnail';
import { MAX_IMAGES } from '@/api/clientCreatives';
import { isUploadMoving, type Upload } from '@/api/uploads';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { InfoTip } from '@/components/ui/InfoTip';
import { useT } from '@/context/LanguageContext';
import { Alert, Seg } from '@/components/ui/Misc';
import { MediaChooser } from './MediaChooser';
import { fmtBytes } from '@/pages/shared/ui';
import { countLabel, type MediaKind } from './uploadRules';
import type { Tx } from '../tx';

/** One file the user chose: uploading, or as the server answered (NRC-3 upload). */
export interface Picked {
  localId: string;
  name: string;
  kind: MediaKind;
  bytes: number;
  /** A preview read straight from the chosen file; held in memory only, never stored. */
  previewUrl: string;
  uploading: boolean;
  upload?: Upload;
  error?: string;
}

/** The largest file the picker lets through; the server's own limits are checked before sending. */
const PICKER_MAX_BYTES = 200_000_000;

const HELP_ONE = 'A feed post takes one image or one video. Point at the file, or tab to it, to preview or replace it. Files are checked for safety when they arrive.';

function meta(f: Picked, t: Tx): string {
  const u = f.upload;
  const size = fmtBytes(u?.size_bytes ?? f.bytes);
  const dims = u?.width_px && u.height_px ? `${u.width_px}×${u.height_px} · ` : '';
  const seconds = u?.video ? Math.round(u.video.duration_ms / 1000) : null;
  if (f.kind === 'video') return `${t('Video')} · ${seconds != null ? `${seconds} s · ` : ''}${dims}${size}`;
  return `${dims}${size}`;
}

type State = 'checking' | 'ready' | 'refused';
const stateOf = (f: Picked): State => (f.uploading || (f.upload && isUploadMoving(f.upload.status)) ? 'checking' : f.error || f.upload?.status !== 'READY' ? 'refused' : 'ready');
const STATE_WORD: Record<State, string> = { checking: 'Checking', ready: 'Ready', refused: 'Not allowed' };

/** "Checking…" while the file is checked, then Ready or Not allowed with the reason. */
function statusOf(f: Picked, t: Tx): ReactElement {
  const state = stateOf(f);
  const reason = f.error ?? (f.upload?.status === 'EXPIRED' ? t('The upload expired before the file arrived. Remove it and add it again.') : f.upload?.reason?.message);
  return (
    <VStack gap={1}>
      {state === 'checking'
        ? <Text type="supporting" color="secondary"><span className="live-text">{t('Checking…')}</span></Text>
        : <HStack><Badge variant={state === 'ready' ? 'done' : 'blocked'}>{t(STATE_WORD[state])}</Badge></HStack>}
      {state === 'refused' && reason && <Text type="supporting" color="secondary" wordBreak="break-word">{reason}</Text>}
    </VStack>
  );
}

/**
 * The "Images or video" field of Check an existing post: a large drop area while
 * it is empty, then small preview tiles in posting order with one "Add" tile
 * after them. A click opens the file large (Astryx Lightbox); dragging a tile,
 * or Alt and an arrow key, moves it; Delete removes it.
 */
export function UploadTiles({ files, limit = MAX_IMAGES, ratio = 1, error, notes, disabled = false, onAdd, onRemove, onMove, studyId, onPick }: {
  files: Picked[];
  /** How many files the post holds (fileLimit); 1 shows the one file large and centred. */
  limit?: number;
  /** The post format's width / height, for the one-file preview. */
  ratio?: number;
  error?: string;
  notes?: string;
  disabled?: boolean;
  onAdd: (files: File[]) => void;
  onRemove: (localId: string) => void;
  onMove: (from: number, to: number) => void;
  /** The post's study, for "From Media". */
  studyId?: string;
  /** A file chosen from Media (an upload of this study), added as it is. */
  onPick?: (file: Picked) => void;
}): ReactElement {
  const t = useT();
  const [viewing, setViewing] = useState<number | null>(null);
  // Where the files come from (Praneeth, 15 Dec 2026): this computer, or the Media library.
  const [source, setSource] = useState<'computer' | 'media'>('computer');
  const canPick = !!studyId && !!onPick;
  const dragFrom = useRef<number | null>(null);
  const refocus = useRef<string | null>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const single = limit === 1;
  const hasVideo = files.some((f) => f.kind === 'video');
  const room = !hasVideo && files.length < MAX_IMAGES;
  const status = error ? { type: 'error' as const, message: error } : undefined;
  const pick = (picked: File | File[] | null) => { const list = Array.isArray(picked) ? picked : picked ? [picked] : []; if (list.length) onAdd(list); };

  // After a keyboard move, focus stays on the tile that moved.
  useEffect(() => {
    if (!refocus.current) return;
    document.querySelector<HTMLElement>(`[data-tile="${refocus.current}"] [aria-label^="Open "]`)?.focus();
    refocus.current = null;
  }, [files]);
  // The large view closes when its file goes away.
  if (viewing !== null && viewing >= files.length) setViewing(files.length ? files.length - 1 : null);

  const keys = (e: KeyboardEvent, i: number, f: Picked) => {
    if (disabled) return;
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const to = e.key === 'ArrowLeft' ? i - 1 : i + 1;
      if (to < 0 || to >= files.length) return;
      e.preventDefault();
      refocus.current = f.localId;
      onMove(i, to);
    } else if (e.key === 'Delete' && !f.uploading) {
      e.preventDefault();
      onRemove(f.localId);
    }
  };
  const drop = (e: DragEvent, i: number) => {
    if (dragFrom.current === null) return;
    e.preventDefault();
    e.stopPropagation();
    if (dragFrom.current !== i) onMove(dragFrom.current, i);
    dragFrom.current = null;
  };

  const fromMedia = canPick && source === 'media';
  return (
    <VStack gap={2}>
      {/* One label only (15 Dec 2026): while the drop area shows, it carries "Images or video" itself. */}
      {(files.length > 0 || fromMedia) && (
        <HStack gap={2} vAlign="center" hAlign="between">
          <HStack gap={1} vAlign="center">
            <Text type="body" weight="medium">{t('Images or video')}</Text>
            <InfoTip text={single ? HELP_ONE : t('Up to {max} images for a carousel, or one video. The order shown is the order they are posted in. Click a file to see it large; drag it, or press Alt and an arrow key, to move it. Files are checked for safety when they arrive.', { max: MAX_IMAGES })} label="About images or video" />
          </HStack>
          {files.length > 0 && !single && <Text type="supporting" color="secondary">{countLabel(files.map((f) => f.kind), MAX_IMAGES, t)}</Text>}
        </HStack>
      )}
      {canPick && (!single || files.length === 0) && room && (
        <HStack>
          <Seg label="Where the files come from" value={source} onChange={setSource}
            options={[{ id: 'computer', label: 'From this computer', icon: 'up' }, { id: 'media', label: 'From Media', icon: 'img' }]} />
        </HStack>
      )}

      {fromMedia && room && studyId && onPick ? (
        <MediaChooser studyId={studyId} disabled={disabled} onPick={onPick} />
      ) : files.length === 0 ? (
        // Several files are let through even for one file, so planAdd keeps the first and says why.
        <FileInput label="Images or video" labelTooltip={single ? 'Add one image or one video of the post.' : t('Add up to {max} images, or one video, of the post.', { max: MAX_IMAGES })} mode="dropzone" isMultiple accept="image/*,video/*" value={[]} maxSize={PICKER_MAX_BYTES}
          isDisabled={disabled} placeholder={single ? 'Choose a file or drop it here' : 'Choose files or drop them here'}
          status={status} statusVariant="detached" onChange={pick} />
      ) : single ? (
        // One file: shown large in the middle; pointing at it (or tabbing to it) shows Preview and Replace.
        <HStack hAlign="center">
          {files.slice(0, 1).map((f) => (
            <VStack key={f.localId} gap={2} width="100%" maxWidth={Math.min(320, frameWidth(ratio))} data-tile={f.localId}>
              <Overlay showOn="hover" align="center" content={(
                <HStack gap={2} hAlign="center" wrap="wrap">
                  <Button size="sm" icon="eye" onClick={() => setViewing(0)}>Preview</Button>
                  <Button size="sm" icon="refresh" disabled={disabled || f.uploading} onClick={() => replaceInput.current?.click()}>
                    {f.kind === 'video' ? 'Replace video' : 'Replace image'}
                  </Button>
                </HStack>
              )}>
                <AspectRatio ratio={ratio} fit="cover">
                  {f.kind === 'image'
                    ? <img src={f.previewUrl} alt={f.name} />
                    : <video src={f.previewUrl} muted preload="metadata" aria-label={f.name} />}
                </AspectRatio>
              </Overlay>
              <HStack gap={2} vAlign="center" hAlign="between">
                <VStack gap={0.5}>
                  <Text type="supporting" weight="medium" maxLines={1}>{f.name}</Text>
                  <Text type="supporting" color="secondary" maxLines={1}>{meta(f, t)}</Text>
                </VStack>
                <Button variant="ghost" size="sm" icon="x" aria-label={t('Remove {name}', { name: f.name })} disabled={f.uploading || disabled}
                  onClick={() => onRemove(f.localId)}>Remove</Button>
              </HStack>
              {statusOf(f, t)}
            </VStack>
          ))}
          <input ref={replaceInput} type="file" hidden accept="image/*,video/*" aria-label={t('Replace the file')}
            onChange={(e) => { const list = Array.from(e.target.files ?? []); e.target.value = ''; if (list.length) onAdd(list); }} />
        </HStack>
      ) : (
        <HStack gap={3} wrap="wrap" vAlign="start" role="list" aria-label={t('Chosen files, in posting order')}>
          {files.map((f, i) => {
            const state = stateOf(f);
            return (
              <VStack key={f.localId} role="listitem" gap={1} width={112} data-tile={f.localId}
                draggable={!disabled}
                onDragStart={(e: DragEvent) => { dragFrom.current = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', f.localId); }}
                onDragEnd={() => { dragFrom.current = null; }}
                onDragOver={(e: DragEvent) => { if (dragFrom.current !== null) e.preventDefault(); }}
                onDrop={(e: DragEvent) => drop(e, i)}
                onKeyDown={(e: KeyboardEvent) => keys(e, i, f)}>
                  <Thumbnail src={f.kind === 'image' ? f.previewUrl : undefined} alt={f.name}
                    label={f.name}
                    isLoading={state === 'checking' && f.kind === 'image'} isDisabled={disabled}
                    onClick={() => setViewing(i)}
                    onRemove={f.uploading || disabled ? undefined : () => onRemove(f.localId)} showRemoveOn="always" />
                <Text type="supporting" weight="medium" maxLines={1}>{i + 1}. {f.name}</Text>
                <Text type="supporting" color="secondary" maxLines={1}>{meta(f, t)}</Text>
                {statusOf(f, t)}
              </VStack>
            );
          })}
          {(room || hasVideo) && (
            <FileInput label={hasVideo ? 'Replace video' : 'Add images'} labelTooltip={hasVideo ? 'Choose a new video to take the place of the current one.' : 'Add more images to this post, in the order you want them posted.'} mode="dropzone" isMultiple={!hasVideo} accept="image/*,video/*"
              value={hasVideo ? null : []} maxSize={PICKER_MAX_BYTES} width={112} isDisabled={disabled}
              placeholder={hasVideo ? 'Replace video' : 'Add'} onChange={pick} />
          )}
        </HStack>
      )}

      {files.length > 0 && error && <Alert tone="blocked">{error}</Alert>}
      {notes && <Text type="supporting" color="secondary" role="status">{notes}</Text>}

      {/* Only on the page while open, so its captions never repeat the status words. */}
      {viewing !== null && (
        <Lightbox isOpen onOpenChange={(open) => { if (!open) setViewing(null); }}
          index={viewing} onIndexChange={setViewing} hasAutoPlay
          media={files.map((f) => ({
            src: f.previewUrl, alt: f.name, type: f.kind,
            caption: `${f.name} · ${meta(f, t)} · ${t(STATE_WORD[stateOf(f)])}`,
          }))} />
      )}
    </VStack>
  );
}
