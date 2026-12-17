import { truncateWords } from '@/lib/utils';

// Long enough to say what the picture shows, short enough for a screen reader to read in one go.
const ALT_BRIEF_WORDS = 25;

/**
 * Alt text for a generated image: what it shows, taken from the brief it was made from.
 * AssetRead has no alt_text yet (NRC-18 follow-up); once it does, prefer that.
 */
export function imageAltForBrief(brief: string | null | undefined): string {
  const words = truncateWords(brief ?? '', ALT_BRIEF_WORDS);
  return words ? `Generated image for the brief: ${words}` : 'Generated image (no brief recorded)';
}

/** An alt text from `imageAltForBrief`, or any other plain one, in the chosen language. The brief's own words stay as written. */
export function translateImageAlt(t: (text: string, vars?: Record<string, string | number>) => string, alt: string): string {
  const lead = 'Generated image for the brief: ';
  return alt.startsWith(lead) ? t('Generated image for the brief: {brief}', { brief: alt.slice(lead.length) }) : t(alt);
}
