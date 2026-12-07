import { http } from './http';
import { isApiError } from './errors';
import * as S from './schemas.gen';

/**
 * Image models the organisation may generate with (NRC-21, API main: GET /generation-models;
 * POST /creative-jobs takes `model` only, the words on the image are saved with the version).
 *
 * `estimated_usd_per_image` is read but never shown: how cost is shown to NRC is on hold until
 * the team decides (Firoz, 4 Dec 2026). Gated by config/inDevelopment.ts (modelChoice).
 */
export type GenerationModel = S.GenerationModel;

/** Hard cap on the text written in the image, in characters (proposed to Dinesh). */
export const IMAGE_TEXT_MAX = 300;

export const generationModelsApi = {
  list: async (signal?: AbortSignal): Promise<GenerationModel[]> =>
    (await http.get('/generation-models', S.GenerationModelList, { signal })).items,
};

/** Which field a refused generation request is about (422 GENERATION_REQUEST_INVALID). */
export interface RequestProblem {
  field: 'model' | 'image_text' | 'brief';
  message: string;
}

/** The field-level reason behind a 422 GENERATION_REQUEST_INVALID, or null for any other error. */
export function requestProblemOf(e: unknown): RequestProblem | null {
  if (!isApiError(e) || e.code !== 'GENERATION_REQUEST_INVALID') return null;
  const d = (e.details ?? {}) as { reason?: string; max_brief_chars?: number };
  switch (d.reason) {
    case 'MODEL_NOT_ENABLED':
      return { field: 'model', message: 'This model is not enabled for your organisation. Choose another.' };
    case 'IMAGE_TEXT_REQUIRED':
      return { field: 'image_text', message: 'Write the text the image should show.' };
    // API #59: the chosen model, or the style template switch, cannot render the draft's words.
    case 'IMAGE_TEXT_NOT_SUPPORTED':
      return { field: 'image_text', message: 'This model cannot put this text in the image. Choose a model for images with text, or remove the text.' };
    // API #59: a line the model cannot show as typed (such as one with a quote mark), or words that no longer fit next to the brief.
    case 'IMAGE_TEXT_INVALID':
      return { field: 'image_text', message: 'This text cannot be shown exactly as written. Remove quote marks or shorten it, validate it again, then generate.' };
    case 'BRIEF_TOO_LONG':
      return { field: 'brief', message: `The brief is too long for this model${d.max_brief_chars ? ` (${d.max_brief_chars} characters at most)` : ''}. Shorten it, validate it again, then generate.` };
    default:
      return { field: 'model', message: e.message };
  }
}
