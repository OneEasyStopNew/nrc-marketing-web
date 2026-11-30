// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { DraftSummary } from '@/api/workspace';
import type { Finding, ValidationRun } from '@/api/validations';
import { DraftCheckBody, type DraftCheck } from './DraftCheck';

/**
 * The side panel of the Validation list: one draft's latest check, read
 * without leaving the list. It shows what the run reported and nothing more.
 */

const NOW = Date.parse('2026-11-27T09:10:00Z');
const BRIEF = 'Placeholder brief: a guaranteed result for everyone who joins.';

const draft = (patch: Partial<DraftSummary> = {}): DraftSummary => ({
  id: 'sim-cr-0004', study_id: 'st-a', study_title: 'Study A (simulation)', version: 1, prompt_preview: BRIEF,
  updated_at: '2026-11-09T09:05:00Z', created_by: 'sim-creator', validation: 'FAIL', review: 'CHANGES_REQUESTED', has_image: false,
  ...patch,
});

const finding = (patch: Partial<Finding> = {}): Finding => ({
  rule_id: 'SIM-CLAIMS-1', rule_version: 1, severity: 'critical',
  explanation: 'Promises a guaranteed result.',
  source: { source_id: 'SIM-SRC-1', clause: 'Clause 4.2', excerpt: 'Placeholder source text (simulation).' },
  // "a guaranteed result for everyone who joins", in code points.
  text_span: { start: 19, end: 61 },
  offending_excerpt: 'a guaranteed result for everyone who joins',
  suggested_correction: 'Remove the guarantee and describe what taking part involves.',
  needs_human_decision: false,
  ...patch,
});

const run = (patch: Partial<ValidationRun> = {}): ValidationRun => ({
  validation_run_id: 'sim-run-0104', input_kind: 'brief', creative_version: 1, state: 'SUCCEEDED', outcome: 'FAIL', is_current: true,
  evaluated_at: '2026-11-09T09:10:00Z', job_id: 'sim-job-0104', input_hash: 'sim-hash', asset_id: null,
  study_snapshot_version: 2, policy_bundle_version: 1,
  gates: [{ gate: 'completeness', outcome: 'PASS' }, { gate: 'study_facts', outcome: 'PASS' }, { gate: 'policy', outcome: 'FAIL' }],
  rule_results: [{ rule_id: 'SIM-CLAIMS-1', rule_version: 1, mandatory: true, result: 'FAIL', reason: null }],
  findings: [finding()],
  coverage_gaps: [],
  ...patch,
});

const ready = (r: ValidationRun = run(), more: Partial<Extract<DraftCheck, { kind: 'ready' }>> = {}): DraftCheck =>
  ({ kind: 'ready', run: r, stale: false, text: BRIEF, ...more });

const show = (check: DraftCheck, d: DraftSummary = draft()): void => {
  render(<DraftCheckBody draft={d} check={check} now={NOW} />);
};
const checks = (): HTMLElement => screen.getByRole('list', { name: 'Checks by area' });
const checkRow = (name: string): HTMLElement => {
  const row = within(checks()).getAllByRole('listitem').find((li) => within(li).queryByText(name));
  if (!row) throw new Error(`No check row for ${name}`);
  return row;
};

// jsdom has no layout, so it has no scrollIntoView; focus is what the test checks.
beforeAll(() => { Element.prototype.scrollIntoView = () => undefined; });
afterEach(cleanup);

describe('DraftCheckBody', () => {
  it('names the draft: its brief, study, version and who made it', () => {
    show(ready());
    expect(screen.getByRole('heading', { name: BRIEF })).toBeTruthy();
    expect(screen.getByText(/Study A \(simulation\) · version 1 · sim-creator/)).toBeTruthy();
  });

  it('says when the check ran, counted from now', () => {
    show(ready());
    expect(screen.getByText(/checked 18 days ago/)).toBeTruthy();
  });

  it('says a failed check failed and what to do next', () => {
    show(ready());
    expect(screen.getByText('Fix the findings below, then validate again.')).toBeTruthy();
  });

  it('shows the checked text with the flagged words marked', () => {
    show(ready());
    const marked = screen.getByLabelText('Critical finding SIM-CLAIMS-1: a guaranteed result for everyone who joins');
    expect(marked.tagName).toBe('MARK');
  });

  it('gives each area its own result, and "Not assessed" where the run reported none', () => {
    show(ready());
    expect(within(checkRow('Study facts')).getByText('Passed')).toBeTruthy();
    expect(within(checkRow('Policy rules')).getByText('Failed')).toBeTruthy();
    expect(within(checkRow('Image and media')).getByText('Not assessed')).toBeTruthy();
  });

  it('lists each finding with its rule, the reason and what to change', () => {
    show(ready());
    expect(screen.getByRole('heading', { name: '1 finding' })).toBeTruthy();
    const item = within(screen.getByRole('list', { name: 'Findings' })).getByRole('listitem');
    expect(within(item).getByText(/SIM-CLAIMS-1 v1/)).toBeTruthy();
    expect(within(item).getByText('Promises a guaranteed result.')).toBeTruthy();
    expect(within(item).getByText('Suggested: Remove the guarantee and describe what taking part involves.')).toBeTruthy();
  });

  it('adds the rule name when the active policy still has that rule', () => {
    render(<DraftCheckBody draft={draft()} check={ready()} now={NOW}
      ruleOf={() => ({ rule_id: 'SIM-CLAIMS-1', version: 1, title: 'No guaranteed outcomes', requirement: 'Do not promise a result.' }) as never} />);
    expect(screen.getByText(/SIM-CLAIMS-1 v1 · No guaranteed outcomes/)).toBeTruthy();
  });

  it('counts several findings in the heading', () => {
    show(ready(run({ findings: [finding(), finding({ rule_id: 'SIM-PAY-1', severity: 'minor', text_span: null })] })));
    expect(screen.getByRole('heading', { name: '2 findings' })).toBeTruthy();
  });

  it('moves focus to the marked words when "Show in text" is chosen', () => {
    show(ready());
    fireEvent.click(screen.getByRole('button', { name: 'Show in text: SIM-CLAIMS-1' }));
    expect(document.activeElement?.tagName).toBe('MARK');
  });

  it('shows the review state of the draft', () => {
    show(ready());
    expect(screen.getByText('Changes requested')).toBeTruthy();
  });

  it('says a draft was never checked instead of showing an empty result', () => {
    show({ kind: 'none' }, draft({ validation: 'NOT_RUN', review: 'NOT_SUBMITTED' }));
    expect(screen.getByText('Not checked yet')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Checks by area' })).toBeNull();
    expect(screen.queryByRole('heading', { name: /finding/ })).toBeNull();
  });

  it('says a result is out of date when the draft changed after the check', () => {
    show(ready(run({ is_current: false }), { stale: true }), draft({ validation: 'STALE', version: 2 }));
    expect(screen.getByText('This result is out of date')).toBeTruthy();
    expect(within(checkRow('Policy rules')).getByText('Out of date')).toBeTruthy();
  });

  it('says the check is still running and holds the findings back', () => {
    show(ready(run({ state: 'RUNNING', outcome: null, evaluated_at: null, gates: [], findings: [] })), draft({ validation: 'RUNNING' }));
    expect(screen.getByText('Checking the brief')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /finding/ })).toBeNull();
    expect(screen.queryByText(/checked .* ago/)).toBeNull();
  });

  it('points to the full results for an image check, which has no text to mark', () => {
    show(ready(run({ input_kind: 'image', asset_id: 'sim-asset-0003', findings: [] }), { text: null }));
    expect(screen.getByText('This check was of the image. Open the full results to see the picture.')).toBeTruthy();
  });

  it('keeps the findings readable when the checked text could not be loaded', () => {
    show(ready(run(), { text: null }));
    expect(screen.getByText('The checked text could not be loaded')).toBeTruthy();
    expect(screen.getByText('Promises a guaranteed result.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Show in text/ })).toBeNull();
  });

  it('announces that the check is loading', () => {
    show({ kind: 'loading' });
    expect(screen.getByRole('status').textContent).toBe('Loading the check');
  });

  it('says the check could not be loaded and why, without calling it a result', () => {
    show({ kind: 'failed', message: 'The service is not reachable.' });
    expect(screen.getByText('The check could not be loaded')).toBeTruthy();
    expect(screen.getByText(/The service is not reachable\./)).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Checks by area' })).toBeNull();
  });
});
