import type { Term, TourStep } from './types';

/** Words on the dashboards page, shown behind its info icons. */
export const DASHBOARDS_TERMS = {
  billed: { term: 'Billed', meaning: 'What the provider confirmed. Estimates for attempts not billed yet are shown apart and never added in.' },
  usableOutput: { term: 'Usable output', meaning: 'An image or video used in the post. Rejected, replaced and discarded attempts still cost money but are not counted here.' },
  costPerPublished: { term: 'Cost per published post', meaning: 'Each post counts once, however many accounts it went to, so reused images do not raise the cost.' },
  needsReview: { term: 'Needs review', meaning: 'A person must decide, including when a required check could not be assessed.' },
  notConfirmed: { term: 'Not confirmed', meaning: 'The network did not confirm the post. Check before trying again.' },
} satisfies Record<string, Term>;

/** The dashboards page tour, in order. */
export const DASHBOARDS_TOUR: TourStep[] = [
  { target: 'download-csv', optional: true, title: 'Download the figures', text: 'Save the figures on the tab you are viewing, for the dates and study you chose, as a CSV file.' },
  { target: 'dashboard-filters', title: 'Choose what to look at', text: 'Set the dates and a study. Days are in your own time zone. Every tab below follows these filters.' },
  { target: 'dashboard-tabs', title: 'Three views', text: 'Switch between image generation, validation and social posts.' },
  { target: 'dashboard-figures', optional: true, title: 'The main figures', text: 'One tile for each key number. A figure the system does not have says why it is not available and is never shown as 0.' },
  { target: 'dashboard-chart', optional: true, title: 'A chart you can read two ways', text: 'Bars show the size at a glance. Switch to Table to read exact values and notes.' },
  { target: 'dashboard-meanings', optional: true, title: 'What the words mean', text: 'Short definitions of the terms used on this tab. Read them before comparing numbers.' },
];
