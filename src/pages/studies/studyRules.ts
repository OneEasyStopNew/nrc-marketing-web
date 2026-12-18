import type { StudyAvailability, StudyWordingMissing } from '@/api/studies';
import type { BadgeVariant } from '@/components/ui/Badge';
import { plainTx, type Tx } from '@/pages/create/tx';

/** Each availability as a word and a colour; recruiting and not-yet-recruiting studies take new drafts (API main). */
export const AVAILABILITY: Record<StudyAvailability, { word: string; variant: BadgeVariant; takesDrafts: boolean }> = {
  recruiting: { word: 'Recruiting', variant: 'done', takesDrafts: true },
  not_yet_recruiting: { word: 'Not recruiting yet', variant: 'waiting', takesDrafts: true },
  recruitment_ended: { word: 'Recruitment ended', variant: 'neutral', takesDrafts: false },
  closed: { word: 'Closed', variant: 'neutral', takesDrafts: false },
  no_approved_snapshot: { word: 'No approved facts yet', variant: 'waiting', takesDrafts: false },
};

/** The approved recruitment dates; a date the source did not give is said to be missing, never filled in. */
export function recruitmentWindow(startsAt: string | null, endsAt: string | null, format: (iso: string) => string, t: Tx = plainTx): string {
  if (startsAt && endsAt) return t('{start} to {end}', { start: format(startsAt), end: format(endsAt) });
  if (endsAt) return t('Start not given, ends {end}', { end: format(endsAt) });
  if (startsAt) return t('From {start}, no end date given', { start: format(startsAt) });
  return t('No dates given');
}

/** The sites as a short line: the first two, then how many more. */
export function sitesText(sites: readonly string[], t: Tx = plainTx): string {
  if (!sites.length) return t('None given');
  const shown = sites.slice(0, 2).join(', ');
  return sites.length > 2 ? t('{sites} and {n} more', { sites: shown, n: sites.length - 2 }) : shown;
}

/**
 * Who last changed the facts (API #94's recorded_by, a user id). Empty means a script import or a
 * version saved before the API kept it (Dinesh, 11 Dec): "Imported". A known id shows its name;
 * the viewer's own id falls back to the name they signed in with, never "You"; an id with no name (the members list is admins-only and not on
 * every API) shows the id as it is, never a guessed name.
 */
export function changedBy(recordedBy: string | null | undefined, names: ReadonlyMap<string, string>, me: { user_id: string; display_name: string }, t: Tx = plainTx): string {
  if (!recordedBy) return t('Imported');
  return names.get(recordedBy) ?? (recordedBy === me.user_id ? me.display_name : recordedBy);
}

/** The two kinds of wording a study needs before it may advertise, in plain words (API #94). */
export const WORDING_WORD: Record<StudyWordingMissing, string> = {
  approved_claims: 'Approved claims',
  required_disclosures: 'Required disclosures',
};

/** What an internal draft lacks, e.g. "Approved claims and Required disclosures". */
export function missingWordingText(missing: readonly StudyWordingMissing[], t: Tx = plainTx): string {
  return missing.map((m) => t(WORDING_WORD[m])).join(` ${t('and')} `);
}

/**
 * Whether a study may generate, publish or advertise. An internal draft may not: the API refuses
 * with STUDY_NOT_READY until a new version brings the missing wording. An older API without the
 * fields reads as ready, and the API still decides. `reason` is the sentence to show.
 */
export function publishState(s: { internal_draft?: boolean; missing_wording?: readonly StudyWordingMissing[] }, t: Tx = plainTx): { canPublish: boolean; reason: string | null } {
  if (!s.internal_draft) return { canPublish: true, reason: null };
  const what = missingWordingText(s.missing_wording ?? [], t);
  return {
    canPublish: false,
    reason: what
      ? t('Internal draft: {what} missing. Posts for this study cannot be generated, published or advertised until a new version adds it.', { what })
      : t('Internal draft: approved wording is missing. Posts for this study cannot be generated, published or advertised until a new version adds it.'),
  };
}
