import type { MediaItem } from '@/api/assets';
import { isApiError } from '@/api/errors';
import type { ImageAdjustment } from '@/api/schemas.gen';
import { plainTx, type Tx } from './tx';

/** The API attaches an uploaded image to Instagram feed drafts only (MEDIA_ATTACH_NOT_SUPPORTED otherwise). */
export const canUseUpload = (c: { channel: string; post_format: string }): boolean => c.channel === 'instagram' && c.post_format === 'feed_image';

/** The files on a page of GET /media that can become this draft's image: uploaded images of its study, still in the library. */
export const attachableUploads = (items: MediaItem[], studyId: string): MediaItem[] =>
  items.filter((m) => m.origin === 'uploaded' && m.study_id === studyId && m.mime_type.startsWith('image/') && !m.archived);

const NOT_CONVERTIBLE: Record<string, string> = {
  MEDIA_TOO_SMALL: 'This image is too small for Instagram. Choose one at least 80 px wide.',
  MEDIA_TOO_LARGE: 'This image is too large to prepare for Instagram. Choose a smaller one.',
  MEDIA_CORRUPT: 'This image cannot be read. Upload it again, or choose another.',
  MEDIA_UNSUPPORTED_TYPE: 'This file type cannot be prepared for Instagram. Choose a PNG or JPEG image.',
  MEDIA_CHANGED: 'The stored file no longer matches what was checked. Upload it again.',
};

/** A refused attach in plain words: what happened and what to do. */
export function attachProblem(e: unknown, t: Tx = plainTx): string {
  if (!isApiError(e)) return t('The image could not be used. Try again.');
  switch (e.code) {
    case 'VERSION_CONFLICT': return t('This draft changed since you opened it. Reload the page, then choose the image again.');
    case 'ASSET_ARCHIVED': return t('This file was removed from the library. Restore it on the Media page to use it.');
    case 'MEDIA_ATTACH_NOT_SUPPORTED': return t('Uploaded images can be used on Instagram feed posts only.');
    case 'NOT_FOUND': return t('This image is not an upload of this study, or it is no longer available. Choose another.');
    case 'MEDIA_NOT_CONVERTIBLE': {
      const reason = (e.details as { reason?: string } | undefined)?.reason;
      return (reason && NOT_CONVERTIBLE[reason] && t(NOT_CONVERTIBLE[reason])) ?? e.message;
    }
    default: return e.message;
  }
}

const ADJUSTMENT_WORD: Record<ImageAdjustment, string> = {
  padded: 'white bars added so nothing is cropped',
  downscaled: 'made smaller',
  upscaled: 'made larger',
  converted_to_srgb: 'colours converted to sRGB',
  converted_to_rgb: 'colours converted to RGB',
  alpha_flattened: 'transparent parts filled white',
  rotated_upright: 'turned upright',
  first_frame_only: 'first frame only',
  quality_reduced: 'compressed more to fit 8 MB',
};

/** What making the Instagram copy changed, besides the file type (the reviewer approves that copy). */
export function adjustmentsText(adjustments: ImageAdjustment[], t: Tx = plainTx): string {
  if (!adjustments.length) return t('Instagram takes it as it is; only the file type changed.');
  return t('Changed for Instagram: {list}.', { list: adjustments.map((a) => t(ADJUSTMENT_WORD[a])).join(', ') });
}
