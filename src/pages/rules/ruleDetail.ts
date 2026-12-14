import type * as S from '@/api/schemas.gen';

/** What makes a rule's final decision (CheckType), in plain words. */
export const CHECK_TYPE_WORD: Record<S.CheckType, string> = {
  deterministic: 'A fixed check decides (exact words, numbers or fields).',
  semantic: 'The model decides, after a check for listed phrases.',
  manual_attestation: 'A person confirms it; the app records who and when.',
  irb_flag: 'A check for listed phrases raises the "Needs IRB" notice. It never passes, fails or blocks a post.',
};

const LIST_LIMITS: [keyof S.RuleApplicabilityRead, string][] = [
  ['input_kinds', 'Checks'], ['channels', 'Networks'], ['post_formats', 'Post formats'],
  ['languages', 'Languages'], ['audiences', 'Audiences'], ['jurisdictions', 'Regions'],
];

/**
 * When a rule or exception applies. An empty list means no limit on that part; the values are
 * the policy's own tags and are shown as they are.
 */
export function applicabilityLines(a: S.RuleApplicabilityRead, day: (iso: string) => string): string[] {
  const lines = LIST_LIMITS.flatMap(([key, label]) => {
    const values = a[key] as string[];
    return values.length ? [`${label}: ${values.join(', ')}`] : [];
  });
  if (a.study_specific) lines.push('Named studies only');
  if (a.effective_from && a.effective_to) lines.push(`From ${day(a.effective_from)} to ${day(a.effective_to)}`);
  else if (a.effective_from) lines.push(`From ${day(a.effective_from)}`);
  else if (a.effective_to) lines.push(`Until ${day(a.effective_to)}`);
  return lines.length ? lines : ['Every post: no limits on where or when it applies.'];
}

const LANGUAGE_WORD: Record<S.PolicyLanguage, string | null> = { en: null, es: 'Spanish' };

/** Where a rule comes from: document, clause, and the section, page and language when given. */
export function sourceLine(s: S.RuleSourceRead): string {
  return [s.source_title, `clause ${s.clause_ref}`, s.section, s.page != null ? `page ${s.page}` : null, LANGUAGE_WORD[s.language]]
    .filter(Boolean).join(' · ');
}
