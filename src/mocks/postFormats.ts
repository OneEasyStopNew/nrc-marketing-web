import type { MockPostFormat } from './types';

/**
 * The image fields of a post format as the API serves them. A Facebook text post (API #95, NRC-14)
 * has no image: has_image false and null size and type. Others default mime_type by channel.
 */
export function formatImage(f: MockPostFormat): { has_image: boolean; mime_type: string | null } {
  const hasImage = f.has_image ?? f.post_format !== 'text';
  return { has_image: hasImage, mime_type: f.mime_type !== undefined ? f.mime_type : hasImage ? (f.channel === 'instagram' ? 'image/jpeg' : 'image/png') : null };
}
