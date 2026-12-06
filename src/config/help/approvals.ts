import type { Term, TourStep } from './types';

/** Words on the approvals page, shown behind its info icons. */
export const APPROVALS_TERMS = {
  exactVersion: { term: 'Exact version', meaning: 'An approval is for one version of the post. If the draft is edited afterwards, the approval is out of date and the new version goes to review again.' },
  validation: { term: 'Validation', meaning: 'The automatic checks run on this version. Approve is only available when they passed and are up to date.' },
  openFindings: { term: 'Open findings', meaning: 'Problems the checks found on this version that are still open.' },
  approvalNotPublication: { term: 'Approval is not publication', meaning: 'Approving lets a publisher schedule this version. Nothing is posted until a publisher schedules it.' },
} satisfies Record<string, Term>;

/** The approvals page tour, in order. */
export const APPROVALS_TOUR: TourStep[] = [
  { target: 'queue-tabs', title: 'Three lists of reviews', text: 'Waiting for review is your work. Decided holds finished reviews. Out of date holds posts that changed after they were sent.' },
  { target: 'queue-search', title: 'Find a review', text: 'Type a draft number, a word from the caption or a person to narrow the list below.' },
  { target: 'queue-list', title: 'The review queue', text: 'One row per post version, with its validation result and status. Click the post to open the review.' },
  { target: 'review-summary', optional: true, title: 'What you are approving', text: 'The study, where the post goes, its validation result and open findings, who sent it and when it is due.' },
  { target: 'review-post', optional: true, title: 'The post itself', text: 'The caption and picture exactly as they would be posted. Read them before you decide.' },
  { target: 'review-checks', optional: true, title: 'The checks', text: 'Whether validation passed and how many findings are open. Click Evidence to see the full check results.' },
  { target: 'review-decision', optional: true, title: 'Record your decision', text: 'Choose Approve, Request changes or Reject. Request changes and Reject need a reason the creator can read.' },
];
