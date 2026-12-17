import { http } from './http';
import { isApiError } from './errors';
import * as S from './schemas.gen';
import { translate, type Vars } from '@/i18n/translate';

/** The `t` of useT(); English when none is given, so the helpers and their tests read as before. */
type Say = (text: string, vars?: Vars) => string;
const english: Say = (text, vars) => translate('en', text, vars);

/**
 * Image models the organisation may generate with (NRC-21, API main: GET /generation-models;
 * POST /creative-jobs takes `model` only, the words on the image are saved with the version).
 *
 * `estimated_usd_per_image` is shown in the Image model list as the cost of one image (15 Dec 2026;
 * it was on hold since Firoz, 4 Dec 2026). Gated by config/inDevelopment.ts (modelChoice).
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
export function requestProblemOf(e: unknown, t: Say = english): RequestProblem | null {
  if (!isApiError(e) || e.code !== 'GENERATION_REQUEST_INVALID') return null;
  const d = (e.details ?? {}) as { reason?: string; max_brief_chars?: number };
  switch (d.reason) {
    case 'MODEL_NOT_ENABLED':
      return { field: 'model', message: t('This model is not enabled for your organisation. Choose another.') };
    case 'IMAGE_TEXT_REQUIRED':
      return { field: 'image_text', message: t('Write the text the image should show.') };
    case 'BRIEF_TOO_LONG':
      return { field: 'brief', message: d.max_brief_chars ? t('The brief is too long for this model ({n} characters at most). Shorten it, validate it again, then generate.', { n: d.max_brief_chars }) : t('The brief is too long for this model. Shorten it, validate it again, then generate.') };
    default:
      return { field: 'model', message: e.message };
  }
}
