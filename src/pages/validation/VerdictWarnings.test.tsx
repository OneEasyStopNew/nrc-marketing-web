// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ValidationRun } from '@/api/validations';
import { VerdictWarnings } from './parts';

afterEach(cleanup);

const blockedImage = 'The image is blocked, so it could not be read.';

const run = (patch: Partial<ValidationRun> = {}): ValidationRun => ({
  validation_run_id: 'sim-run-2', input_kind: 'image', creative_version: 3, state: 'SUCCEEDED', outcome: 'NEEDS_REVIEW', is_current: true,
  evaluated_at: '2026-12-07T10:00:00Z', job_id: 'sim-job-2', input_hash: 'h', asset_id: 'a-1',
  study_snapshot_version: 3, policy_bundle_version: 1,
  gates: [{ gate: 'policy', outcome: 'NEEDS_REVIEW' }],
  rule_results: [
    { rule_id: 'IMG-01', rule_version: 1, mandatory: true, result: 'UNABLE_TO_ASSESS', reason: blockedImage },
    { rule_id: 'IMG-02', rule_version: 1, mandatory: true, result: 'UNABLE_TO_ASSESS', reason: blockedImage },
  ],
  findings: [], coverage_gaps: [],
  ...patch,
});

describe('VerdictWarnings', () => {
  it('says a reason shared by several rules once (NRC-57)', () => {
    render(<VerdictWarnings run={run()} stale={false} />);
    const alert = screen.getByText(/could not be read/);
    expect(alert.textContent?.split(blockedImage).length).toBe(2);
  });
});
