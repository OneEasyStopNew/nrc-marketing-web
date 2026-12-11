import { z } from 'zod';
import { http } from './http';
import * as S from './schemas.gen';
import { CAPTION_MAX, IMAGE_TEXT_MAX, PROMPT_MAX } from './creatives';

/**
 * has_image comes with API #95 (NRC-14 text posts). An API before it does not send it: read it from
 * the post format, as /context does, so the answer never fails on it.
 */
const FormatOption = S.PostFormatOption.extend({ has_image: z.boolean().optional() })
  .transform((f) => ({ ...f, has_image: f.has_image ?? f.post_format !== 'text' }));
const CapabilitiesSchema = S.PlatformCapabilities.extend({ post_formats: z.array(FormatOption) });

/** Languages, post formats and text limits for drafts (GET /capabilities). */
export const capabilitiesApi = {
  get: async (signal?: AbortSignal): Promise<S.PlatformCapabilities> => http.get('/capabilities', CapabilitiesSchema, { signal }),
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
