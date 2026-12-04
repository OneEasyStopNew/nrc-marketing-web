import type { Term, TourStep } from './types';

/** Words on the team page, shown behind its info icons. */
export const TEAM_TERMS = {
  roles: { term: 'Roles', meaning: 'What a person may do in Marketing. Creators write posts, reviewers approve them, policy administrators manage rules, publishers manage accounts and scheduling, and administrators manage this team.' },
  twoStep: { term: 'Two-step sign-in', meaning: 'An extra check at sign-in, besides the password. On means the person has set it up; Off means they sign in with the password alone.' },
} satisfies Record<string, Term>;

/** The team page tour, in order. */
export const TEAM_TOUR: TourStep[] = [
  { target: 'invite-person', title: 'Invite someone', text: 'Add a person by name and work email and choose their roles. They get an email with a sign-in link.' },
  { target: 'team-tabs', title: 'Active, invited, suspended', text: 'Switch between people who work here now, people who were invited and people who are suspended. The number shows how many are in each.' },
  { target: 'team-search', title: 'Search and filter people', text: 'Type a name or an email address, or choose a role, to narrow the list. The tab numbers follow.' },
  { target: 'team-list', title: 'Who can do what', text: 'Each row shows a person, their roles, whether two-step sign-in is on and when they were last active.' },
  { target: 'list-pager', optional: true, title: 'One page at a time', text: 'The list shows 20 people a page. Move between pages here, or show 10, 30 or 50 a page. Click Person or Last active to sort.' },
  { target: 'change-roles', optional: true, title: 'Change roles', text: 'Click Roles to choose what this person may do. The change applies the next time they load a page.' },
];
