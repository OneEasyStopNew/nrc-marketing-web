import { useState, type ReactElement } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { VStack } from '@astryxdesign/core/Layout';
import { RadioList, RadioListItem } from '@/components/ui/fields';
import { Thumbnail } from '@astryxdesign/core/Thumbnail';
import { useT } from '@/context/LanguageContext';
import { useSession } from '@/auth/AuthProvider';
import { assetsApi } from '@/api/assets';
import { creativesApi, newIdempotencyKey, type Creative, type Versioned } from '@/api/creatives';
import { Button } from '@/components/ui/Button';
import { Alert, EmptyState, ListArea, ListPager } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { useToast } from '@/components/ui/Toast';
import { useCursorList } from '@/lib/useCursorList';
import { mediaName } from '@/pages/media/mediaLabels';
import { QueryState } from '@/pages/shared/ui';
import { adjustmentsText, attachProblem, attachableUploads } from './uploadedImageRules';

/**
 * "Use an uploaded image" on an Instagram feed draft (API main, POST /creatives/{id}/media). The API
 * makes one Instagram-ready JPEG of the chosen upload (white bars, never a crop); that copy becomes
 * the current version's image and is what is validated, approved and posted. No new version is made.
 * GET /media has no study filter, so each page of the library is filtered here.
 */

const PAGE_SIZES = [5, 10] as const;
const DEFAULT_SIZE = 10;

export function UseUploadedImage({ creative, etag, onAttached, disabled }: {
  creative: Creative;
  etag: string;
  onAttached: (next: Versioned) => void;
  disabled?: boolean;
}): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" icon="up" disabled={disabled} data-tour="use-uploaded-image"
        tip="Use an image already uploaded for this study instead of generating one" onClick={() => setOpen(true)}>
        Use an uploaded image
      </Button>
      {open && <Picker creative={creative} etag={etag} onClose={() => setOpen(false)} onAttached={(next) => { onAttached(next); setOpen(false); }} />}
    </>
  );
}

function Picker({ creative, etag, onClose, onAttached }: { creative: Creative; etag: string; onClose: () => void; onAttached: (next: Versioned) => void }): ReactElement {
  const t = useT();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const qc = useQueryClient();
  const { toast } = useToast();
  const [chosen, setChosen] = useState<string | null>(null);
  // One key per choice: a retry of the same choice resends it, a new choice gets a new one.
  const [key, setKey] = useState(newIdempotencyKey);
  const media = useCursorList(['media', tenant, 'uploads-for', creative.study_id], (q, s) => assetsApi.media(q.cursor ?? null, q.limit, s), DEFAULT_SIZE,
    // Next turns on only when the next page has an upload of this study to choose.
    (m) => attachableUploads([m], creative.study_id).length > 0);
  const choices = attachableUploads(media.items, creative.study_id);
  const attach = useMutation({
    mutationFn: async (assetId: string) => {
      const made = await creativesApi.attachUpload(creative.id, etag, assetId, key);
      return { made, next: await creativesApi.get(creative.id) };
    },
    onSuccess: ({ made, next }) => {
      void qc.invalidateQueries({ queryKey: ['media', tenant] });
      toast(t('Uploaded image in use'), 'done', `${adjustmentsText(made.adjustments, t)} ${t('Validate the image before it is submitted.')}`);
      onAttached(next);
    },
  });
  const choose = (id: string) => { setChosen(id); setKey(newIdempotencyKey()); attach.reset(); };

  return (
    <Modal open onClose={onClose} title="Use an uploaded image" icon="img" size="lg"
      subtitle={t('Images uploaded for this study. Instagram gets a copy fitted to its rules: white bars where needed, never a crop. That copy is what is checked, approved and posted.')}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!chosen} loading={attach.isPending} onClick={() => chosen && attach.mutate(chosen)}>Use this image</Button>
        </>
      )}>
      <VStack gap={4}>
        {attach.isError && <Alert tone="blocked" title={t('The image was not used')}>{attachProblem(attach.error, t)}</Alert>}
        <ListArea minHeight={Math.min(media.limit, 10) * 72}
          pager={media.query.isSuccess && (media.page > 1 || media.hasMore)
            ? <ListPager page={media.page} pageSize={media.limit} shown={media.items.length} hasMore={media.hasMore} sizes={PAGE_SIZES} what="library files" onPage={media.toPage} onPageSize={media.setLimit} />
            : null}>
        <QueryState query={media.query} what="the uploaded images">
          {() => choices.length
            ? (
              <RadioList label="Uploaded images of this study" labelTooltip="Choose the image to use for this post. Only images uploaded for this study are listed." value={chosen ?? ''} onChange={choose}>
                {choices.map((m) => (
                  <RadioListItem key={m.asset_id} value={m.asset_id} label={mediaName(m)} description={t('{w}×{h} px', { w: m.width_px, h: m.height_px })}
                    endContent={<Thumbnail src={m.download_url ?? undefined} alt={t('Uploaded file {name}', { name: mediaName(m) })} />} />
                ))}
              </RadioList>
            )
            : (
              <EmptyState kind="none" icon="img" title={t(media.page > 1 || media.hasMore ? 'None on this page' : 'No uploaded images for this study')}
                description={media.hasMore
                  ? t('The library is read {n} files at a time and none of these is an image uploaded for this study. Look at the next page.', { n: media.limit })
                  : t('Upload one on the Media page, choosing this study, then come back.')} />
            )}
        </QueryState>
        </ListArea>
      </VStack>
    </Modal>
  );
}
