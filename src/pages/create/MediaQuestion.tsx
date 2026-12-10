import type { ReactElement } from 'react';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';

export type PostMedia = 'image' | 'video';

/**
 * "Media" in "Write the post" (Praneeth, 10 Dec 2026): Image or Video. Image keeps the question
 * about text on the image; Video has no words question, and step 4 offers the video inputs.
 */
export function MediaQuestion({ value, onChange, disabled }: {
  value: PostMedia;
  onChange: (m: PostMedia) => void;
  disabled: boolean;
}): ReactElement {
  const narrow = useMediaQuery('(max-width: 640px)');
  return (
    <VStack gap={1} data-tour="create-media">
      <HStack gap={3} vAlign="center" wrap="wrap">
        <StackItem size="fill">
          <HStack gap={1} vAlign="center">
            <Text type="label">Media</Text>
            <Text type="supporting" color="secondary">· Required</Text>
          </HStack>
        </StackItem>
        <VStack width={narrow ? '100%' : 220}>
          <SegmentedControl label="Media" layout="fill" isDisabled={disabled} value={value} onChange={(v) => onChange(v === 'video' ? 'video' : 'image')}>
            <SegmentedControlItem value="image" label="Image" />
            <SegmentedControlItem value="video" label="Video" />
          </SegmentedControl>
        </VStack>
      </HStack>
      <Text type="supporting" color="secondary">What the post shows. Step 4 generates it from the validated brief.</Text>
    </VStack>
  );
}
