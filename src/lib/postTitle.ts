/**
 * A short name for a post, for lists that used to show its id (Prabhu, 15 Dec 2026: "e60adf22-…
 * · version 1" says nothing to a reviewer). The brief's first line when the row has it, else the
 * study's name, else the caption's first line; cut at a word near `max` characters.
 */
export interface Titled { prompt?: string | null; study_title?: string | null; caption?: string | null }

export const UNTITLED_POST = 'Untitled post';

const firstLine = (text: string | null | undefined): string =>
  (text ?? '').split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '') ?? '';

export function shorten(text: string, max = 60): string {
  const chars = [...text];
  if (chars.length <= max) return text;
  // One character more, so a word that ends right at `max` is kept whole.
  const cut = chars.slice(0, max + 1).join('');
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : chars.slice(0, max).join('')).replace(/[\s,.;:–-]+$/u, '')}…`;
}

export function postTitle(post: Titled, max = 60): string {
  const text = firstLine(post.prompt) || firstLine(post.study_title) || firstLine(post.caption);
  return text ? shorten(text, max) : UNTITLED_POST;
}

/** How much of a brief the draft lists carry (DraftSummary.prompt_preview in the API). */
const PREVIEW_CHARS = 80;

/** A brief from a draft list: whole when it fits, else ended at a whole word with "…". */
export const shortBrief = (preview: string): string => ([...preview].length < PREVIEW_CHARS ? preview : shorten(preview, PREVIEW_CHARS - 1));
