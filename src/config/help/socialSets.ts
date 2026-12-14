import type { TourStep } from './types';

/** The social sets page tour, in order (14 Dec 2026). */
export const SOCIAL_SETS_TOUR: TourStep[] = [
  { target: 'social-sets-tabs', title: 'Sets, groups and history', text: 'Social sets group connected accounts by brand or region. Access groups say who may view or publish on which sets. History lists every change.' },
  { target: 'new-social-set', optional: true, title: 'New social set', text: 'Make a set, then add the connected accounts that belong to it.' },
  { target: 'new-access-group', optional: true, title: 'New access group', text: 'Make a group of people, then give it view or publish on one or more sets.' },
  { target: 'social-sets-list', optional: true, title: 'Your social sets', text: 'Each row is a set and its accounts. Click a set to change its name or accounts.' },
  { target: 'access-groups-list', optional: true, title: 'Your access groups', text: 'Each row is a group, its people and the sets it can use. Click a group to change it.' },
  { target: 'social-history-list', optional: true, title: 'What changed', text: 'Who changed a set or group, what they changed and when.' },
  { target: 'list-pager', optional: true, title: 'One page at a time', text: 'Move between pages here, or choose how many rows show on a page.' },
];
