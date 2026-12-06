// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ValidationRun } from '@/api/validations';
import { CheckCards, LiveLine, VerdictLine, type CheckCard } from './ResultParts';

/**
 * The top of the validation results page: the result line under the title,
 * the three check cards and the slim moving line shown while a check is going.
 */

const run = (patch: Partial<ValidationRun> = {}): ValidationRun => ({
  validation_run_id: 'sim-run-1', input_kind: 'brief', creative_version: 2, state: 'SUCCEEDED', outcome: 'PASS', is_current: true,
  evaluated_at: '2026-11-30T17:13:00Z', job_id: 'sim-job-1', input_hash: 'h', asset_id: null,
  study_snapshot_version: 3, policy_bundle_version: 1,
  gates: [{ gate: 'completeness', outcome: 'PASS' }, { gate: 'study_facts', outcome: 'PASS' }, { gate: 'policy', outcome: 'PASS' }],
  rule_results: [{ rule_id: 'SIM-1', rule_version: 1, mandatory: true, result: 'PASS', reason: null }],
  findings: [], coverage_gaps: [],
  ...patch,
});
const running = (): ValidationRun => run({ state: 'RUNNING', outcome: null, evaluated_at: null, gates: [], rule_results: [] });
const isLive = (el: Element | null): boolean => !!el?.closest('.live-text');

afterEach(cleanup);

describe('VerdictLine', () => {
  it('shimmers what is being checked while the run is going', () => {
    render(<VerdictLine run={running()} stale={false} />);
    expect(isLive(screen.getByText('Checking the brief against the rules…'))).toBe(true);
  });

  it('names the caption and the image in their own words', () => {
    render(<VerdictLine run={{ ...running(), input_kind: 'text' }} stale={false} />);
    expect(screen.getByText('Checking the caption against the rules…')).toBeTruthy();
    cleanup();
    render(<VerdictLine run={{ ...running(), input_kind: 'image' }} stale={false} />);
    expect(screen.getByText('Checking the image against the rules…')).toBeTruthy();
  });

  it('gives a finished result as a word, then the version and what it means', () => {
    render(<VerdictLine run={run()} stale={false} />);
    expect(screen.getByText('Passed the assessed checks')).toBeTruthy();
    expect(screen.getByText('· Version 2 · Not an approval; a reviewer still decides.')).toBeTruthy();
    expect(isLive(screen.getByText('Passed the assessed checks'))).toBe(false);
  });

  it('never words an out-of-date result as a pass', () => {
    render(<VerdictLine run={run({ is_current: false })} stale />);
    expect(screen.getByText('Out of date')).toBeTruthy();
    expect(screen.queryByText('Passed the assessed checks')).toBeNull();
  });
});

describe('CheckCards', () => {
  const CARDS: CheckCard[] = [
    { kind: 'brief', label: 'Brief', mark: 'checking', word: 'Checking…' },
    { kind: 'text', label: 'Caption', mark: 'queued', word: 'Queued' },
    { kind: 'image', label: 'Image', mark: 'not-given', word: 'Not given' },
  ];
  const card = (name: string): HTMLInputElement => screen.getByRole('checkbox', { name });

  it('shows one card per check, named with its state', () => {
    render(<CheckCards cards={CARDS} value="brief" onChoose={() => undefined} />);
    expect(card('Brief: Checking…')).toBeTruthy();
    expect(card('Caption: Queued')).toBeTruthy();
    expect(card('Image: Not given')).toBeTruthy();
  });

  it('marks the card in view as the chosen one', () => {
    render(<CheckCards cards={CARDS} value="text" onChoose={() => undefined} />);
    expect(card('Caption: Queued').checked).toBe(true);
    expect(card('Brief: Checking…').checked).toBe(false);
  });

  it('shimmers only the word of a check that is running', () => {
    render(<CheckCards cards={CARDS} value="brief" onChoose={() => undefined} />);
    expect(isLive(screen.getByText('Checking…'))).toBe(true);
    expect(isLive(screen.getByText('Queued'))).toBe(false);
  });

  it('opens another check when its card is chosen', () => {
    const onChoose = vi.fn();
    render(<CheckCards cards={CARDS} value="brief" onChoose={onChoose} />);
    fireEvent.click(card('Caption: Queued'));
    expect(onChoose).toHaveBeenCalledWith('text');
  });

  it('keeps the card in view chosen when it is clicked again', () => {
    const onChoose = vi.fn();
    render(<CheckCards cards={CARDS} value="brief" onChoose={onChoose} />);
    fireEvent.click(card('Brief: Checking…'));
    expect(onChoose).not.toHaveBeenCalled();
  });
});

describe('LiveLine', () => {
  it('is a progress indicator named for what is going on, with no value: the amount is not known', () => {
    render(<LiveLine label="Validation is running" />);
    const line = screen.getByRole('progressbar', { name: 'Validation is running' });
    expect(line.hasAttribute('aria-valuenow')).toBe(false);
    expect(line.classList.contains('live-line')).toBe(true);
  });
});
