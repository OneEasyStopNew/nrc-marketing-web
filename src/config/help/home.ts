import type { Role, Term, TourStep } from './types';

/** Words on the home page, shown behind its info icons. */
export const HOME_TERMS = {
  notValidated: { term: 'Not validated or out of date', meaning: 'Validation checks a post against the rulebook. A post needs a new check when it was never checked or changed after its last check.' },
  outOfDate: { term: 'Out of date', meaning: 'The draft was changed after it was submitted, so the request no longer matches the current version.' },
  activeRulebook: { term: 'Active rulebook', meaning: 'The version of the rulebook that every brief, caption and image is checked against right now.' },
  accountsToFix: { term: 'Accounts to fix', meaning: 'Accounts with expired access or a missing permission. They cannot publish until you reconnect them.' },
} satisfies Record<string, Term>;

const CREATOR: Role[] = ['creator', 'admin'];
const REVIEWER: Role[] = ['reviewer', 'admin'];
const POLICY: Role[] = ['policy_admin', 'policy_approver', 'admin'];
const PUBLISHER: Role[] = ['publisher', 'admin'];

/** The home page tour, in order. */
export const HOME_TOUR: TourStep[] = [
  { target: 'welcome', title: 'Your role here', text: 'Your name, the roles you hold and the organisation you are working in. Your roles decide which sections you see below.' },
  { target: 'start-here', optional: true, title: 'Start here', text: 'The sections your role may open, with what each one is for. The menu on the left has the same list.' },
  { target: 'org-overview', for: ['admin'], optional: true, title: 'Organisation overview', text: 'Counts of members, drafts, reviews and scheduled posts. Manage team opens the people in this organisation.' },
  { target: 'your-drafts', for: CREATOR, optional: true, title: 'Your drafts', text: 'Where your briefs stand: fixes needed, checks to run and reviews pending. Create post starts a new brief.' },
  { target: 'review-queue', for: REVIEWER, optional: true, title: 'Review queue', text: 'Posts waiting for your decision. Open the queue to approve a post or ask for changes.' },
  { target: 'policy-rulebooks', for: POLICY, optional: true, title: 'Policy rulebooks', text: 'The rulebook in use and the versions waiting for review or activation. Rulebooks opens the full list.' },
  { target: 'publishing', for: PUBLISHER, optional: true, title: 'Publishing', text: 'Scheduled posts, results that need attention and accounts that cannot post. Open publications to see them all.' },
  { target: 'recent-activity', optional: true, title: 'Recent activity', text: 'The latest changes in this organisation. Click a name in the list to open that item.' },
];
