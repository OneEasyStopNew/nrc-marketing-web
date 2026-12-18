import type { ReactElement } from 'react';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { useT } from '@/context/LanguageContext';
import { Text } from '@/components/ui/Text';
import { Icon } from '@/components/ui/Icon';
import { InfoTip } from '@/components/ui/InfoTip';

export type PostMedia = 'image' | 'video';

/** What the Media switch does, behind the info icon (Praneeth, 10 Dec 2026). */
export const MEDIA_INFO =
  'Image: step 4 makes a picture from the validated brief, and you choose whether it shows words. '
  + 'Video: step 4 makes a short clip from the validated brief; you pick the model, length, shape, resolution and sound.';

/**
 * "Media" at the top of "Write the post", above the brief (Praneeth, 10 Dec 2026): Image or Video,
 * Image to start with. Image keeps the question about text on the image under the brief; Video
 * removes it, and step 4 offers the video inputs. The explanation sits in a tooltip, not under it.
 */
export function MediaQuestion({ value, onChange, disabled }: {
  value: PostMedia;
  onChange: (m: PostMedia) => void;
  disabled: boolean;
}): ReactElement {
  const t = useT();
  const narrow = useMediaQuery('(max-width: 640px)');
  return (
    <HStack gap={3} vAlign="center" wrap="wrap" data-tour="create-media">
      <StackItem size="fill">
        <HStack gap={1} vAlign="center">
          <Text type="label">{t('Media')}</Text>
          <Text type="supporting" color="secondary">{t('· Required')}</Text>
          <InfoTip text={MEDIA_INFO} label={t('About Media')} />
        </HStack>
      </StackItem>
      <VStack width={narrow ? '100%' : 220}>
        <SegmentedControl label={t('Media')} layout="fill" isDisabled={disabled} value={value} onChange={(v) => onChange(v === 'video' ? 'video' : 'image')}>
          <SegmentedControlItem value="image" label={t('Image')} icon={<Icon name="img" />} />
          <SegmentedControlItem value="video" label={t('Video')} icon={<Icon name="film" />} />
        </SegmentedControl>
      </VStack>
    </HStack>
  );
}
