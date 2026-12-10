import { useRef, type ReactElement } from 'react';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Heading, Text } from '@astryxdesign/core/Text';
import { useAsset } from '@/api/assets';
import type { ValidationRun } from '@/api/validations';
import { ImageFrame, videoFrameRatio } from '@/components/media/ImageFrame';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert, SkeletonRows } from '@/components/ui/Misc';
import { useT } from '@/context/LanguageContext';
import { AUDIO_WORD, CHECK_WORD, SOURCE_WORD, clock, framesText, gapsOf, spanText, splitByTime } from './videoRules';

/**
 * The checked video of a video run (NRC-9): the player, each finding at its time (a click seeks
 * the player there), the findings with no known time apart, and what was and was not examined.
 * The player is at most IMAGE_MAX_HEIGHT tall, so a 9:16 video stays on screen with its findings. It never
 * plays by itself; when the person presses play it plays with sound, with the browser's controls.
 */
export function VideoResult({ run: r }: { run: ValidationRun }): ReactElement {
  const t = useT();
  const asset = useAsset(r.asset_id);
  const player = useRef<HTMLVideoElement>(null);
  const { timed, untimed } = splitByTime(r.findings);
  const c = r.video_coverage;
  const seek = (ms: number) => {
    const v = player.current;
    if (!v) return;
    v.currentTime = ms / 1000;
    v.focus();
  };

  return (
    <VStack gap={5}>
      {asset.isPending && <SkeletonRows rows={4} />}
      {asset.isError && <Alert tone="waiting" title="The video could not be loaded">Findings are listed with their times.</Alert>}
      {asset.data?.download_url && (
        <ImageFrame ratio={videoFrameRatio(asset.data.width_px && asset.data.height_px ? asset.data.width_px / asset.data.height_px : 16 / 9)} fit="contain">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption -- the API gives no captions file for an uploaded video yet */}
          <video ref={player} src={asset.data.download_url} controls preload="metadata" playsInline aria-label={t('The video that was checked')} />
        </ImageFrame>
      )}

      {timed.length > 0 && (
        <VStack gap={3} aria-label={t('Findings in time')}>
          <Heading level={4}>{t('Findings in time')}</Heading>
          {timed.map(({ finding: f, video: v, index }) => (
            <HStack key={index} gap={3} vAlign="start">
              {/* The time button keeps its size; the words take the rest of the row and wrap. */}
              <StackItem>
                <Button size="sm" variant="secondary" icon="video" onClick={() => seek(v.start_ms)} disabled={!asset.data?.download_url}
                  aria-label={t('Play from {time}', { time: clock(v.start_ms) })} tip="Move the video to this moment">{clock(v.start_ms)}</Button>
              </StackItem>
              <StackItem size="fill">
                <VStack gap={0.5}>
                  <Text type="label">{spanText(v)} · {t(SOURCE_WORD[v.source])} · {f.rule_id}</Text>
                  <Text type="body" wordBreak="break-word">{f.explanation}</Text>
                  {v.source === 'AUDIO' && v.transcript_text && <Text type="supporting" color="secondary" wordBreak="break-word">{t('Said: “{text}”', { text: v.transcript_text })}</Text>}
                </VStack>
              </StackItem>
            </HStack>
          ))}
        </VStack>
      )}

      {untimed.length > 0 && (
        <VStack gap={2} aria-label={t('Findings with no known time')}>
          <Heading level={4}>{t('No known time')}</Heading>
          {untimed.map((f, i) => <Text key={i} type="body" wordBreak="break-word">{f.rule_id} · {f.explanation}</Text>)}
        </VStack>
      )}

      {c && (
        <VStack gap={3} aria-label={t('What was examined')}>
          <Heading level={4}>{t('What was examined')}</Heading>
          <Text type="supporting" color="secondary">{c.sampling_note}</Text>
          <MetadataList columns={2}>
            <MetadataListItem label={t('Length')}>{clock(c.duration_ms)}</MetadataListItem>
            <MetadataListItem label={t('Speech')}>{t(AUDIO_WORD[c.audio.status])}</MetadataListItem>
            <MetadataListItem label={t('Frames')}>{framesText(c.frames, t)}</MetadataListItem>
            {c.audio.languages.length > 0 && <MetadataListItem label={t('Languages heard')}>{c.audio.languages.join(', ')}</MetadataListItem>}
          </MetadataList>
          {gapsOf(c, t).length > 0 && (
            <Alert tone="waiting" title="Parts nobody looked at">
              <VStack gap={1}>
                {gapsOf(c, t).map((g, i) => (
                  <HStack key={i} gap={2} vAlign="center">
                    <Button size="sm" variant="ghost" onClick={() => seek(g.span.start_ms)} disabled={!asset.data?.download_url}
                      aria-label={t('Play from {time}', { time: clock(g.span.start_ms) })}>{spanText(g.span)}</Button>
                    <Text type="body">{g.label}</Text>
                  </HStack>
                ))}
              </VStack>
            </Alert>
          )}
          {c.disclosure && (
            <VStack gap={2} aria-label={t('Disclosure wording')}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Text type="label">{t('Disclosure wording')}</Text>
                <Badge variant={c.disclosure.overall === 'MET' ? 'done' : 'waiting'}>{CHECK_WORD[c.disclosure.overall]}</Badge>
                {c.disclosure.value_source === 'DEMO' && <Badge variant="neutral">Demo values</Badge>}
              </HStack>
              <MetadataList columns={2}>
                <MetadataListItem label={t('On screen (at least {time})', { time: clock(c.disclosure.min_visible_ms) })}>{t(CHECK_WORD[c.disclosure.duration])}</MetadataListItem>
                <MetadataListItem label={t('Text height')}>{t(CHECK_WORD[c.disclosure.height])}</MetadataListItem>
                <MetadataListItem label={t('Contrast')}>{t(CHECK_WORD[c.disclosure.contrast])}</MetadataListItem>
                <MetadataListItem label={t('Shown')}>
                  {c.disclosure.appearances.length ? c.disclosure.appearances.map((a) => spanText({ start_ms: a.first_ms, end_ms: a.last_ms })).join(', ') : t('Not seen')}
                </MetadataListItem>
              </MetadataList>
              {c.disclosure.value_source === 'DEMO' && (
                <Text type="supporting" color="secondary">{t("These values are placeholders until NRC approves them, so a shortfall needs a person's review and is never a fail.")}</Text>
              )}
            </VStack>
          )}
        </VStack>
      )}
    </VStack>
  );
}
