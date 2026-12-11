import { z } from 'zod';
import { ApiError } from './errors';
import { http, requestWithMeta } from './http';
import * as S from './schemas.gen';
import { InputKind, VALIDATION_READ_TIMEOUT_MS } from './validations';

/**
 * One-click text validation (NRC-7, Firoz's feature/NRC-7-one-click-validation,
 * not merged yet): one request checks the brief and the caption of a version
 * together. POST /validations/text-sets starts it (operation
 * create_text_validation); GET /validations/text-sets/{id} is polled until it
 * finishes (get_text_validation). Each field is an ordinary validation run, so
 * GET /validations/{id} still reads it. The image is checked separately with
 * POST /validations.
 *
 * Written by hand because the frontend also reads `image_text` fields, which the
 * contract does not list yet. Kept in step with S.TextSetRead (API main): the same
 * fields are optional here as there.
 */

/**
 * Which text of a version a field checks: the brief, the caption (`text`), or
 * the words on the image (`image_text`, a frontend proposal until Firoz's set checks it).
 */
export const TextKind = z.enum(['brief', 'text', 'image_text']);
export type TextKind = z.infer<typeof TextKind>;

const SuggestionScope = z.enum(['WHOLE_FIELD', 'FLAGGED_PART']);
const SuggestionState = z.enum(['NOT_NEEDED', 'READY', 'UNAVAILABLE']);
/**
 * Why no suggestion came. The API adds reasons (VALIDATION_COST_LIMIT and VALIDATION_DAILY_BUDGET_REACHED
 * in API #115), so one this web does not know is kept as its text instead of failing the text set.
 */
const SuggestionFailure = z.enum(['MODEL_OFF', 'INVALID_ANSWER', 'MODEL_UNAVAILABLE', 'MODEL_REJECTED', 'DEADLINE_PASSED', 'VALIDATION_COST_LIMIT', 'VALIDATION_DAILY_BUDGET_REACHED'])
  .or(z.string()) as unknown as z.ZodType<'MODEL_OFF' | 'INVALID_ANSWER' | 'MODEL_UNAVAILABLE' | 'MODEL_REJECTED' | 'DEADLINE_PASSED' | 'VALIDATION_COST_LIMIT' | 'VALIDATION_DAILY_BUDGET_REACHED'>;

const TextSuggestionItem = z.object({
  input_kind: InputKind,
  /** The full new text for that field. Never applied by itself: the user puts it in the editor, saves and validates again. */
  replacement: z.string(),
  scope: SuggestionScope,
  rule_ids: z.array(z.string()),
  rationale: z.string(),
});
export type TextSuggestionItem = z.infer<typeof TextSuggestionItem>;

const TextSuggestions = z.object({
  state: S.ExecutionState,
  result: SuggestionState.nullable(),
  failure: SuggestionFailure.nullable().optional(),
  /** Made by the stand-in model: the screen labels it. */
  is_simulated: z.boolean().optional(),
  model_id: z.string().nullable().optional(),
  prompt_version: z.string().nullable().optional(),
  items: z.array(TextSuggestionItem),
});

const TextSetFieldAccepted = z.object({
  input_kind: InputKind,
  validation_run_id: z.string(),
  state: S.ExecutionState,
});

export const TextSetAccepted = z.object({
  text_set_id: z.string(),
  state: S.ExecutionState,
  fields: z.array(TextSetFieldAccepted),
  /** Fields the version has no text for: shown as "not given", never as passed. */
  not_provided: z.array(InputKind),
});
export type TextSetAccepted = z.infer<typeof TextSetAccepted>;

export const TextSetRead = z.object({
  text_set_id: z.string(),
  creative_id: z.string(),
  creative_version: z.number().int(),
  state: S.ExecutionState,
  outcome: S.Outcome.nullable(),
  is_current: z.boolean(),
  gates: z.array(S.GateResult),
  /** One run per field, the same shape as GET /validations/{id}. */
  fields: z.array(S.ValidationRunRead.extend({ input_kind: InputKind })),
  not_provided: z.array(InputKind),
  suggestions: TextSuggestions,
  /** "Needs IRB" across the fields (API #121, NRC-67): true, false, or null when not checked yet. */
  irb_needed: z.boolean().nullable().optional(),
});
export type TextSetRead = z.infer<typeof TextSetRead>;

/** A new key per intended check; the same key when retrying the same request. */
export const newTextSetKey = (): string => `textset_${crypto.randomUUID().replace(/-/g, '')}`;

const isSafeId = (id: string): boolean => id.trim() !== '' && !id.includes('/') && !id.includes('\\') && !id.includes('..');

export const textSetsApi = {
  /** Only from the explicit "Validate version" action, for a saved version. */
  start: async (body: { creative_id: string; creative_version: number }, idempotencyKey: string): Promise<TextSetAccepted> =>
    (await requestWithMeta('POST', '/validations/text-sets', TextSetAccepted, { body, idempotencyKey })).data,

  get: async (id: string, signal?: AbortSignal): Promise<TextSetRead> => {
    if (!isSafeId(id)) throw new ApiError(404);
    const timeout = AbortSignal.timeout(VALIDATION_READ_TIMEOUT_MS);
    return http.get(`/validations/text-sets/${encodeURIComponent(id)}`, TextSetRead, {
      signal: AbortSignal.any(signal ? [signal, timeout] : [timeout]),
    });
  },
};

/**
 * The suggestions to show for one field: up to three, each a full replacement of the field with
 * its scope, WHOLE_FIELD or FLAGGED_PART (API main, Firoz 4 Dec 2026). Only a READY answer is
 * shown; NOT_NEEDED and UNAVAILABLE show nothing (the backend's rule).
 */
export function suggestionsFor(set: TextSetRead | undefined, kind: TextKind): TextSuggestionItem[] {
  if (set?.suggestions.result !== 'READY') return [];
  return set.suggestions.items.filter((i) => i.input_kind === kind).slice(0, 3);
}
