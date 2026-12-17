import { describe, expect, it } from 'vitest';
import type { ApprovalRead } from '@/api/approvals';
import type { CreativeVersion, ValidationRunSummary } from '@/api/creatives';
import { changesOf, shownRows, versionRows } from './versionHistory';

const version = (n: number, over: Partial<CreativeVersion> = {}): CreativeVersion => ({
  version: n, current_prompt: 'brief', caption: 'caption', image_text: null, asset_id: null,
  created_at: `2026-12-16T10:0${n}:00Z`, created_by: 'u1', created_by_name: 'Sim Creator', ...over,
} as CreativeVersion);
const run = (n: number, kind: ValidationRunSummary['input_kind'], outcome: ValidationRunSummary['outcome'], over: Partial<ValidationRunSummary> = {}): ValidationRunSummary => ({
  validation_run_id: `run-${n}-${kind}`, input_kind: kind, creative_version: n, state: 'SUCCEEDED', outcome,
  is_current: true, evaluated_at: '2026-12-16T11:00:00Z', ...over,
});
const decision = (n: number, d: ApprovalRead['decision'], reason: string | null, sequence = n): ApprovalRead => ({
  creative_version: n, decision: d, reason, sequence, approver_name: 'Sim Reviewer', created_at: '2026-12-16T12:00:00Z',
} as ApprovalRead);

describe('changesOf', () => {
  it('names the first version, and an edit whose earlier version is not loaded', () => {
    expect(changesOf(version(1), undefined)).toEqual(['Draft created']);
    expect(changesOf(version(4), undefined)).toEqual(['Edited']);
  });
  it('lists every part that changed', () => {
    expect(changesOf(version(2, { current_prompt: 'new', asset_id: 'a1' }), version(1))).toEqual(['Brief edited', 'Image added']);
    expect(changesOf(version(3, { caption: null, asset_id: 'a2' }), version(2, { asset_id: 'a1' }))).toEqual(['Caption edited', 'Image changed']);
    expect(changesOf(version(2), version(1))).toEqual(['Saved again']);
  });
});

describe('versionRows', () => {
  const versions = [version(3, { asset_id: 'a1' }), version(2), version(1, { caption: null })];
  const rows = versionRows({
    versions,
    runs: [run(1, 'brief', 'FAIL'), run(3, 'brief', 'PASS'), run(3, 'text', 'PASS'), run(3, 'image', 'PASS'), run(3, 'image_text', 'NEEDS_REVIEW')],
    decisions: [decision(3, 'REQUEST_CHANGES', '  Name the city.  ', 1), decision(3, 'APPROVE', null, 2)],
    currentVersion: 3, currentReview: 'APPROVED',
  });

  it('gives each part its own result, with the run to read the reasons from', () => {
    expect(rows[2].parts).toEqual({ caption: { state: 'NOT_ADDED' }, brief: { state: 'FAIL', runId: 'run-1-brief' }, image: { state: 'NOT_ADDED' } });
    expect(rows[1].parts).toEqual({ caption: { state: 'NOT_RUN' }, brief: { state: 'NOT_RUN' }, image: { state: 'NOT_ADDED' } });
    // The words on the image belong to the image column, and the worse result wins.
    expect(rows[0].parts.image).toEqual({ state: 'NEEDS_REVIEW', runId: 'run-3-image_text' });
  });

  it('takes the newest run of a kind, and a run still going is the newest', () => {
    const r = versionRows({
      versions: [version(1)], decisions: [], currentVersion: 1, currentReview: 'NOT_SUBMITTED',
      runs: [run(1, 'brief', 'FAIL', { evaluated_at: '2026-12-16T09:00:00Z' }), run(1, 'brief', 'PASS', { validation_run_id: 'later' }),
        run(1, 'text', 'PASS'), run(1, 'text', null, { state: 'RUNNING', evaluated_at: null })],
    })[0];
    expect(r.parts.brief).toEqual({ state: 'PASS' });
    expect(r.parts.caption).toEqual({ state: 'RUNNING' });
  });

  it('shows the newest decision of a version with its reason, and no reason for a bare approval', () => {
    expect(rows[0].review).toEqual({ state: 'APPROVED', reason: null, by: 'Sim Reviewer', at: '2026-12-16T12:00:00Z' });
    const changes = versionRows({ versions, runs: [], decisions: [decision(2, 'REQUEST_CHANGES', ' Name the city. ')], currentVersion: 3, currentReview: 'PENDING' });
    expect(changes[1].review).toMatchObject({ state: 'CHANGES_REQUESTED', reason: 'Name the city.' });
    // Only the newest version can be waiting for a reviewer.
    expect(changes[0].review).toEqual({ state: 'PENDING', reason: null, by: null });
    expect(changes[2].review).toBeNull();
  });

  it('folds plain edits away, but never the current version', () => {
    expect(rows.map((r) => r.touched)).toEqual([true, false, true]);
    expect(shownRows(rows, false).map((r) => r.version)).toEqual([3, 1]);
    expect(shownRows(rows, true)).toHaveLength(3);
    // With the history sent (a check of an older version is in the list), a version without one is a plain edit.
    const untouched = versionRows({ versions: [version(3), version(2), version(1)], runs: [run(1, 'brief', 'PASS')], decisions: [], currentVersion: 3, currentReview: 'NOT_SUBMITTED' });
    expect(shownRows(untouched, false).map((r) => r.version)).toEqual([3, 1]);
  });
});

// Vishnu's review on PR #70: the API may send only the current version's checks, so an older
// version without checks is "not known", never "Not checked", and is never folded away.
describe('versionRows when the check history is not sent', () => {
  const versions = [version(2), version(1)];

  it('a failed version 1 with only version 2 checks sent stays listed as History unavailable', () => {
    const rows = versionRows({ versions, runs: [run(2, 'brief', 'PASS'), run(2, 'text', 'PASS')], decisions: [], currentVersion: 2, currentReview: 'NOT_SUBMITTED' });
    expect(rows.map((r) => r.history)).toEqual(['known', 'unavailable']);
    expect(shownRows(rows, false).map((r) => r.version)).toEqual([2, 1]);
  });

  it('with the full history sent, version 1 shows its real failed check', () => {
    const rows = versionRows({ versions, runs: [run(2, 'brief', 'PASS'), run(1, 'brief', 'FAIL')], decisions: [], currentVersion: 2, currentReview: 'NOT_SUBMITTED' });
    expect(rows[1].history).toBe('known');
    expect(rows[1].parts.brief).toEqual({ state: 'FAIL', runId: 'run-1-brief' });
    expect(shownRows(rows, false).map((r) => r.version)).toEqual([2, 1]);
  });

  it('with the full history sent, a version that was really never checked is a plain edit', () => {
    const rows = versionRows({ versions: [version(3), version(2), version(1)], runs: [run(3, 'brief', 'PASS'), run(1, 'brief', 'PASS')], decisions: [], currentVersion: 3, currentReview: 'NOT_SUBMITTED' });
    expect(rows[1].history).toBe('known');
    expect(rows[1].parts.brief).toEqual({ state: 'NOT_RUN' });
    expect(shownRows(rows, false).map((r) => r.version)).toEqual([3, 1]);
  });

  it('the current version without checks is confirmed Not checked, never History unavailable', () => {
    const rows = versionRows({ versions, runs: [], decisions: [], currentVersion: 2, currentReview: 'NOT_SUBMITTED' });
    expect(rows[0].history).toBe('known');
    expect(rows[0].parts.brief).toEqual({ state: 'NOT_RUN' });
  });
});
