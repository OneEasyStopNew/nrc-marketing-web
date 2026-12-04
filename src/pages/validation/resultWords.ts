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
export function verdictSummary(run: ValidationRun, stale: boolean): VerdictSummary | null {
  if (isInProgress(run.state)) return null;
  const v = `Version ${run.creative_version}`;
  if (run.state === 'FAILED' || run.state === 'CANCELLED') {
    return { tone: 'blocked', title: 'The check did not finish', short: 'Did not finish', note: `${v} · Nothing was assessed; see below.` };
  }
  if (stale) return { tone: 'waiting', title: 'Out of date', short: 'Out of date', note: `${v} · The draft changed afterwards; see below.` };
  if (unassessedMandatory(run).length > 0) {
    return { tone: 'blocked', title: 'Cannot move on yet', short: 'Blocked', note: `${v} · A required check was not assessed; see below.` };
  }
  if (passedAssessedChecks(run)) return { tone: 'done', title: 'Passed the assessed checks', short: 'Passed checks', note: `${v} · Not an approval; a reviewer still decides.` };
  if (run.outcome === 'FAIL') return { tone: 'blocked', title: 'Failed', short: 'Failed', note: `${v} · Fix the findings, then validate again.` };
  return { tone: 'waiting', title: 'Needs review', short: 'Needs review', note: `${v} · A person needs to decide on the findings.` };
}
