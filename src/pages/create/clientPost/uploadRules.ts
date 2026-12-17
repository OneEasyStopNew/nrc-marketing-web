import { MAX_IMAGES } from '@/api/clientCreatives';
import { plainTx, type Tx } from '../tx';

export type MediaKind = 'image' | 'video';

/**
 * How many files a post of this format holds. A feed image post holds one image or one
 * video; the backend has no carousel format yet (src/api/schemas.gen.ts PostFormat). When it
 * adds one, that format gets MAX_IMAGES and the tiles layout takes over.
 */
export function fileLimit(postFormat: string): number {
  return postFormat === 'feed_image' ? 1 : MAX_IMAGES;
}

/** What a chosen file is, from its type; null for anything that is not an image or a video. */
export function kindOf(mime: string): MediaKind | null {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  return null;
}

export interface AddPlan {
  /** Indexes of the chosen files to add, in the order chosen. */
  accepted: number[];
  /** What the new files replace: a post holds up to 10 images or one video, never both. */
  replaces: 'images' | 'video' | null;
  /** Plain sentences on what was left out and why. */
  notes: string[];
}

/**
 * Which chosen files go in, given the files already there. The backend checks the
 * same limits again; this only keeps the screen from showing a post that cannot be saved.
 */
export function planAdd(existing: readonly MediaKind[], incoming: readonly (MediaKind | null)[], max = MAX_IMAGES, t: Tx = plainTx): AddPlan {
  const notes: string[] = [];
  const skipped = incoming.filter((k) => k === null).length;
  if (skipped) notes.push(t(skipped === 1 ? '{n} file was skipped: only images and videos are accepted.' : '{n} files were skipped: only images and videos are accepted.', { n: skipped }));

  const videos = incoming.flatMap((k, i) => (k === 'video' ? [i] : []));
  const images = incoming.flatMap((k, i) => (k === 'image' ? [i] : []));
  if (!videos.length && !images.length) return { accepted: [], replaces: null, notes };

  // One-file post: the first usable file goes in and takes the place of the one already there.
  if (max === 1) {
    const usable = incoming.flatMap((k, i) => (k ? [i] : []));
    if (usable.length > 1) notes.push(t('A feed post takes one image or one video, so only the first file was used.'));
    const replaces = existing.includes('video') ? 'video' : existing.length ? 'images' : null;
    return { accepted: [usable[0]], replaces, notes };
  }

  if (videos.length) {
    if (videos.length > 1 || images.length) notes.push(t('A post takes one video or up to {max} images, so only the first video was added.', { max }));
    const replaces = existing.includes('video') ? 'video' : existing.length ? 'images' : null;
    return { accepted: [videos[0]], replaces, notes };
  }

  const hadVideo = existing.includes('video');
  const room = hadVideo ? max : max - existing.length;
  const accepted = images.slice(0, Math.max(0, room));
  const left = images.length - accepted.length;
  if (left) notes.push(t(left === 1 ? '{n} image was not added: the limit is {max} images.' : '{n} images were not added: the limit is {max} images.', { n: left, max }));
  return { accepted, replaces: hadVideo ? 'video' : null, notes };
}

/** The counter beside the label: "3 of 10 images", "1 video", or nothing. */
export function countLabel(kinds: readonly MediaKind[], max = MAX_IMAGES, t: Tx = plainTx): string {
  if (!kinds.length) return '';
  if (kinds.includes('video')) return t('1 video');
  return t('{n} of {max} images', { n: kinds.length, max });
}
