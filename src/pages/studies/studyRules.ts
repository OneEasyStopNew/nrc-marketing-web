import type { StudyAvailability } from '@/api/studies';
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
