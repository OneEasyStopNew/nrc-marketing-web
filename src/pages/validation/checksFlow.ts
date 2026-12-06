import type { BriefText } from '@/api/creatives';
import type { TextKind } from '@/api/textSets';
import type { ValidationInputKind } from '@/api/validations';

/**
 * The step-by-step fixing on the validation results page (3 Dec 2026): the tabs in the order a
 * post is written, a suggestion picked per text part and validated from the page, and the way
 * back to generate the image once the text has passed.
 */

const ORDER: readonly ValidationInputKind[] = ['brief', 'text', 'image_text', 'image'];

/** Brief, Caption, Text on the image, Image; a part the version does not have moves to the end. */
export function tabOrder(notGiven: Record<ValidationInputKind, boolean>): ValidationInputKind[] {
  return [...ORDER.filter((k) => !notGiven[k]), ...ORDER.filter((k) => notGiven[k])];
}

export interface TextResult { outcome: 'PASS' | 'FAIL' | 'NEEDS_REVIEW' | null; current: boolean }

/** Every text part this version has passed, for the version on the draft, and there is no image yet. */
export function readyForImage(given: Partial<Record<TextKind, TextResult>>, hasImage: boolean): boolean {
  if (hasImage || !given.brief) return false;
  return Object.values(given).every((r) => r.current && r.outcome === 'PASS');
}

/** The draft's text with each chosen suggestion in its field. */
export function withChosen(base: BriefText, chosen: Partial<Record<TextKind, string>>): BriefText {
  return {
    prompt: chosen.brief ?? base.prompt,
    caption: chosen.text ?? base.caption,
    imageText: chosen.image_text ?? base.imageText,
  };
}
