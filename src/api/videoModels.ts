import { z } from 'zod';
import { http } from './http';
import { isApiError } from './errors';
import { translate, type Vars } from '@/i18n/translate';

/** The `t` of useT(); English when none is given, so the helpers and their tests read as before. */
type Say = (text: string, vars?: Vars) => string;
const english: Say = (text, vars) => translate('en', text, vars);

/**
 * Video models the organisation may generate with (NRC-10, Firoz's API PR #108, not merged yet):
 * GET /video-models, and POST /creative-jobs with kind "video_generation".
 *
 * Written by hand from PR #108's contracts/openapi.json (VideoModel, VideoModelList) until it
 * merges and `npm run gen:api` brings them in. Prices are the provider's estimates, never the
 * billed amount. Gated by config/inDevelopment.ts (videoGeneration).
 */
const VideoDuration = z.object({
  /** Every clip length in whole seconds the model accepts, ascending. */
  allowed_seconds: z.array(z.number().int()),
  /** True: only these lengths. False: any whole second from the first to the last. */
  is_fixed_list: z.boolean(),
});

export const VideoModel = z.object({
  model: z.string(),
  is_default: z.boolean(),
  label: z.string(),
  resolution: z.string(),
  aspect_ratios: z.array(z.string()),
  /** `optional`: the clip can carry sound, as a priced switch. `none`: no switch. An unknown value reads as none. */
  audio: z.enum(['none', 'optional']).catch('none'),
  duration: VideoDuration,
  max_prompt_chars: z.number().int(),
  max_brief_chars: z.number().int(),
  /** Estimate per second of silent video, as a decimal string. */
  usd_per_second: z.string(),
  /** Estimate per second with sound; null when the model has no audio switch. */
  usd_per_second_with_audio: z.string().nullable(),
  /** Longest silent clip within the per-clip cost cap; null when none fits. */
  max_seconds_under_cap: z.number().int().nullable(),
  max_seconds_under_cap_with_audio: z.number().int().nullable(),
  price_checked_at: z.string(),
  quality: z.object({ score: z.string(), eval_set: z.string(), measured_on: z.string() }).nullable(),
});
export type VideoModel = z.infer<typeof VideoModel>;

export const VideoModelList = z.object({
  /** A clip priced above this is refused, as a decimal string. */
  max_cost_usd_per_clip: z.string(),
  items: z.array(VideoModel),
});
export type VideoModelList = z.infer<typeof VideoModelList>;

/** The shapes POST /creative-jobs takes for a video (both it and the model's list must allow one). */
export const VIDEO_SHAPES = ['9:16', '1:1', '16:9'] as const;

export const videoModelsApi = {
  list: async (signal?: AbortSignal): Promise<VideoModelList> => http.get('/video-models', VideoModelList, { signal }),
};

/** Which input a refused video request is about (422 GENERATION_REQUEST_INVALID, PR #108's check_options). */
export interface VideoRequestProblem {
  field: 'model' | 'length' | 'shape' | 'sound' | 'brief';
  message: string;
}

/** The input-level reason behind a refused video request, or null for any other error. */
export function videoRequestProblemOf(e: unknown, t: Say = english): VideoRequestProblem | null {
  if (!isApiError(e) || e.code !== 'GENERATION_REQUEST_INVALID') return null;
  const d = (e.details ?? {}) as { reason?: string; field?: string; allowed_seconds?: number[]; max_seconds?: number | null; max_brief_chars?: number };
  switch (d.reason) {
    case 'MODEL_NOT_ENABLED':
      return { field: 'model', message: t('This model is not enabled for your organisation. Choose another.') };
    case 'VIDEO_OPTION_MISSING':
      return d.field === 'aspect_ratio'
        ? { field: 'shape', message: t('Choose a shape for the video.') }
        : { field: 'length', message: t('Choose a length for the video.') };
    case 'DURATION_NOT_ALLOWED':
      return { field: 'length', message: d.allowed_seconds?.length ? t('This model does not make clips of that length (it makes {list} seconds). Choose another length.', { list: d.allowed_seconds.join(', ') }) : t('This model does not make clips of that length. Choose another length.') };
    case 'AUDIO_NOT_SUPPORTED':
      return { field: 'sound', message: t('This model cannot add sound. Turn sound off, or choose a model with sound.') };
    case 'ASPECT_RATIO_NOT_SUPPORTED':
      return { field: 'shape', message: t('This model does not offer that shape. Choose another.') };
    case 'COST_ABOVE_LIMIT':
      return { field: 'length', message: d.max_seconds ? t('This clip would cost more than the per-clip limit. Choose {n} seconds or less.', { n: d.max_seconds }) : t('This clip would cost more than the per-clip limit. Choose a shorter one.') };
    case 'BRIEF_TOO_LONG':
      return { field: 'brief', message: d.max_brief_chars ? t('The brief is too long for this model ({n} characters at most). Shorten it, validate it again, then generate.', { n: d.max_brief_chars }) : t('The brief is too long for this model. Shorten it, validate it again, then generate.') };
    default:
      return { field: 'model', message: e.message };
  }
}
