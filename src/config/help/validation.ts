import type { Role, Term, TourStep } from './types';

/** Words on the validation page, shown behind its info icons. */
export const VALIDATION_TERMS = {
  summary: { term: 'Summary', meaning: 'Which version was checked, the study facts and policy rules it was checked against, and the result for each area. A pass is not an approval; a reviewer approves separately.' },
  areas: { term: 'Checks by area', meaning: 'The check is split into areas: completeness, study facts, policy rules, and image and media. Each shows its own result. An area the run did not report shows "Not assessed", never a pass.' },
  findings: { term: 'Findings', meaning: 'Each finding is one problem a rule found. Critical and major findings block; minor ones are a lower concern. "Needs a decision" means a person has to decide it.' },
  notAssessed: { term: 'Not assessed', meaning: 'Checks that could not be done on this run, with the reason. A check that was not assessed is never counted as passed.' },
  policyEvidence: { term: 'Policy evidence', meaning: 'The rules this run was checked against and the source text behind each one. It is evidence, not a result.' },
} satisfies Record<string, Term>;

/** Only people who may start a check see the button to check again. */
const CHECKERS: Role[] = ['creator', 'reviewer', 'admin'];

/** The validation page tour, in order. The list steps show on the list, the rest on one result. */
export const VALIDATION_TOUR: TourStep[] = [
  { target: 'validation-header', title: 'Checks on your drafts', text: 'Each draft is checked against the approved study facts and the policy rules. Click a draft in the list to read its latest check.' },
  { target: 'validation-summary', title: 'Results at a glance', text: 'How many drafts passed, failed, need a person or have not been checked yet.' },
  { target: 'validation-tabs', title: 'Pick which drafts to see', text: 'Needs attention is the default. Switch to Passed or All drafts to see the rest.' },
  { target: 'validation-filters', title: 'Find and filter drafts', text: 'Search a brief, a study or a person, or filter by check result, review, study and dates. The tab numbers follow the filters.' },
  { target: 'list-pager', optional: true, title: 'One page at a time', text: 'The list shows 20 drafts a page. Move between pages here, or show 10, 30 or 50 a page.' },
  { target: 'validation-table', optional: true, title: 'One row per draft', text: 'The validation result, the review status and when it changed. Click a row to open its check in a side panel.' },
  { target: 'check-cards', optional: true, title: 'One card per check', text: 'Each part sent for validation has a card: the brief, the caption, and the text on the image and the image when the post has them. Click a card to read that check.' },
  { target: 'result-summary', optional: true, title: 'What was checked', text: 'The version checked, the rules used and the result for each area. A pass here is not an approval.' },
  { target: 'checked-item', optional: true, title: 'The checked text or image', text: 'The exact text or picture that was checked. Marked words belong to a finding.' },
  { target: 'findings', optional: true, title: 'Problems that were found', text: 'Each finding names the rule, says why and often suggests a fix. Use Show in text to jump to the words.' },
  { target: 'policy-evidence', optional: true, title: 'The rules behind the result', text: 'The rules this check used and their source text, so you can see why a finding was raised.' },
  { target: 'revalidate', for: CHECKERS, optional: true, title: 'Check again', text: 'Shown when the draft changed or a check could not finish. It checks the current version again.' },
];
