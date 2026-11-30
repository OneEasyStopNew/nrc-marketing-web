import { describe, expect, it } from 'vitest';
import type { Creative, ValidationRunSummary } from '@/api/creatives';
import type { DraftSummary } from '@/api/workspace';
import { draftsFor, latestRunId } from './draftList';

/** Which drafts the Validation list shows for a tab and a search. */

const draft = (patch: Partial<DraftSummary>): DraftSummary => ({
  id: 'cr-1', study_id: 'st-1', study_title: 'Study A (simulation)', version: 1, prompt_preview: 'Placeholder brief: short.',
  updated_at: '2026-11-10T08:30:00Z', created_by: 'sim-creator', validation: 'NOT_RUN', review: 'NOT_SUBMITTED', has_image: false,
  ...patch,
});

const ALL: DraftSummary[] = [
  draft({ id: 'cr-pass', validation: 'PASS', prompt_preview: 'Hands holding a clipboard in a bright clinic.', created_by: 'sim-admin' }),
  draft({ id: 'cr-fail', validation: 'FAIL', prompt_preview: 'A guaranteed result for everyone who joins.' }),
  draft({ id: 'cr-stale', validation: 'STALE', prompt_preview: 'A calm waiting area with plants.', study_title: 'Study B (simulation)' }),
  draft({ id: 'cr-new', validation: 'NOT_RUN' }),
  draft({ id: 'cr-review', validation: 'NEEDS_REVIEW', prompt_preview: 'Paid participation details.' }),
  draft({ id: 'cr-running', validation: 'RUNNING', prompt_preview: 'A community notice board.' }),
];
const ids = (rows: DraftSummary[]): string[] => rows.map((d) => d.id);

const creative = (runs: ValidationRunSummary[] | undefined): Creative => ({ id: 'cr-1', version: 3, validation_runs: runs }) as Creative;
const summary = (id: string, version: number, evaluatedAt: string | null): ValidationRunSummary => ({
  validation_run_id: id, input_kind: 'brief', creative_version: version, state: evaluatedAt ? 'SUCCEEDED' : 'RUNNING',
  outcome: evaluatedAt ? 'PASS' : null, is_current: version === 3, evaluated_at: evaluatedAt,
});

describe('latestRunId', () => {
  it('opens the check of the newest version, whatever order the API lists them in', () => {
    const runs = [summary('run-v2', 2, '2026-11-08T10:00:00Z'), summary('run-v3', 3, '2026-11-05T10:00:00Z')];
    expect(latestRunId(creative(runs), [])).toBe('run-v3');
  });

  it('opens the most recent check when one version was checked several times', () => {
    const runs = [summary('run-early', 3, '2026-11-05T10:00:00Z'), summary('run-late', 3, '2026-11-06T10:00:00Z')];
    expect(latestRunId(creative(runs), [])).toBe('run-late');
  });

  it('opens a check that is still running ahead of finished ones for the same version', () => {
    const runs = [summary('run-done', 3, '2026-11-06T10:00:00Z'), summary('run-now', 3, null)];
    expect(latestRunId(creative(runs), [])).toBe('run-now');
  });

  it('falls back to a check started in this tab when the API lists none', () => {
    expect(latestRunId(creative(undefined), [{ id: 'run-tab', kind: 'brief', version: 3 }])).toBe('run-tab');
  });

  it('has nothing to open for a draft that was never checked', () => {
    expect(latestRunId(creative([]), [])).toBeUndefined();
  });
});

describe('draftsFor', () => {
  it('keeps every draft that is not a pass under "Needs attention"', () => {
    expect(ids(draftsFor(ALL, 'attention', ''))).toEqual(['cr-fail', 'cr-stale', 'cr-new', 'cr-review', 'cr-running']);
  });

  it('keeps only passed drafts under "Passed"', () => {
    expect(ids(draftsFor(ALL, 'passed', ''))).toEqual(['cr-pass']);
  });

  it('keeps every draft under "All drafts"', () => {
    expect(draftsFor(ALL, 'all', '')).toHaveLength(6);
  });

  it('finds a draft by words in its brief, whatever the letter case', () => {
    expect(ids(draftsFor(ALL, 'all', 'GUARANTEED result'))).toEqual(['cr-fail']);
  });

  it('finds drafts by the study name', () => {
    expect(ids(draftsFor(ALL, 'all', 'study b'))).toEqual(['cr-stale']);
  });

  it('finds drafts by the person who made them', () => {
    expect(ids(draftsFor(ALL, 'all', 'sim-admin'))).toEqual(['cr-pass']);
  });

  it('searches inside the chosen tab only', () => {
    expect(draftsFor(ALL, 'passed', 'guaranteed')).toEqual([]);
  });

  it('treats a search of only spaces as no search', () => {
    expect(draftsFor(ALL, 'all', '   ')).toHaveLength(6);
  });
});
