import { describe, expect, it } from 'vitest';
import type { Creative, ValidationRunSummary } from '@/api/creatives';
import { draftQueryOf, latestRunId, tabCount, TAB_STATES } from './draftList';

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

describe('the Validation tabs', () => {
  it('splits every check result between Needs attention and Passed, with nothing left out', () => {
    expect([...TAB_STATES.attention, ...TAB_STATES.passed].sort()).toEqual(['FAIL', 'NEEDS_REVIEW', 'NOT_RUN', 'PASS', 'RUNNING', 'STALE']);
    expect(TAB_STATES.all).toEqual([]);
  });

  it('counts a tab from the per-result counts the server sends', () => {
    const counts = { PASS: 900, FAIL: 120, STALE: 30, NOT_RUN: 450 };
    expect(tabCount(counts, 'attention')).toBe(600);
    expect(tabCount(counts, 'passed')).toBe(900);
    expect(tabCount(counts, 'all')).toBe(1500);
    expect(tabCount(undefined, 'all')).toBeUndefined();
  });
});

describe('draftQueryOf', () => {
  const base = { tab: 'attention' as const, filters: {}, search: '', page: 1, pageSize: 20, sort: { sortKey: 'updated_at' as const, direction: 'descending' as const } };

  it('asks for the tab results, newest update first, page 1 of 20', () => {
    expect(draftQueryOf(base)).toEqual({ validation: TAB_STATES.attention, sort: 'updated_at', direction: 'desc', page: 1, page_size: 20 });
  });

  it('narrows the tab to one result when one is chosen, and ignores a result outside the tab', () => {
    expect(draftQueryOf({ ...base, filters: { check: 'FAIL' } }).validation).toEqual(['FAIL']);
    expect(draftQueryOf({ ...base, filters: { check: 'PASS' } }).validation).toEqual(TAB_STATES.attention);
    expect(draftQueryOf({ ...base, tab: 'all', filters: { check: 'PASS' } }).validation).toEqual(['PASS']);
  });

  it('sends the other filters, a trimmed search, and the page', () => {
    expect(draftQueryOf({
      ...base, tab: 'all', search: '  clinic ', page: 3, pageSize: 50, sort: { sortKey: 'created_at', direction: 'ascending' },
      filters: { review: 'PENDING', study: 'st-a', updated_from: '2026-11-01', updated_to: '2026-11-30', created_from: '2026-10-01', created_to: '2026-10-31' },
    })).toEqual({
      validation: [], review: ['PENDING'], study_id: 'st-a', q: 'clinic',
      updated_from: '2026-11-01', updated_to: '2026-11-30', created_from: '2026-10-01', created_to: '2026-10-31',
      sort: 'created_at', direction: 'asc', page: 3, page_size: 50,
    });
  });

  it('drops a review word it does not know', () => {
    expect(draftQueryOf({ ...base, filters: { review: 'MAYBE' } }).review).toBeUndefined();
  });
});
