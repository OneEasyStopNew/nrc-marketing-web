import type { PublicationQuery, PublicationState } from '@/api/publications';
import * as S from '@/api/schemas.gen';

/**
 * The Publications list on the backend's GET /publications (NRC-14, NRC-49; API main e51d4a8). The
 * backend offers three filters (status, Facebook Page, post) and keyset pages, newest first: each page
 * gives `next_before`, the cursor of the next (older) page. There is no total and no search, so the
 * list steps back and forth instead of showing page numbers.
 */

/** The filters kept in the address. */
export const LIST_FILTER_KEYS = ['state', 'account', 'post'] as const;

/** A plain id: a UUID or a simulation id such as sim-cr-0003. Anything else is never sent. */
const PLAIN_ID = /^[A-Za-z0-9_-]{1,64}$/;
const STATES = S.PublicationState.options as readonly string[];

/** The list query from the address. A status the backend does not have, or an id that is not plain, is dropped. */
export function listQueryOf(params: URLSearchParams): Pick<PublicationQuery, 'state' | 'channelAccountId' | 'creativeId'> {
  const q: Pick<PublicationQuery, 'state' | 'channelAccountId' | 'creativeId'> = {};
  const state = params.get('state');
  if (state && STATES.includes(state)) q.state = state as PublicationState;
  const account = params.get('account');
  if (account && PLAIN_ID.test(account)) q.channelAccountId = account;
  const post = params.get('post');
  if (post && PLAIN_ID.test(post)) q.creativeId = post;
  return q;
}

/** Where the list is: the page number, the cursor that fetched it, and the cursors of the newer pages. */
export interface KeysetPage {
  page: number;
  before: string | undefined;
  /** The `before` of each newer page, oldest last; empty on page 1. */
  stack: (string | undefined)[];
}

export const firstPage = (): KeysetPage => ({ page: 1, before: undefined, stack: [] });

/** The next, older page. Without a `next_before` this is the last page, so it stays. */
export function olderPage(at: KeysetPage, nextBefore: string | null | undefined): KeysetPage {
  if (!nextBefore) return at;
  return { page: at.page + 1, before: nextBefore, stack: [...at.stack, at.before] };
}

/** The page before, newer. Page 1 has nothing newer. */
export function newerPage(at: KeysetPage): KeysetPage {
  if (at.page <= 1) return firstPage();
  return { page: at.page - 1, before: at.stack[at.stack.length - 1], stack: at.stack.slice(0, -1) };
}
