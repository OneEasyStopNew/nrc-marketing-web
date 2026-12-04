import { PublicationState, SocialChannel, type PublicationQuery, type PublicationSort, type PublicationView } from '@/api/workspace';
import type { SortEntry } from '@/lib/listState';

/** The statuses each tab can hold, for its status filter. The server decides the tab of a post. */
export const VIEW_STATES: Record<PublicationView, PublicationState[]> = {
  upcoming: ['SCHEDULED', 'QUEUED', 'PROCESSING'],
  attention: ['FAILED', 'PARTIAL', 'BLOCKED', 'UNKNOWN', 'MANUAL'],
  history: ['PUBLISHED', 'CANCELLED'],
};

/** The filters of the Publications lists, kept in the web address. */
export const PUB_FILTER_KEYS = ['view', 'state', 'channel', 'publish_from', 'publish_to'] as const;
export const PUB_DATE_KEYS = ['publish_from', 'publish_to'] as const;
export type PubFilterKey = (typeof PUB_FILTER_KEYS)[number];

/** The search a Publications tab sends for what the person chose. A status outside the tab is left out. */
export function publicationQueryOf(o: {
  view: PublicationView; filters: Partial<Record<PubFilterKey, string>>; search: string;
  page: number; pageSize: number; sort: SortEntry<PublicationSort>;
}): PublicationQuery {
  const f = o.filters;
  const state = PublicationState.safeParse(f.state);
  const channel = SocialChannel.safeParse(f.channel);
  const q = o.search.trim();
  return {
    view: o.view,
    ...(state.success && VIEW_STATES[o.view].includes(state.data) ? { state: [state.data] } : {}),
    ...(channel.success ? { channel: [channel.data] } : {}),
    ...(q ? { q } : {}),
    ...(f.publish_from ? { publish_from: f.publish_from } : {}),
    ...(f.publish_to ? { publish_to: f.publish_to } : {}),
    sort: o.sort.sortKey,
    direction: o.sort.direction === 'ascending' ? 'asc' : 'desc',
    page: o.page,
    page_size: o.pageSize,
  };
}

/** The first and last day (YYYY-MM-DD) of the month a date is in. */
export function monthRange(day: string): { from: string; to: string } {
  const [y, m] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` };
}
