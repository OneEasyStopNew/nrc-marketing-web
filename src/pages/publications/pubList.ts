import { PublicationState, SocialChannel, type Publication, type PublicationQuery, type PublicationSort, type PublicationView } from '@/api/workspace';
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

/** What the When column shows for a post (History, 15 Dec 2026). */
export type WhenShown =
  | { kind: 'published'; at: string }
  /** When a post that did not go out was due: it has no published time. */
  | { kind: 'due'; at: string }
  | { kind: 'planned'; time: string; zone: string }
  | { kind: 'reading' }
  | { kind: 'unknown' }
  | { kind: 'not-sent' }
  | { kind: 'asap' };

/** Tried already, and not sent: its time is when it was due. */
const TRIED: readonly string[] = ['FAILED', 'BLOCKED', 'UNKNOWN'];

/**
 * A post that went out, or was tried, but has neither a planned time nor published_at in the search
 * row: its time is read from its own record (GET /publications/{id}), since the search does not send it.
 */
export const needsRecordTime = (p: Pick<Publication, 'state' | 'published_at' | 'publish_at'>): boolean =>
  (p.state === 'PUBLISHED' || p.state === 'PARTIAL' || TRIED.includes(p.state)) && !p.published_at && !p.publish_at;

/**
 * The real time a post went out when it is known, else its planned time, else what is true about
 * it; never "As soon as possible" for a post that already went out.
 */
export function whenShown(
  p: Pick<Publication, 'state' | 'published_at' | 'publish_at' | 'timezone'>,
  record: { published_at?: string | null; dispatch_at?: string } | undefined,
  reading: boolean,
): WhenShown {
  const ask = needsRecordTime(p);
  const at = p.published_at ?? (ask ? record?.published_at : null);
  if (at) return { kind: 'published', at };
  if (p.publish_at) return { kind: 'planned', time: p.publish_at.replace('T', ' ').slice(0, 16), zone: p.timezone };
  if (ask && TRIED.includes(p.state) && record?.dispatch_at) return { kind: 'due', at: record.dispatch_at };
  if (ask) return reading ? { kind: 'reading' } : { kind: 'unknown' };
  if (p.state === 'CANCELLED') return { kind: 'not-sent' };
  return { kind: 'asap' };
}

/** A reason without the technical details the server may add at its end as JSON. */
export const plainReason = (text: string): string => text.replace(/\s*\{\s*"[\s\S]*\}\s*$/, '').trim();

/** Why a post failed or stopped, in the server's or the network's own words; undefined when neither gave any. */
export function whyOf(p: Pick<Publication, 'state_reason'> & { channels: readonly { error: string | null }[] }): string | undefined {
  const said = [p.state_reason, ...p.channels.map((c) => c.error)].find((t) => t && plainReason(t));
  return said ? plainReason(said) : undefined;
}
