import type { TourStep } from './types';

/** The studies page tour, in order (14 Dec 2026). */
export const STUDIES_TOUR: TourStep[] = [
  { target: 'study-filters', optional: true, title: 'Find a study', text: 'Search by title or narrow by recruitment status. Clear the filters to see every study again.' },
  { target: 'studies-list', title: 'Approved studies', text: 'Each row is a study and its approved facts. Posts may say only what these facts allow. Click a study to see its versions.' },
  { target: 'list-pager', optional: true, title: 'One page at a time', text: 'Move between pages here, or choose how many studies show on a page.' },
  { target: 'study-snapshots', optional: true, title: 'Versions of the facts', text: 'Every change to the facts is saved as a new version. Drafts keep the version they were made with.' },
];
