import type { ReactElement } from 'react';
import { ImageFrame } from '@/components/media/ImageFrame';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { JOB_STEPS, type JobProgress } from '@/api/jobs';
import { Card, CardBody } from '@/components/ui/Card';
import { useT } from '@/context/LanguageContext';

/**
 * The Create post loading effects, copied from the "Create post flow" prototype (3 Dec 2026).
 * Astryx has no shimmering skeleton bar or glassy image loading, so the moving parts are the
 * labelled exception in src/index.css (data-sheen, data-glass-slot and its layers). With
 * reduced motion nothing moves; the words still say what is happening.
 */

/** One shimmering bar of the saving skeleton. */
function Sheen({ width, height = 12 }: { width: string | number; height?: number }): ReactElement {
  return <VStack width={width} height={height} data-sheen="" aria-hidden="true">{null}</VStack>;
}

/** The side panel while the draft is being created: a shimmering line over skeleton cards. */
export function SavingPanel(): ReactElement {
  const t = useT();
  return (
    <VStack gap={4} role="status">
      <Card>
        <CardBody>
          <VStack gap={4}>
            <Text type="large"><span className="live-text">{t('Saving the draft…')}</span></Text>
            <Sheen width="70%" />
            <Sheen width="45%" />
            <Sheen width="60%" />
            <Sheen width="60%" />
            <Sheen width={140} height={36} />
          </VStack>
        </CardBody>
      </Card>
      <Card>
        <CardBody>
          <VStack gap={3}><Sheen width="40%" height={16} /><Sheen width="80%" /><Sheen width="55%" /></VStack>
        </CardBody>
      </Card>
      <Card>
        <CardBody>
          <VStack gap={3}><Sheen width="50%" height={16} /><Sheen width="75%" /></VStack>
        </CardBody>
      </Card>
    </VStack>
  );
}

/**
 * The image area while an image is made: blurred colour blobs drifting under frosted glass, a
 * shine sweeping down, and a frosted pill with the job's real step and how far it got.
 */
export function GlassImage({ ratio, progress, again }: {
  ratio: number;
  /** The job's step, once it reports one. */
  progress?: JobProgress;
  /** The draft already had an image: this one replaces it. */
  again?: boolean;
}): ReactElement {
  const t = useT();
  const label = t(progress?.label ?? (again ? 'Generating a new image' : 'Generating the image'));
  const done = progress ? Math.round(((progress.step + 1) / JOB_STEPS.length) * 100) : 0;
  return (
    <ImageFrame ratio={ratio}>
      <div data-glass-slot="" data-gen="loading">
        <span data-blob="1" aria-hidden="true" />
        <span data-blob="2" aria-hidden="true" />
        <span data-blob="3" aria-hidden="true" />
        <span data-frost="" aria-hidden="true" />
        <span data-shine="" aria-hidden="true" />
        <div data-glass-pill="">
          <HStack gap={3} vAlign="center" role="status" aria-live="polite">
            <StackItem size="fill"><Text type="supporting" maxLines={1}><span className="live-text">{label}…</span></Text></StackItem>
            <span data-genbar="" aria-hidden="true"><VStack width={`${done}%`} height="100%" data-genbar-fill="">{null}</VStack></span>
          </HStack>
        </div>
      </div>
    </ImageFrame>
  );
}

/** Lays the glass over a new picture and slides it away, top to bottom, to reveal it. */
export function GlassReveal(): ReactElement {
  return (
    <div data-glass-slot="" data-gen="done" aria-hidden="true">
      <span data-blob="1" />
      <span data-blob="2" />
      <span data-blob="3" />
      <span data-frost="" />
    </div>
  );
}
