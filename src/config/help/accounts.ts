import type { Role, Term, TourStep } from './types';

/** Words on the Connected accounts page, shown behind its info icons. */
export const ACCOUNTS_TERMS = {
  socialSet: { term: 'Social set', meaning: 'A group of accounts for one brand or one region. Each set has a limit of accounts.' },
  readyToPost: { term: 'Ready to post', meaning: 'Connected, and the app sends the post to the network itself.' },
  byHand: { term: 'By hand', meaning: 'Connected, but the network has no way for the app to send the post. The post is handed to you to publish yourself, and the app never shows it as published.' },
  testOnly: { term: 'Test only', meaning: 'The network has not finished reviewing the app, so only test users can see what is posted.' },
  cantPost: { term: "Can't post", meaning: 'Access expired, publishing permission is missing, or the network is still reviewing the app. Reconnect the account to fix it.' },
  canPost: { term: 'Can post', meaning: 'The kinds of post this account takes, as read from the network when it was connected.' },
  permissions: { term: 'Permissions', meaning: 'What the person who connected the account allowed the app to do on the network.' },
} satisfies Record<string, Term>;

/** Publishers and administrators manage the accounts. */
const MANAGE: Role[] = ['publisher', 'admin'];

/** The Connected accounts page tour, in order. */
export const ACCOUNTS_TOUR: TourStep[] = [
  { target: 'connect-account', for: MANAGE, title: 'Connect an account', text: 'Add a page or profile for Marketing to post to. You sign in to the network yourself; the app never sees your password.' },
  { target: 'accounts-summary', title: 'Every account at a glance', text: 'How many accounts there are and how many can take a post now. Anything under "Can\'t post" needs a fix first.' },
  { target: 'accounts-filters', title: 'Find an account', text: 'Search a page or profile name, or choose a social set, a network or a status. Sets with no matching account are left out.' },
  { target: 'social-set', title: 'Accounts are grouped in sets', text: 'A social set is one brand or one region. The bar shows how many accounts it holds out of its limit.' },
  { target: 'account-card', title: 'One card per account', text: 'The network, the status, the kinds of post it takes, the caption limit and when its access runs out.' },
  { target: 'reconnect', for: MANAGE, optional: true, title: 'Fix an account', text: 'An account that can\'t post says why in red. Click Reconnect and sign in to the network again.' },
  { target: 'disconnect', for: MANAGE, title: 'Stop posting to an account', text: 'Disconnect removes it from its set. You confirm first, and posts already live stay live.' },
];
