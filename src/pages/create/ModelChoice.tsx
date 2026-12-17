import { useEffect, type ReactElement, type ReactNode } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Stack } from '@astryxdesign/core/Stack';
import { useT } from '@/context/LanguageContext';
import { Selector } from '@/components/ui/Selector';
import { Text } from '@/components/ui/Text';
import { useSession } from '@/auth/AuthProvider';
import { IMAGE_TEXT_MAX, generationModelsApi, type GenerationModel, type RequestProblem } from '@/api/generationModels';
import type { ImageChoice } from '@/api/jobs';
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

/**
 * The job request for a complete choice, or null while something is missing. Only the model is
 * sent; with words, the saved words must exist (the backend refuses IMAGE_TEXT_REQUIRED otherwise).
 */
export function choiceToRequest(v: ModelChoiceValue, models: GenerationModel[] | undefined): ImageChoice | null {
  if (!models) return null;
  const model = chosenModel(v, models);
  if (!model) return null;
  if (!v.text) return { model: model.model };
  if (!v.imageText.trim() || charCount(v.imageText) > IMAGE_TEXT_MAX) return null;
  return { model: model.model };
}

export function useGenerationModels(enabled: boolean): UseQueryResult<GenerationModel[]> {
  const { context } = useSession();
  return useQuery({ queryKey: ['generation-models', context.tenant.tenant_id], queryFn: ({ signal }) => generationModelsApi.list(signal), enabled, staleTime: 5 * 60_000 });
}

/** US dollars with 2 to 4 decimals: "$0.04", "$0.0431". */
const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 });

/**
 * What one image costs on a model, from the backend's estimate: "$0.04 an image", or "about $0.04
 * an image" when the provider's price is not fixed. Nothing when the estimate is not a number.
 */
export function imagePrice(m: Pick<GenerationModel, 'estimated_usd_per_image' | 'price_is_fixed'>): string | null {
  const n = Number(m.estimated_usd_per_image);
  if (!m.estimated_usd_per_image || !Number.isFinite(n) || n < 0) return null;
  return `${m.price_is_fixed ? '' : 'about '}${USD.format(n)} an image`;
}

/**
 * A model's name in the list, with what one image costs (Praneeth, 15 Dec 2026: the creator sees
 * the cost before choosing; this ends the hold on showing cost, Firoz 4 Dec 2026).
 */
export const modelLabel = (m: GenerationModel): string => {
  const price = imagePrice(m);
  return `${m.label}${m.is_default ? ' · default' : ''}${price ? ` · ${price}` : ''}`;
};

/**
 * NRC-21, the image step in one row: the image model and the Generate button
 * passed in as `action` (the Create post design, 2 Dec 2026). Whether the image
 * shows words, and which words, is answered in "Write the post" and saved with
 * the version, so it arrives here in `value` and is not changed here.
 *
 * - No text: the models that do not write words, the default chosen to start with; no image text is sent.
 * - With words: the models that write words in images; the saved words are sent with the job.
 * - The model list is never disabled for being short: it shows what the backend lists for the answer.
 * - Under the row: how much of the model's brief limit is left. No price (on hold, Firoz 4 Dec 2026).
 * - `compact` (once the draft has an image): no visible label or line under the row; the
 *   characters left go to the step header through `onCharsLeft`.
 */
export function ModelChoice({ value, onChange, brief, problem, disabled, action, note, compact = false, onCharsLeft }: {
  value: ModelChoiceValue;
  onChange: (v: ModelChoiceValue) => void;
  /** The saved brief, to count what the chosen model leaves. */
  brief: string;
  problem: RequestProblem | null;
  disabled: boolean;
  /** The Generate button, shown at the end of the row. */
  action: ReactNode;
  /** Shown under the row, such as what must happen before generating. */
  note?: ReactNode;
  compact?: boolean;
  /** Told how many characters the chosen model leaves, or null while unknown. */
  onCharsLeft?: (left: number | null) => void;
}): ReactElement {
  const t = useT();
  const q = useGenerationModels(true);
  // Phones stack the controls; wider screens keep one row and shorten a long model name instead.
  const narrow = useMediaQuery('(max-width: 640px)');
  const chosenNow = q.data ? chosenModel(value, q.data) : undefined;
  const leftNow = chosenNow ? chosenNow.max_brief_chars - charCount(brief) - (value.text ? charCount(value.imageText) : 0) : null;
  useEffect(() => { onCharsLeft?.(leftNow); }, [leftNow, onCharsLeft]);
  useEffect(() => () => onCharsLeft?.(null), [onCharsLeft]);
  if (q.isPending) return <SkeletonRows rows={2} />;
  if (q.isError) return <Alert tone="waiting" title={t('The image models could not be loaded')}>{t('Reload the page to try again. Nothing is generated without a model.')}</Alert>;

  const models = q.data;
  const chosen = chosenModel(value, models);
  const offered = modelsFor(value.text, models);
  const left = leftNow;

  return (
    <VStack gap={3}>
      <Stack direction={narrow ? 'vertical' : 'horizontal'} gap={narrow ? 4 : 3} vAlign={narrow ? undefined : 'end'}>
        <StackItem size="fill">
          <VStack width="100%">
            {/* Never disabled for having one model: the list is whatever the backend offers for this answer. */}
            <Selector label={t('Image model')} labelTooltip={t('The AI model that makes the picture. Pick one from the list; the list changes if the picture has words on it.')} width="100%" isDisabled={disabled}
              value={chosen?.model}
              options={offered.map((m) => ({ value: m.model, label: `${m.label}${m.is_default ? ` · ${t('default')}` : ''}` }))}
              onChange={(v) => v && onChange({ ...value, model: v })}
              status={problem?.field === 'model' ? { type: 'error', message: problem.message } : undefined} statusVariant="detached" />
          </VStack>
        </StackItem>
        {/* A static item never shrinks, so the button keeps its whole label; the model name gives way instead. */}
        {narrow ? <HStack>{action}</HStack> : <StackItem>{action}</StackItem>}
      </Stack>
      {note}

      {problem?.field === 'image_text' && <Alert tone="blocked" title={problem.message} />}
      {left != null && left < 0
        ? <Alert tone="blocked" title={t('{n} characters too long for {model}', { n: -left, model: chosen?.label ?? t('this model') })}>{t(value.text ? 'Shorten the brief or the text on the image, validate it again, then generate.' : 'Shorten the brief, validate it again, then generate.')}</Alert>
        : !compact && (
          <HStack gap={4} vAlign="center" wrap="wrap" justify="end">
            {left != null && (
              <Text type="supporting" color="secondary">
                <Text type="code" color="primary">{left}</Text> {t(value.text ? 'characters left for the brief and the words' : 'characters left for the brief')}
              </Text>
            )}
          </HStack>
        )}
      {problem?.field === 'brief' && <Alert tone="blocked" title={problem.message} />}
    </VStack>
  );
}
