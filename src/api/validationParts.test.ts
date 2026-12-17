import { describe, expect, it } from 'vitest';
import { currentParts, type Creative } from './creatives';
import { worstOutcome } from './validations';

/**
 * A version is checked in parts (brief, caption, text on the image, image). The Final preview
 * and its report judge it on all of them (NRC-30, staging 17 Dec 2026: a failed caption was
 * hidden behind a passed brief).
 */

describe('worstOutcome', () => {
  it('a failed part fails the version, whatever the others say', () => {
    expect(worstOutcome(['PASS', 'FAIL', 'PASS'])).toBe('FAIL');
    expect(worstOutcome(['NEEDS_REVIEW', 'FAIL'])).toBe('FAIL');
  });

  it('needs review beats a pass', () => {
    expect(worstOutcome(['PASS', 'NEEDS_REVIEW'])).toBe('NEEDS_REVIEW');
  });

  it('a part with no outcome yet is never a pass', () => {
    expect(worstOutcome(['PASS', null])).toBeNull();
    expect(worstOutcome([])).toBeNull();
  });

  it('passes only when every part passed', () => {
    expect(worstOutcome(['PASS', 'PASS'])).toBe('PASS');
  });
});

describe('currentParts', () => {
  type Run = NonNullable<Creative['validation_runs']>[number];
  const run = (input_kind: Run['input_kind'], patch: Partial<Run> = {}): Run => ({
    validation_run_id: `run-${input_kind}`,
    input_kind,
    creative_version: 2,
    state: 'SUCCEEDED',
    outcome: 'PASS',
    is_current: true,
    evaluated_at: '2026-12-15T05:30:00Z',
    ...patch,
  });
  const creative = (runs: Run[]): Creative => ({ version: 2, validation_runs: runs }) as unknown as Creative;

  it('gives the current run of each part in checklist order: brief, text on the image, caption, image', () => {
    const parts = currentParts(creative([run('image'), run('text'), run('brief'), run('image_text')]));
    expect(parts.map((p) => p.input_kind)).toEqual(['brief', 'image_text', 'text', 'image']);
  });

  it('leaves out runs that are out of date or for another version', () => {
    const parts = currentParts(creative([run('brief'), run('text', { is_current: false }), run('image', { creative_version: 1 })]));
    expect(parts.map((p) => p.input_kind)).toEqual(['brief']);
  });

  it('a draft with no runs has no parts', () => {
    expect(currentParts(creative([]))).toEqual([]);
  });
});
