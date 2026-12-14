import type { TourStep } from './types';

/** The ads page tour, in order (14 Dec 2026). */
export const ADS_TOUR: TourStep[] = [
  { target: 'ads-run-post', optional: true, title: 'Run a post as an ad', text: 'Choose a published Facebook post and set its audience and budget. The ad starts paused, so nothing is spent until you start it.' },
  { target: 'ads-emergency-stop', optional: true, title: 'Emergency stop', text: 'Pauses every running ad at once. Use it when something is wrong and spending must stop now.' },
  { target: 'ads-account', optional: true, title: 'Meta ad account', text: 'The Meta ad account ads are paid from, and whether it can run ads now.' },
  { target: 'ads-spend', optional: true, title: 'Spend', text: 'How much the ads have spent so far.' },
  { target: 'ads-runs', optional: true, title: 'Ad runs', text: 'Each row is one ad: its post, state, budget and results. Click a row to open the ad, pause it or start it.' },
  { target: 'ads-study-settings', optional: true, title: 'Study ad settings', text: 'Per study, the ages and places an ad may reach and the most it may spend.' },
];
