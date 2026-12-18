import { useState, type ReactElement } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { RadioList, RadioListItem } from '@/components/ui/fields';
import { useT } from '@/context/LanguageContext';
import { useSession } from '@/auth/AuthProvider';
import { assetsApi } from '@/api/assets';
import type { Creative } from '@/api/creatives';
import { Button } from '@/components/ui/Button';
import { EmptyState, ListPager } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { useCursorList } from '@/lib/useCursorList';
import { mediaName, videoLength } from '@/pages/media/mediaLabels';
import { QueryState } from '@/pages/shared/ui';
import { useStartValidation } from '@/pages/validation/useValidation';
import { checkableVideos } from '@/pages/validation/videoRules';

/**
 * "Check a video" (NRC-9, Firoz's API branch, not merged yet): checks an uploaded video of the
 * draft's study against its policy, for this version. The results page shows each finding at its
 * time. GET /media has no study filter, so each page of videos is filtered here.
 */

const PAGE_SIZES = [50] as const;

export function CheckVideo({ creative, disabled }: { creative: Creative; disabled?: boolean }): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* In a row, so the button (and its hover) keeps its own width instead of the step's full width. */}
      <HStack>
        <Button variant="ghost" size="sm" icon="video" disabled={disabled} data-tour="check-video"
          tip="Check an uploaded video of this study" onClick={() => setOpen(true)}>
          Check a video
        </Button>
      </HStack>
      {open && <Picker creative={creative} onClose={() => setOpen(false)} />}
    </>
  );
}

function Picker({ creative, onClose }: { creative: Creative; onClose: () => void }): ReactElement {
  const t = useT();
  const { context } = useSession();
  const [chosen, setChosen] = useState<string | null>(null);
  const { start, starting } = useStartValidation();
  const media = useCursorList(['media', context.tenant.tenant_id, 'videos-for', creative.study_id], (q, s) => assetsApi.media(q.cursor ?? null, q.limit, s, 'video'), PAGE_SIZES[0]);
  const choices = checkableVideos(media.items, creative.study_id);

  return (
    <Modal open onClose={onClose} title="Check a video" icon="video" size="lg"
      subtitle={t('Videos uploaded for this study. The check samples frames and listens to the speech; a person reviews anything it could not decide. It is recorded for version {n}.', { n: creative.version })}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!chosen} loading={starting} onClick={() => chosen && void start(creative, 'video', chosen)}>Check this video</Button>
        </>
      )}>
      <VStack gap={4}>
        <QueryState query={media.query} what="the uploaded videos">
          {() => choices.length
            ? (
              <RadioList label="Uploaded videos of this study" labelTooltip="Videos uploaded on the Media page for this study. Pick one to check." value={chosen ?? ''} onChange={setChosen}>
                {choices.map((m) => (
                  <RadioListItem key={m.asset_id} value={m.asset_id} label={mediaName(m)}
                    description={m.video ? `${videoLength(m.video.duration_ms)} · ${t(m.video.has_audio ? 'with sound' : 'no sound')}` : t('Video')} />
                ))}
              </RadioList>
            )
            : (
              <EmptyState kind="none" icon="video" title={t(media.page > 1 || media.hasMore ? 'None on this page' : 'No uploaded videos for this study')}
                description={t(media.hasMore
                  ? 'The library is read 50 files at a time and none of these is a video uploaded for this study. Look at the next page.'
                  : 'Upload one on the Media page, choosing this study, then come back.')} />
            )}
        </QueryState>
        {media.query.isSuccess && (media.page > 1 || media.hasMore) && (
          <ListPager page={media.page} pageSize={media.limit} shown={media.items.length} hasMore={media.hasMore} sizes={PAGE_SIZES} what="videos" onPage={media.toPage} onPageSize={media.setLimit} />
        )}
      </VStack>
    </Modal>
  );
}
