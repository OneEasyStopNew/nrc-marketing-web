import { useEffect, type ReactElement, type ReactNode } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Stack } from '@astryxdesign/core/Stack';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { useSession } from '@/auth/AuthProvider';
import { IMAGE_TEXT_MAX, generationModelsApi, type GenerationModel, type RequestProblem } from '@/api/generationModels';
import type { ImageChoice } from '@/api/jobs';
import { fmtUsd } from '@/api/usage';
import { Textarea } from '@/components/ui/Form';
import { Alert, SkeletonRows } from '@/components/ui/Misc';
import { charCount } from '@/lib/utils';

/** What the creator has chosen so far. `model` is empty until they pick one: the default is used. */
export interface ModelChoiceValue {
  /** Words in the picture. Starts at "No text", as the image step shows it. */
  text: boolean;
  model: string;
  imageText: string;
}

export const EMPTY_CHOICE: ModelChoiceValue = { text: false, model: '', imageText: '' };

/**
 * The models offered for an answer, as many as the backend lists: the ones
 * that write words in images for "With words", every other one for "No text".
 */
export const modelsFor = (text: boolean, models: GenerationModel[]): GenerationModel[] => models.filter((m) => m.text_in_image === text);

/** The model the choice stands for: the one picked for this answer, else that list's default, else its first. */
export function chosenModel(v: ModelChoiceValue, models: GenerationModel[]): GenerationModel | undefined {
  const list = modelsFor(v.text, models);
  return list.find((m) => m.model === v.model) ?? list.find((m) => m.is_default) ?? list[0];
}

/** The job request for a complete choice, or null while something is missing. */
export function choiceToRequest(v: ModelChoiceValue, models: GenerationModel[] | undefined): ImageChoice | null {
  if (!models) return null;
  const model = chosenModel(v, models);
  if (!model) return null;
  if (!v.text) return { model: model.model };
  if (!v.imageText.trim() || charCount(v.imageText) > IMAGE_TEXT_MAX) return null;
  return { model: model.model, image_text: v.imageText };
}

export function useGenerationModels(enabled: boolean): UseQueryResult<GenerationModel[]> {
  const { context } = useSession();
  return useQuery({ queryKey: ['generation-models', context.tenant.tenant_id], queryFn: ({ signal }) => generationModelsApi.list(signal), enabled, staleTime: 5 * 60_000 });
}

/** A model's name in the list; the compact row adds its estimated price, labelled as an estimate. */
const optionLabel = (m: GenerationModel, withPrice = false): string =>
  `${m.label}${m.is_default ? ' · default' : ''}${withPrice && m.price_usd ? ` · ~${fmtUsd(m.price_usd)} an image (estimate)` : ''}`;
/** The model's price for one image, as the backend estimates it; null when none is reported. */
const estimate = (m: GenerationModel | undefined): string | null => (m?.price_usd ? fmtUsd(m.price_usd) : null);

/**
 * NRC-21, the image step in one row: "Text in the image" (No text or With
 * words), the image model, and the Generate button passed in as `action`.
 *
 * - No text: the models that do not write words, the default chosen to start with; no image text is sent.
 * - With words: the models that write words in images, and the exact words, required and capped.
 * - The model list is never disabled for being short: it shows what the backend lists for the answer.
 * - Under the row: what the answer does, and how much of the model's brief limit is left.
 * - `compact` (once the draft has an image): no visible labels or line under the row; the price
 *   is in each model's name and the characters left go to the step header through `onCharsLeft`.
 */
export function ModelChoice({ value, onChange, brief, problem, disabled, action, compact = false, onCharsLeft }: {
  value: ModelChoiceValue;
  onChange: (v: ModelChoiceValue) => void;
  /** The saved brief, to count what the chosen model leaves. */
  brief: string;
  problem: RequestProblem | null;
  disabled: boolean;
  /** The Generate button, shown at the end of the row. */
  action: ReactNode;
  compact?: boolean;
  /** Told how many characters the chosen model leaves, or null while unknown. */
  onCharsLeft?: (left: number | null) => void;
}): ReactElement {
  const q = useGenerationModels(true);
  // Phones stack the three controls; wider screens keep one row and shorten a long model name instead.
  const narrow = useMediaQuery('(max-width: 640px)');
  const chosenNow = q.data ? chosenModel(value, q.data) : undefined;
  const leftNow = chosenNow ? chosenNow.max_brief_chars - charCount(brief) - (value.text ? charCount(value.imageText) : 0) : null;
  useEffect(() => { onCharsLeft?.(leftNow); }, [leftNow, onCharsLeft]);
  useEffect(() => () => onCharsLeft?.(null), [onCharsLeft]);
  if (q.isPending) return <SkeletonRows rows={2} />;
  if (q.isError) return <Alert tone="waiting" title="The image models could not be loaded">Reload the page to try again. Nothing is generated without a model.</Alert>;

  const models = q.data;
  const chosen = chosenModel(value, models);
  const offered = modelsFor(value.text, models);
  const hasWordsModel = modelsFor(true, models).length > 0;
  const left = leftNow;
  const set = (p: Partial<ModelChoiceValue>) => onChange({ ...value, ...p });
  const cost = estimate(chosen);
  const imageTextError = problem?.field === 'image_text'
    ? problem.message
    : charCount(value.imageText) > IMAGE_TEXT_MAX ? `Shorten it to ${IMAGE_TEXT_MAX} characters.` : undefined;

  return (
    <VStack gap={3}>
      <Stack direction={narrow ? 'vertical' : 'horizontal'} gap={narrow ? 4 : compact ? 3 : 5} vAlign={narrow ? undefined : compact ? 'center' : 'end'}>
        <VStack gap={1.5} width={narrow ? '100%' : 220}>
          {!compact && <Text type="body" weight="medium">Text in the image</Text>}
          <SegmentedControl label="Text in the image" layout="fill" isDisabled={disabled}
            value={value.text ? 'words' : 'none'}
            onChange={(v) => set({ text: v === 'words' })}>
            <SegmentedControlItem value="none" label="No text" />
            <SegmentedControlItem value="words" label="With words" isDisabled={!hasWordsModel} />
          </SegmentedControl>
        </VStack>
        <StackItem size="fill">
          <VStack width="100%">
            {/* Never disabled for having one model: the list is whatever the backend offers for this answer. */}
            <Selector label="Image model" isLabelHidden={compact} width="100%" isDisabled={disabled}
              value={chosen?.model}
              options={offered.map((m) => ({ value: m.model, label: optionLabel(m, compact) }))}
              onChange={(v) => v && set({ model: v })}
              status={problem?.field === 'model' ? { type: 'error', message: problem.message } : undefined} statusVariant="detached" />
          </VStack>
        </StackItem>
        {/* A static item never shrinks, so the button keeps its whole label; the model name gives way instead. */}
        {narrow ? <HStack>{action}</HStack> : <StackItem>{action}</StackItem>}
      </Stack>

      {value.text && chosen && (
        <Textarea label="Words to show in the image" required rows={3} value={value.imageText} limit={IMAGE_TEXT_MAX} disabled={disabled}
          help={`Exactly the words to show, one line per line. They are checked against the rules like the caption. ${chosen.label} writes them into the picture.`}
          error={imageTextError}
          onChange={(e) => set({ imageText: e.target.value })} />
      )}

      {left != null && left < 0
        ? <Alert tone="blocked" title={`${-left} characters too long for ${chosen?.label ?? 'this model'}`}>Shorten the {value.text ? 'brief or the words in the image' : 'brief'}, validate it again, then generate.</Alert>
        : !compact && (
          <HStack gap={4} vAlign="center" wrap="wrap">
            <Text type="supporting" color="secondary">
              Your answer sets which models are offered.
              {cost && <> Estimate: <Text type="supporting" weight="semibold" color="primary">{cost}</Text> an image.</>}
            </Text>
            <StackItem size="fill">{null}</StackItem>
            {left != null && (
              <Text type="supporting" color="secondary">
                <Text type="code" color="primary">{left}</Text> characters left for the brief{value.text ? ' and the words' : ''}
              </Text>
            )}
          </HStack>
        )}
      {problem?.field === 'brief' && <Alert tone="blocked" title={problem.message} />}
    </VStack>
  );
}
