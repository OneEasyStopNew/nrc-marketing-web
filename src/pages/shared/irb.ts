import type * as S from '@/api/schemas.gen';

/**
 * "Needs IRB" (NRC-66), read from Firoz's API #121 (NRC-67): a notice beside a check's
 * outcome. It never changes the outcome, never blocks approval and adds no question to answer;
 * NRC's regulatory team sends the post to the IRB. A missing or null flag means the run was
 * never checked for it (not "no"), so nothing is shown.
 */

type Flag = S.IrbFlag | null | undefined;

/** Where a word came from, in a few words. */
const SOURCE_WORD: Record<S.IrbTermSource, (t: S.IrbTerm) => string> = {
  BUNDLE_RULE: (t) => (t.rule_id ? `rule ${t.rule_id}` : 'a rule'),
  STUDY_SPONSOR: () => 'study sponsor',
  STUDY_TERM: () => "study's product or lab",
};

export const needsIrb = (flag: Flag): flag is S.IrbFlag => !!flag?.needed;

/** One line per reason: the words found with where each came from, and the study setting. */
export function irbReasons(flag: S.IrbFlag): string[] {
  const lines: string[] = [];
  if (flag.reasons.includes('TERM_FOUND') && flag.terms.length > 0) {
    // The same words from the same place, found twice, are listed once.
    const seen = new Set<string>();
    const words = flag.terms
      .map((t) => `"${t.text}" (${SOURCE_WORD[t.source](t)})`)
      .filter((w) => !seen.has(w) && !!seen.add(w));
    lines.push(`Found ${words.join(', ')}.`);
  }
  if (flag.reasons.includes('STUDY_SETTING')) lines.push('This study asks for IRB review of every post.');
  return lines;
}

const KIND_LABEL: Record<string, string> = { brief: 'Brief', text: 'Caption', image: 'Image', image_text: 'Text on the image' };

/**
 * The review page's lines: one per required run that carries the flag, named by its part.
 * irb_needed true with no run listed still says it, without the words.
 */
export function reviewIrbLines(irbNeeded: boolean | null | undefined, flags: readonly S.ReviewIrbFlag[] | undefined): string[] | null {
  const flagged = (flags ?? []).filter((f) => needsIrb(f.irb_flag));
  if (flagged.length === 0) return irbNeeded ? [] : null;
  return flagged.flatMap((f) => irbReasons(f.irb_flag!).map((line) => `${KIND_LABEL[f.input_kind] ?? f.input_kind}: ${line}`));
}
