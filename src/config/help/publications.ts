import type { Role, Term, TourStep } from './types';

/** Words on the publications page, shown behind its info icons. */
export const PUBLICATIONS_TERMS = {
  scheduledVsPublished: { term: 'Scheduled and published', meaning: 'Scheduled means the post is set to go out at its time. Published means the network confirmed it. A post by hand is never shown as published.' },
  socialSet: { term: 'Social set', meaning: 'A group of accounts for one brand or one region.' },
  resultPerAccount: { term: 'Result per account', meaning: 'Each account has its own result. If one account fails, only that account is retried; accounts that posted are never posted to again.' },
} satisfies Record<string, Term>;

/** Publishers and administrators schedule posts. */
const MANAGE: Role[] = ['publisher', 'admin'];

/** The publications page tour, in order. */
export const PUBLICATIONS_TOUR: TourStep[] = [
  { target: 'schedule-post', for: MANAGE, title: 'Schedule a post', text: 'Pick an approved version, choose the accounts and set a time, or send it as soon as possible.' },
  { target: 'publication-tabs', title: 'Four views', text: 'Upcoming, a Calendar, Needs attention for results that failed or are not confirmed, and History for what was sent or cancelled.' },
  { target: 'publication-list', title: 'Your posts', text: 'Click a post to see each account\'s result and its caption. Scheduled posts can be moved or cancelled there.' },
];
