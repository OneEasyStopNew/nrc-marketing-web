import type { PostMedia } from '@/pages/create/MediaQuestion';

/**
 * The Image or Video choice of each draft, kept on this device (Praneeth, 15 Dec 2026: a draft set
 * to Video went back to Image after Create draft, and again after Validate and coming back). The
 * API does not store the choice until a video is generated, so the page remembers it here. Only
 * the draft's id and the word "image" or "video" are kept: nothing about the post or a person.
 */
const KEY = 'nrc.draftMedia.v1';
/** The newest choices only, so the list never grows without end. */
const KEEP = 200;

function read(store: Storage | null): Record<string, PostMedia> {
  try {
    const raw = store?.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, PostMedia>) : {};
  } catch {
    return {};
  }
}

const storage = (): Storage | null => {
  try { return window.localStorage; } catch { return null; }
};

/** The choice made for this draft, if one was made on this device. */
export function rememberedMedia(draftId: string, store: Storage | null = storage()): PostMedia | undefined {
  const m = read(store)[draftId];
  return m === 'video' || m === 'image' ? m : undefined;
}

/** Keep the choice for this draft. */
export function rememberMedia(draftId: string, media: PostMedia, store: Storage | null = storage()): void {
  if (!store) return;
  const all = read(store);
  if (all[draftId] === media) return;
  delete all[draftId];
  all[draftId] = media;
  const ids = Object.keys(all);
  for (const id of ids.slice(0, Math.max(0, ids.length - KEEP))) delete all[id];
  try { store.setItem(KEY, JSON.stringify(all)); } catch { /* storage full or blocked: the choice is only for this visit */ }
}
