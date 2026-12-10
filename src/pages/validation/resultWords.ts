import { plainTx, type Tx } from '@/pages/create/tx';
import { isInProgress, passedAssessedChecks, unassessedMandatory, type ValidationRun } from '@/api/validations';

/** How a finished run reads in one line: a word with its colour, then the version and what follows from it. */
export interface VerdictSummary {
  tone: 'done' | 'blocked' | 'waiting';
  title: string;
  /** The same result in a word or two, for a small card. */
  short: string;
  note: string;
}

/**
 * The one-line result under the page title and on a check's card. Null while
 * the run is still going. "Passed" only when the backend says PASS, every
 * reported area passed and nothing required went unassessed; a run that broke
 * or is for an earlier version is never worded as a result. The cases that
 * need explaining say "see below": the page keeps a banner for them.
 */
export function verdictSummary(run: ValidationRun, stale: boolean, t: Tx = plainTx): VerdictSummary | null {
  if (isInProgress(run.state)) return null;
  const v = t('Version {n}', { n: run.creative_version });
  const say = (tone: VerdictSummary['tone'], title: string, short: string, note: string): VerdictSummary =>
    ({ tone, title: t(title), short: t(short), note: `${v} · ${t(note)}` });
  if (run.state === 'FAILED' || run.state === 'CANCELLED') {
    return say('blocked', 'The check did not finish', 'Did not finish', 'Nothing was assessed; see below.');
  }
  if (stale) return say('waiting', 'Out of date', 'Out of date', 'The draft changed afterwards; see below.');
  if (unassessedMandatory(run).length > 0) {
    return say('blocked', 'Cannot move on yet', 'Blocked', 'A required check was not assessed; see below.');
  }
  if (passedAssessedChecks(run)) return say('done', 'Passed the assessed checks', 'Passed checks', 'Not an approval; a reviewer still decides.');
  if (run.outcome === 'FAIL') return say('blocked', 'Failed', 'Failed', 'Fix the findings, then validate again.');
  return say('waiting', 'Needs review', 'Needs review', 'A person needs to decide on the findings.');
}
