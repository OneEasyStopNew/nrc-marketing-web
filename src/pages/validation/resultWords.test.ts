import { describe, expect, it } from 'vitest';
import type { ValidationRun } from '@/api/validations';
import { verdictSummary } from './resultWords';

/** The one-line result under the page title and on each check card. */

const run = (patch: Partial<ValidationRun> = {}): ValidationRun => ({
  validation_run_id: 'sim-run-1', input_kind: 'brief', creative_version: 2, state: 'SUCCEEDED', outcome: 'PASS', is_current: true,
  evaluated_at: '2026-11-30T17:13:00Z', job_id: 'sim-job-1', input_hash: 'h', asset_id: null,
  study_snapshot_version: 3, policy_bundle_version: 1,
  gates: [{ gate: 'completeness', outcome: 'PASS' }, { gate: 'study_facts', outcome: 'PASS' }, { gate: 'policy', outcome: 'PASS' }],
  rule_results: [{ rule_id: 'SIM-1', rule_version: 1, mandatory: true, result: 'PASS', reason: null }],
  findings: [], coverage_gaps: [],
  ...patch,
});

describe('verdictSummary', () => {
  it('has nothing to say while the run is still going', () => {
    expect(verdictSummary(run({ state: 'RUNNING', outcome: null }), false)).toBeNull();
    expect(verdictSummary(run({ state: 'QUEUED', outcome: null }), false)).toBeNull();
  });

  it('says a pass passed the assessed checks, for which version, and that it is not an approval', () => {
    expect(verdictSummary(run(), false)).toMatchObject({
      tone: 'done', title: 'Passed the assessed checks', note: 'Version 2 · Not an approval; a reviewer still decides.',
    });
  });

  it('says a fail failed and what to do', () => {
    expect(verdictSummary(run({ outcome: 'FAIL', gates: [{ gate: 'policy', outcome: 'FAIL' }] }), false)).toMatchObject({
      tone: 'blocked', title: 'Failed', note: 'Version 2 · Fix the findings, then validate again.',
    });
  });

  it('says a result with a finding for a person needs review', () => {
    expect(verdictSummary(run({ state: 'NEEDS_REVIEW', outcome: 'NEEDS_REVIEW' }), false)).toMatchObject({
      tone: 'waiting', title: 'Needs review', note: 'Version 2 · A person needs to decide on the findings.',
    });
  });

  it('never calls a result a pass when a required check was not assessed', () => {
    const blocked = run({ outcome: 'PASS', rule_results: [{ rule_id: 'SIM-1', rule_version: 1, mandatory: true, result: 'UNABLE_TO_ASSESS', reason: 'Too short.' }] });
    expect(verdictSummary(blocked, false)).toMatchObject({
      tone: 'blocked', title: 'Cannot move on yet', note: 'Version 2 · A required check was not assessed; see below.',
    });
  });

  it('calls a result for an earlier version out of date, whatever it was', () => {
    expect(verdictSummary(run({ is_current: false }), true)).toMatchObject({
      tone: 'waiting', title: 'Out of date', note: 'Version 2 · The draft changed afterwards; see below.',
    });
  });

  it('says a run that broke did not finish, which is not a result', () => {
    for (const state of ['FAILED', 'CANCELLED'] as const) {
      expect(verdictSummary(run({ state, outcome: null }), false)).toMatchObject({
        tone: 'blocked', title: 'The check did not finish', note: 'Version 2 · Nothing was assessed; see below.',
      });
    }
  });

  it('has a short word for each result, for the small check cards', () => {
    const unassessed = run({ rule_results: [{ rule_id: 'SIM-1', rule_version: 1, mandatory: true, result: 'UNABLE_TO_ASSESS', reason: 'Too short.' }] });
    expect(verdictSummary(run(), false)?.short).toBe('Passed checks');
    expect(verdictSummary(run({ outcome: 'FAIL', gates: [{ gate: 'policy', outcome: 'FAIL' }] }), false)?.short).toBe('Failed');
    expect(verdictSummary(run({ state: 'NEEDS_REVIEW', outcome: 'NEEDS_REVIEW' }), false)?.short).toBe('Needs review');
    expect(verdictSummary(unassessed, false)?.short).toBe('Blocked');
    expect(verdictSummary(run({ is_current: false }), true)?.short).toBe('Out of date');
    expect(verdictSummary(run({ state: 'FAILED', outcome: null }), false)?.short).toBe('Did not finish');
  });

  it('puts "did not finish" ahead of "out of date"', () => {
    expect(verdictSummary(run({ state: 'FAILED', outcome: null }), true)?.title).toBe('The check did not finish');
  });
});
