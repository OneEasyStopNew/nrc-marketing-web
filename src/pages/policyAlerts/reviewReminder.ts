/**
 * The weekly reminder to review Meta's advertising standards (NRC-70). Meta publishes no feed or
 * webhook for policy changes, so the module asks the people who manage rules to look once a week.
 * "Done for this week" is kept in this browser, per organisation and login, until the next week.
 */

/** Meta's own policy pages the reminder links to. */
export const META_POLICY_LINKS = [
  { label: "Meta's advertising standards", href: 'https://transparency.meta.com/policies/ad-standards/' },
  { label: "Meta's community standards", href: 'https://transparency.meta.com/policies/community-standards/' },
] as const;

/** ISO week of a moment, as "2026-W50" (weeks start on Monday, week 1 holds the first Thursday). */
export function isoWeek(ms: number): string {
  const d = new Date(ms);
  const day = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const weekday = day.getUTCDay() || 7;
  day.setUTCDate(day.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

const keyOf = (tenantId: string, userId: string): string => `nrc.metaPolicyReview.${tenantId}.${userId}`;

/** The week this login last marked the review done here, or null. Storage may be blocked: then null. */
export function dismissedWeek(tenantId: string, userId: string): string | null {
  try { return localStorage.getItem(keyOf(tenantId, userId)); } catch { return null; }
}

/** Marks this week's review done in this browser. If storage is blocked it is hidden for this visit only. */
export function dismissWeek(tenantId: string, userId: string, week: string): void {
  try { localStorage.setItem(keyOf(tenantId, userId), week); } catch { /* storage blocked: hidden for this visit */ }
}
