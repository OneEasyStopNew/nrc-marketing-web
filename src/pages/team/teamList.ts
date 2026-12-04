import type { Member } from '@/api/workspace';
import { pageOf, type Page, type SortEntry } from '@/lib/listState';

export const TEAM_STATUSES = ['ACTIVE', 'INVITED', 'SUSPENDED'] as const;
export type TeamStatus = (typeof TEAM_STATUSES)[number];
export type Role = Member['roles'][number];
export const TEAM_ROLES: readonly Role[] = ['creator', 'reviewer', 'policy_admin', 'publisher', 'admin'];

/** The address keys of the Team list: the tab and the role filter. */
export const TEAM_FILTER_KEYS = ['status', 'role'] as const;
export const TEAM_SORTS = ['name', 'last_active_at'] as const;
export type TeamSort = (typeof TEAM_SORTS)[number];
export const TEAM_DEFAULT_SORT: SortEntry<TeamSort> = { sortKey: 'name', direction: 'ascending' };

export interface TeamQuery {
  status: TeamStatus;
  role?: Role;
  search: string;
  sort: SortEntry<TeamSort>;
  page: number;
  pageSize: number;
}

export const isTeamStatus = (v: string | undefined): v is TeamStatus => (TEAM_STATUSES as readonly string[]).includes(v ?? '');
export const isRole = (v: string | undefined): v is Role => (TEAM_ROLES as readonly string[]).includes(v ?? '');

/** How many people each tab holds, after the role filter and the search. */
export function teamCounts(all: readonly Member[], q: Pick<TeamQuery, 'role' | 'search'>): Record<TeamStatus, number> {
  const counts: Record<TeamStatus, number> = { ACTIVE: 0, INVITED: 0, SUSPENDED: 0 };
  for (const m of all) if (matches(m, q)) counts[m.status] += 1;
  return counts;
}

function matches(m: Member, q: Pick<TeamQuery, 'role' | 'search'>): boolean {
  const words = q.search.trim().toLowerCase();
  return (!q.role || m.roles.includes(q.role)) && (!words || `${m.name} ${m.email}`.toLowerCase().includes(words));
}

/**
 * One page of the Team list. The API sends the whole team (GET /members has no
 * paging yet), so the filter, sort and page are worked out here. Never signed
 * in sorts last either way; the id breaks ties so a page never shifts.
 */
export function teamPage(all: readonly Member[], q: TeamQuery): Page<Member> {
  const dir = q.sort.direction === 'ascending' ? 1 : -1;
  const rows = all
    .filter((m) => m.status === q.status && matches(m, q))
    .sort((a, b) => {
      let c: number;
      if (q.sort.sortKey === 'name') c = dir * a.name.localeCompare(b.name);
      else if (a.last_active_at === b.last_active_at) c = 0;
      else if (!a.last_active_at) return 1;
      else if (!b.last_active_at) return -1;
      else c = dir * a.last_active_at.localeCompare(b.last_active_at);
      return c || a.user_id.localeCompare(b.user_id);
    });
  return pageOf(rows, q.page, q.pageSize);
}
