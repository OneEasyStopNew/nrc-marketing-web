import type { Role, Term, TourStep } from './types';

/** Words on the rules page, shown behind its info icons. */
export const RULES_TERMS = {
  activePolicy: { term: 'Active policy', meaning: 'The approved rulebook version now in use. New validation runs check against it.' },
  synthetic: { term: 'Synthetic', meaning: 'Placeholder rules for testing, not the approved policy. Do not rely on them for real content.' },
  severity: { term: 'Severity', meaning: 'How serious it is when a rule fails: Critical, Major or Minor.' },
  mandatory: { term: 'Mandatory', meaning: 'A failed mandatory rule fails validation. A failed optional rule needs a person to decide.' },
  rulebook: { term: 'Rulebook', meaning: 'One version of the policy, with its rules, checks and history. Only one is active at a time; every brief, caption and image is checked against it.' },
  status: { term: 'Rulebook status', meaning: 'Where a version is: draft, in review, approved, building, ready to activate, active, rejected or retired. Only an active version is in use.' },
  checks: { term: 'Checks', meaning: 'Blocking problems found in this rulebook, and how many mandatory rules are reviewed and linked to a source. Fix problems before approval or activation.' },
  linkedItems: { term: 'Linked items', meaning: 'What a rule depends on: the clause it comes from, a disclosure it needs, an exception to it, or a rule it replaces.' },
} satisfies Record<string, Term>;

/** Policy administrators, policy owners and administrators open the rulebooks. */
const POLICY: Role[] = ['policy_admin', 'policy_approver', 'admin'];

/** The rules page tour, in order. */
export const RULES_TOUR: TourStep[] = [
  { target: 'rules-intro', title: 'The rules page', text: 'The policy every brief, caption and image is checked against. This page only reads it; nothing here changes the policy.' },
  { target: 'rulebooks-link', for: POLICY, title: 'Open the rulebooks', text: 'See every version of the policy, with its drafts, review and history. Policy changes are made there.' },
  { target: 'active-policy', optional: true, title: 'The policy in use', text: 'Its name, version, who approved it and how many rules it has. New validation runs use this version.' },
  { target: 'rule-filters', optional: true, title: 'Find a rule', text: 'Search by ID, wording or clause, or narrow the list by severity and by mandatory or optional.' },
  { target: 'rule-card', optional: true, title: 'One card per rule', text: 'The requirement, how serious it is, whether it is mandatory and the clause it comes from.' },

  { target: 'policy-files-link', for: POLICY, optional: true, title: 'Policy files', text: 'The policy documents that rulebooks are written from. Open it to see or upload them.' },
  { target: 'active-rulebook', for: POLICY, optional: true, title: 'The rulebook in use', text: 'The one active version. Open its rules to read them.' },
  { target: 'other-versions', for: POLICY, optional: true, title: 'Every other version', text: 'Drafts, versions in review and old ones. Filter by status, then click a version to open it.' },

  { target: 'status-actions', for: POLICY, optional: true, title: 'Move it forward', text: 'The buttons you can use for this version in its current status. Each one asks you to confirm first.' },
  { target: 'journey', for: POLICY, optional: true, title: 'Journey to active', text: 'The steps from created to active, with who did each one and when, and what the current status means.' },
  { target: 'rulebook-rules', for: POLICY, optional: true, title: 'The rules', text: 'Each rule is a row. Open it to read the wording and what it is linked to.' },
  { target: 'rulebook-checks', for: POLICY, optional: true, title: 'Checks', text: 'Problems that block approval or activation, and how many mandatory rules are covered.' },
  { target: 'rulebook-history', for: POLICY, optional: true, title: 'History', text: 'Every change to this version, with who made it, when and why.' },
];
