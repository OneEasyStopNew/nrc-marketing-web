import { describe, expect, it } from 'vitest';
import { firstPage, listQueryOf, newerPage, olderPage } from './listQuery';

/**
 * The Publications list on the backend's GET /publications (API main e51d4a8): three filters kept in
 * the address, and keyset pages (newest first; `next_before` gives the older page).
 */

describe('listQueryOf', () => {
  it('reads the status, Facebook Page and post from the address', () => {
    const q = listQueryOf(new URLSearchParams('state=BLOCKED&account=d4a2b8c1-5e6f-4a7b-9c8d-2e3f4a5b6c71&post=sim-cr-0003'));
    expect(q).toEqual({ state: 'BLOCKED', channelAccountId: 'd4a2b8c1-5e6f-4a7b-9c8d-2e3f4a5b6c71', creativeId: 'sim-cr-0003' });
  });

  it('leaves out what is not set', () => {
    expect(listQueryOf(new URLSearchParams(''))).toEqual({});
  });

  it('drops a status the backend does not have, instead of sending it', () => {
    expect(listQueryOf(new URLSearchParams('state=DELETED'))).toEqual({});
  });

  it.each(['../x', 'a/b', '', ' ', 'x'.repeat(65), 'sim cr'])('drops an id that is not a plain id: %j', (id) => {
    expect(listQueryOf(new URLSearchParams({ account: id, post: id }))).toEqual({});
  });
});

describe('keyset pages', () => {
  it('starts at page 1 with no cursor', () => {
    expect(firstPage()).toEqual({ page: 1, before: undefined, stack: [] });
  });

  it('an older page uses next_before, and the newer page goes back to the cursor before it', () => {
    const p2 = olderPage(firstPage(), '2026-12-04T10:00:00Z');
    expect(p2).toEqual({ page: 2, before: '2026-12-04T10:00:00Z', stack: [undefined] });
    const p3 = olderPage(p2, '2026-12-03T09:00:00Z');
    expect(p3.page).toBe(3);
    expect(p3.before).toBe('2026-12-03T09:00:00Z');
    expect(newerPage(p3)).toEqual(p2);
    expect(newerPage(newerPage(p3))).toEqual(firstPage());
  });

  it('there is nothing newer than page 1', () => {
    expect(newerPage(firstPage())).toEqual(firstPage());
  });

  it('a last page (no next_before) stays where it is', () => {
    const p2 = olderPage(firstPage(), '2026-12-04T10:00:00Z');
    expect(olderPage(p2, null)).toEqual(p2);
  });
});
