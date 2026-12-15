import { ACCOUNTS_TERMS, ACCOUNTS_TOUR } from './accounts';
import { ADS_TOUR } from './ads';
import { APPROVALS_TERMS, APPROVALS_TOUR } from './approvals';
import { CREATE_TERMS, CREATE_TOUR } from './create';
import { DASHBOARDS_TERMS, DASHBOARDS_TOUR } from './dashboards';
import { HOME_TERMS, HOME_TOUR } from './home';
import { MEDIA_TERMS, MEDIA_TOUR } from './media';
import { PLANNER_TOUR, PUBLICATIONS_TERMS, PUBLICATIONS_TOUR } from './publications';
import { RULES_TERMS, RULES_TOUR } from './rules';
import { SOCIAL_SETS_TOUR } from './socialSets';
import { STUDIES_TOUR } from './studies';
import { TEAM_TERMS, TEAM_TOUR } from './team';
import type { Role, TourStep } from './types';
import { USAGE_TERMS, USAGE_TOUR } from './usage';
import { VALIDATION_TERMS, VALIDATION_TOUR } from './validation';

export type { Role, Term, TourStep } from './types';

/**
 * Every explanation the app shows in its info icons and page tours, one file
 * per page, so wording is reviewed and changed here and not scattered over pages.
 */
export const TERMS = {
  home: HOME_TERMS,
  create: CREATE_TERMS,
  validation: VALIDATION_TERMS,
  media: MEDIA_TERMS,
  rules: RULES_TERMS,
  approvals: APPROVALS_TERMS,
  publications: PUBLICATIONS_TERMS,
  accounts: ACCOUNTS_TERMS,
  dashboards: DASHBOARDS_TERMS,
  usage: USAGE_TERMS,
  team: TEAM_TERMS,
} as const;

/** Each page's tour, by the page's address. A record's own page (an address under it) uses its list's tour. */
export const TOURS: Record<string, TourStep[]> = {
  '/marketing/create': CREATE_TOUR,
  '/marketing/validation': VALIDATION_TOUR,
  '/marketing/media': MEDIA_TOUR,
  '/marketing/rules': RULES_TOUR,
  '/marketing/approvals': APPROVALS_TOUR,
  '/marketing/publications': PUBLICATIONS_TOUR,
  '/marketing/publications/planner': PLANNER_TOUR,
  '/marketing/integrations': ACCOUNTS_TOUR,
  '/marketing/insights': DASHBOARDS_TOUR,
  '/marketing/usage': USAGE_TOUR,
  '/marketing/team': TEAM_TOUR,
  '/marketing/studies': STUDIES_TOUR,
  '/marketing/social-sets': SOCIAL_SETS_TOUR,
  '/marketing/ads': ADS_TOUR,
};

/** The last step of every tour: where to start it again. */
export const AGAIN: TourStep = { target: 'guide', title: 'Take this tour again', text: 'Click Help, then Page guide, at any time to walk through the page you are on.' };

function tourFor(pathname: string): TourStep[] {
  // Home is only its own address: every other page is under it.
  if (pathname === '/marketing' || pathname === '/marketing/') return HOME_TOUR;
  // The longest matching address wins, so a page under a list (the publishing planner) can have its own tour.
  const key = Object.keys(TOURS)
    .filter((p) => pathname === p || pathname.startsWith(p + '/'))
    .sort((a, b) => b.length - a.length)[0];
  return key ? TOURS[key] : [];
}

/** The steps for this page and the person's roles, in the page's order, ending with how to start again. */
export function tourStepsFor(pathname: string, roles: readonly Role[]): TourStep[] {
  const steps = tourFor(pathname).filter((s) => !s.for || s.for.some((r) => roles.includes(r)));
  return steps.length ? [...steps, AGAIN] : [];
}
