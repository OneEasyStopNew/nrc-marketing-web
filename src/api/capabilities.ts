import { http } from './http';
import * as S from './schemas.gen';
import { CAPTION_MAX, IMAGE_TEXT_MAX, PROMPT_MAX } from './creatives';

/** Languages, post formats and text limits for drafts (GET /capabilities). */
export const capabilitiesApi = {
  get: async (signal?: AbortSignal): Promise<S.PlatformCapabilities> => http.get('/capabilities', S.PlatformCapabilities, { signal }),
};

/** The limits the Create post fields count against, in characters (Unicode code points). */
export interface DraftTextLimits {
  prompt: number;
  caption: number;
  imageText: number;
}

/**
 * The backend's limits once it has answered, the built-in ones until then. The words on the image
 * stay one short line (the Create post design), so the backend's larger limit only ever lowers it.
 */
export function textLimitsOf(limits: S.TextLimits | undefined): DraftTextLimits {
  if (!limits) return { prompt: PROMPT_MAX, caption: CAPTION_MAX, imageText: IMAGE_TEXT_MAX };
  return {
    prompt: limits.prompt_max_chars,
    caption: limits.caption_max_chars,
    imageText: Math.min(IMAGE_TEXT_MAX, limits.image_text_max_chars),
  };
}
