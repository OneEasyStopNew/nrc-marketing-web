import { describe, expect, it } from 'vitest';
import type { Member } from '@/api/workspace';
import { teamCounts, teamPage, TEAM_DEFAULT_SORT } from './teamList';

const m = (user_id: string, name: string, extra: Partial<Member> = {}): Member => ({
  user_id, name, email: `${user_id}@example.test`, roles: ['creator'], status: 'ACTIVE', mfa: true, last_active_at: null, ...extra,
});
const all = [
  m('a', 'Cara', { last_active_at: '2026-11-02T00:00:00Z' }),
  m('b', 'Abe', { roles: ['reviewer'], last_active_at: '2026-11-03T00:00:00Z' }),
  m('c', 'Bea'),
  m('d', 'Dan', { status: 'INVITED' }),
];
const base = { status: 'ACTIVE' as const, search: '', sort: TEAM_DEFAULT_SORT, page: 1, pageSize: 20 };

describe('teamPage', () => {
  it('shows the open tab, A to Z by default', () => {
    expect(teamPage(all, base).items.map((x) => x.user_id)).toEqual(['b', 'c', 'a']);
  });
  it('filters by role and by search', () => {
    expect(teamPage(all, { ...base, role: 'reviewer' }).items.map((x) => x.user_id)).toEqual(['b']);
    expect(teamPage(all, { ...base, search: 'BEA' }).items.map((x) => x.user_id)).toEqual(['c']);
  });
  it('puts people who never signed in last, in both directions', () => {
    const newest = { ...base, sort: { sortKey: 'last_active_at' as const, direction: 'descending' as const } };
    expect(teamPage(all, newest).items.map((x) => x.user_id)).toEqual(['b', 'a', 'c']);
    expect(teamPage(all, { ...newest, sort: { ...newest.sort, direction: 'ascending' } }).items.map((x) => x.user_id)).toEqual(['a', 'b', 'c']);
  });
  it('cuts the list into pages', () => {
    const p = teamPage(all, { ...base, page: 2, pageSize: 2 });
    expect(p.items.map((x) => x.user_id)).toEqual(['a']);
    expect(p.total).toBe(3);
  });
});

describe('teamCounts', () => {
  it('counts every tab after the filters', () => {
    expect(teamCounts(all, { search: '' })).toEqual({ ACTIVE: 3, INVITED: 1, SUSPENDED: 0 });
    expect(teamCounts(all, { search: 'dan' })).toEqual({ ACTIVE: 0, INVITED: 1, SUSPENDED: 0 });
  });
});
