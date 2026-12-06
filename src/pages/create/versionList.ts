/**
 * The Versions card's list (3 Dec 2026): one box whose kind is chosen beside it (search by the
 * version name, the day it was saved, or newest or oldest first), 5 versions a page.
 * The versions API only pages with a cursor, so the filter runs over the versions loaded here.
 */

export type VersionFilterMode = 'search' | 'date' | 'order';
export type VersionOrder = 'newest' | 'oldest';

export interface VersionFilter {
  mode: VersionFilterMode;
  query: string;
  /** A day as YYYY-MM-DD, in the browser's time zone. */
  date: string | undefined;
  order: VersionOrder;
}

export const VERSIONS_PER_PAGE = 5;

/** The day a time falls on in the browser's time zone, as YYYY-MM-DD. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The versions that match the chosen filter, in order, and the page of them asked for (or the last one). */
export function versionPage<T extends { version: number; created_at: string }>(
  versions: readonly T[], f: VersionFilter, page: number,
): { items: T[]; total: number; page: number } {
  const q = f.query.trim().toLowerCase();
  const matched = versions
    .filter((v) => f.mode !== 'search' || !q || `version ${v.version}`.includes(q) || String(v.version).includes(q))
    .filter((v) => f.mode !== 'date' || !f.date || localDay(v.created_at) === f.date)
    .sort((a, b) => (f.mode === 'order' && f.order === 'oldest' ? a.version - b.version : b.version - a.version));
  const last = Math.max(1, Math.ceil(matched.length / VERSIONS_PER_PAGE));
  const at = Math.min(Math.max(1, page), last);
  return { items: matched.slice((at - 1) * VERSIONS_PER_PAGE, at * VERSIONS_PER_PAGE), total: matched.length, page: at };
}
