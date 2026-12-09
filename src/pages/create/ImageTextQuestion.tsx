import type { ReactElement, RefObject } from 'react';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { InfoTip } from '@/components/ui/InfoTip';
import { TERMS } from '@/config/help';
import { Textarea } from '@/components/ui/Form';
import { useT } from '@/context/LanguageContext';
import { TextFlags, type FlagRange } from './TextFlags';
import type { Flag } from './flagged';

/**
 * "Will the image show text?" in "Write the post" (the Create post design,
 * 2 Dec 2026). With words, the exact words are written here, saved with the
 * version like the brief and caption, and checked with them by one Validate.
 * They are one short line: the image model draws them as they are.
 *
 * The answer sets which image models the Image step offers. "With words" is
 * off when the backend lists no model that writes words in images.
 */
export function ImageTextQuestion({ limit, withWords, onChoose, words, onWords, disabled, canHaveWords, error, square, textRef, flags, onUse, onUseAll }: {
  /** Most characters for the words on the image (useTextLimits). */
  limit: number;
  withWords: boolean;
  onChoose: (withWords: boolean) => void;
  /** The words as they are in the box now. */
  words: string;
  onWords: (words: string) => void;
  disabled: boolean;
  /** At least one image model writes words. */
  canHaveWords: boolean;
  error?: string;
  /** The post is square, so the tip about short words names it. */
  square: boolean;
  textRef: RefObject<HTMLTextAreaElement | null>;
  /** The words the last check flagged, underlined inside the box. */
  flags: FlagRange[];
  /** Fix in place: one marked word's suggestion, or all of them (TextFlags). */
  onUse?: (flag: Flag) => void;
  onUseAll?: () => void;
}): ReactElement {
  const t = useT();
  const narrow = useMediaQuery('(max-width: 640px)');
  return (
    <VStack gap={3} data-tour="create-image-text">
      <VStack gap={1}>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <StackItem size="fill">
            <HStack gap={1} vAlign="center">
              <Text type="label">{t('Will the image show text?')}</Text>
              <InfoTip text={t(TERMS.create.imageText.meaning)} label={t('What "text on the image" means')} />
              <Text type="supporting" color="secondary">· {t('Required')}</Text>
            </HStack>
          </StackItem>
          <VStack width={narrow ? '100%' : 220}>
            <SegmentedControl label={t('Will the image show text?')} layout="fill" isDisabled={disabled}
              value={withWords ? 'words' : 'none'} onChange={(v) => onChoose(v === 'words')}>
              <SegmentedControlItem value="none" label={t('No text')} />
              <SegmentedControlItem value="words" label={t('With words')} isDisabled={!canHaveWords} />
            </SegmentedControl>
          </VStack>
        </HStack>
        <Text type="supporting" color="secondary">{t('The image model draws these words. Your answer also sets which image models are offered.')}</Text>
      </VStack>

      {withWords && (
        <AxCard variant="muted" padding={4}>
          {/* data-flag-host: the words the last check flagged are underlined inside the box (TextFlags, src/index.css). */}
          <div data-flag-host="">
            <Textarea ref={textRef} label={t('Text on the image')} required rows={1} value={words} disabled={disabled}
              info={t('The exact words that will appear in the picture. They are validated like the brief.')}
              limit={limit} error={error}
              note={t(square ? 'Keep it short. Long text is hard to read in a square post.' : 'Keep it short. Long text is hard to read in a post.')}
              // One line: a line break typed or pasted becomes a space.
              onChange={(e) => onWords(e.target.value.replace(/[\r\n]+/g, ' '))} />
            <TextFlags target={textRef} text={words} ranges={flags} onUse={onUse} onUseAll={onUseAll} />
          </div>
        </AxCard>
      )}
    </VStack>
  );
}
