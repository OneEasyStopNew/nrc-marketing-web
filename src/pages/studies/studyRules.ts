import type { StudyAvailability } from '@/api/studies';
import type { BadgeVariant } from '@/components/ui/Badge';

/** Each availability as a word and a colour; recruiting and not-yet-recruiting studies take new drafts (API main). */
export const AVAILABILITY: Record<StudyAvailability, { word: string; variant: BadgeVariant; takesDrafts: boolean }> = {
  recruiting: { word: 'Recruiting', variant: 'done', takesDrafts: true },
  not_yet_recruiting: { word: 'Not recruiting yet', variant: 'waiting', takesDrafts: true },
  recruitment_ended: { word: 'Recruitment ended', variant: 'neutral', takesDrafts: false },
  closed: { word: 'Closed', variant: 'neutral', takesDrafts: false },
  no_approved_snapshot: { word: 'No approved facts yet', variant: 'waiting', takesDrafts: false },
};

/** The approved recruitment dates; a date the source did not give is said to be missing, never filled in. */
export function recruitmentWindow(startsAt: string | null, endsAt: string | null, format: (iso: string) => string): string {
  if (startsAt && endsAt) return `${format(startsAt)} to ${format(endsAt)}`;
  if (endsAt) return `Start not given, ends ${format(endsAt)}`;
  if (startsAt) return `From ${format(startsAt)}, no end date given`;
  return 'No dates given';
}

/** The sites as a short line: the first two, then how many more. */
export function sitesText(sites: readonly string[]): string {
  if (!sites.length) return 'None given';
  const shown = sites.slice(0, 2).join(', ');
  return sites.length > 2 ? `${shown} and ${sites.length - 2} more` : shown;
}

/**
 * Who last changed the facts (API #94's recorded_by, a user id). Empty means a script import or a
 * version saved before the API kept it (Dinesh, 11 Dec): "Imported". A known id shows its name;
 * the viewer's own id shows "You"; an id with no name (the members list is admins-only and not on
 * every API) shows the id as it is, never a guessed name.
 */
export function changedBy(recordedBy: string | null | undefined, names: ReadonlyMap<string, string>, me: string): string {
  if (!recordedBy) return 'Imported';
  if (recordedBy === me) return 'You';
  return names.get(recordedBy) ?? recordedBy;
}
