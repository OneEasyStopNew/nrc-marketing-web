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

/** Administrators who manage members connect and fix the accounts (the API asks for membership:manage). */
const MANAGE: Role[] = ['admin'];

/** The Connected accounts page tour, in order. */
export const ACCOUNTS_TOUR: TourStep[] = [
  { target: 'connect-account', for: MANAGE, title: 'Connect an account', text: 'Pick the network, log in to it, then choose which accounts to connect. Nothing is connected until you choose, and the app never sees your password.' },
  { target: 'account-card', title: 'One card per account', text: 'The status as a word, whether it can publish now, and why not when it cannot. Disconnected accounts stay listed so history stays readable.' },
  { target: 'account-capabilities', title: 'What it can publish', text: 'The kinds of post, the limits and the permissions this account has now, as the network states them. Values the network does not state are shown as such.' },
  { target: 'account-check', for: MANAGE, title: 'Check with the network', text: 'Asks the network for the current access and permissions of the account, and shows when it was last checked.' },
  { target: 'account-reconnect', for: MANAGE, title: 'Fix an account', text: 'An account that cannot publish says why. Reconnect logs in to the network again and refreshes that one account.' },
  { target: 'account-disconnect', for: MANAGE, title: 'Stop publishing to an account', text: 'Disconnect stops publishing and forgets its access. You confirm first, and posts already live stay live.' },
  { target: 'list-pager', optional: true, title: 'More accounts', text: 'Pages of accounts, with a choice of how many to show. Use Next for the following page.' },
];
