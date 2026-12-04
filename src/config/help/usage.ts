import type { Term, TourStep } from './types';

/** Words on the usage page, shown behind its info icons. */
export const USAGE_TERMS = {
  reserved: { term: 'Reserved', meaning: 'Money held for generations that are still running. It is not billed yet.' },
  allocation: { term: 'Allocation', meaning: 'The amount set aside for this organisation. New generations are refused when none is left, until an administrator raises it.' },
  spendable: { term: 'Can be spent now', meaning: 'The balance less what is reserved, kept within the allocation. It needs a current balance from the provider.' },
} satisfies Record<string, Term>;

/** The usage page tour, in order. */
export const USAGE_TOUR: TourStep[] = [
  { target: 'usage-balance', optional: true, title: 'Your balance', text: 'The money in the provider account, what is held for running generations and what can be spent now.' },
  { target: 'usage-forecast', title: 'What the balance can make', text: 'Choose what each post has and the models. It shows the cost of one post and about how many the balance covers.' },
  { target: 'usage-attempts', title: 'Every paid attempt', text: 'Each paid generation is listed with its estimate, bill and refund kept apart. Checking posts never costs anything.' },
  { target: 'usage-download', title: 'Download a statement', text: 'Save every attempt that matches your filters as a CSV file, not only the rows on screen.' },
  { target: 'usage-filters', title: 'Narrow the list', text: 'Pick dates, a model or a post ID. The totals and the table follow these filters.' },
  { target: 'usage-table', optional: true, title: 'One row per attempt', text: 'See the post, the model and settings, and whether the attempt is billed, refunded or still reserved.' },
];
