import type * as S from '@/api/schemas.gen';
import { translate, type Vars } from '@/i18n/translate';

/**
 * "Needs IRB" (NRC-66), read from Firoz's API #121 (NRC-67): a notice beside a check's
 * outcome. It never changes the outcome, never blocks approval and adds no question to answer;
 * NRC's regulatory team sends the post to the IRB. A missing or null flag means the run was
 * never checked for it (not "no"), so nothing is shown.
 */

type Flag = S.IrbFlag | null | undefined;
/** The screen's translate function (useT); English when none is given. */
type T = (text: string, vars?: Vars) => string;
const english: T = (text, vars) => translate('en', text, vars);

/** Where a word came from, in a few words. */
const SOURCE_WORD: Record<S.IrbTermSource, (term: S.IrbTerm, t: T) => string> = {
  BUNDLE_RULE: (term, t) => (term.rule_id ? t('rule {id}', { id: term.rule_id }) : t('a rule')),
  STUDY_SPONSOR: (_term, t) => t('study sponsor'),
  STUDY_TERM: (_term, t) => t("study's product or lab"),
};

export const needsIrb = (flag: Flag): flag is S.IrbFlag => !!flag?.needed;

/** One line per reason: the words found with where each came from, and the study setting. */
export function irbReasons(flag: S.IrbFlag, t: T = english): string[] {
  const lines: string[] = [];
  if (flag.reasons.includes('TERM_FOUND') && flag.terms.length > 0) {
    // The same words from the same place, found twice, are listed once.
    const seen = new Set<string>();
    const words = flag.terms
      .map((term) => `"${term.text}" (${SOURCE_WORD[term.source](term, t)})`)
      .filter((w) => !seen.has(w) && !!seen.add(w));
    lines.push(t('Found {words}.', { words: words.join(', ') }));
  }
  if (flag.reasons.includes('STUDY_SETTING')) lines.push(t('This study asks for IRB review of every post.'));
  return lines;
}

const KIND_LABEL: Record<string, string> = { brief: 'Brief', text: 'Caption', image: 'Image', image_text: 'Text on the image' };

/**
 * The review page's lines: one per required run that carries the flag, named by its part.
 * irb_needed true with no run listed still says it, without the words.
 */
export function reviewIrbLines(irbNeeded: boolean | null | undefined, flags: readonly S.ReviewIrbFlag[] | undefined, t: T = english): string[] | null {
  const flagged = (flags ?? []).filter((f) => needsIrb(f.irb_flag));
  if (flagged.length === 0) return irbNeeded ? [] : null;
  return flagged.flatMap((f) => irbReasons(f.irb_flag!, t).map((line) => `${t(KIND_LABEL[f.input_kind] ?? f.input_kind)}: ${line}`));
}
