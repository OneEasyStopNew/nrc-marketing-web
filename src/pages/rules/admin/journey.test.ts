import { describe, expect, it } from 'vitest';
import type { BundleState, PolicyAuditEntry } from '@/api/policyAdmin';
import { journeyOf } from './journey';

/**
 * The journey to active ("The journey to active on top" design): five steps
 * built from the rulebook's history, with the date and person of each step
 * that happened, and the reason for the status it is in now.
 */

let n = 0;
const entry = (action: PolicyAuditEntry['action'], to: BundleState | null, actor: string, at: string, reason: string | null = null): PolicyAuditEntry => ({
  id: `test-audit-${n++}`, action, from_state: null, to_state: to, actor, reason, created_at: at,
} as PolicyAuditEntry);

// Newest first, the way the API sends it.
const ACTIVE_HISTORY = [
  entry('ACTIVATE', 'ACTIVE', 'test-admin', '2026-10-26T09:00:00Z', '[TEST] Replaces version 1.'),
  entry('BUILD_READY', 'READY', 'system', '2026-10-25T10:05:00Z'),
  entry('APPROVE', 'APPROVED', 'test-approver', '2026-10-25T10:00:00Z'),
  entry('SUBMIT', 'REVIEW', 'test-admin', '2026-10-24T15:00:00Z'),
  entry('CREATE', 'DRAFT', 'test-admin', '2026-10-02T09:00:00Z'),
];

describe('journeyOf', () => {
  it('ticks all five steps of an active rulebook, each with its date and person', () => {
    const j = journeyOf({ lifecycle_state: 'ACTIVE', last_error_code: null }, ACTIVE_HISTORY);
    expect(j.steps.map((s) => s.label)).toEqual(['Created', 'Sent for review', 'Approved', 'Build finished', 'Activated']);
    expect(j.done).toBe(5);
    expect(j.steps[2]).toMatchObject({ at: '2026-10-25T10:00:00Z', by: 'test-approver' });
    expect(j.steps[4]).toMatchObject({ at: '2026-10-26T09:00:00Z', by: 'test-admin' });
    expect(j.reason).toBe('[TEST] Replaces version 1.');
  });

  it('ticks only the first step of a new draft, and leaves the rest empty', () => {
    const j = journeyOf({ lifecycle_state: 'DRAFT', last_error_code: null }, [entry('CREATE', 'DRAFT', 'test-admin', '2026-11-18T09:00:00Z')]);
    expect(j.done).toBe(1);
    expect(j.steps[0]).toMatchObject({ by: 'test-admin' });
    expect(j.steps[1].at).toBeUndefined();
    expect(j.reason).toBeNull();
  });

  it('shows a rejected rulebook as rejected at the approval step, with the reason', () => {
    const j = journeyOf({ lifecycle_state: 'REJECTED', last_error_code: null }, [
      entry('REJECT', 'REJECTED', 'test-approver', '2026-11-16T10:00:00Z', '[TEST] Missing disclosure.'),
      entry('SUBMIT', 'REVIEW', 'test-admin', '2026-11-15T10:00:00Z'),
      entry('CREATE', 'DRAFT', 'test-admin', '2026-11-12T09:00:00Z'),
    ]);
    expect(j.steps[2]).toMatchObject({ label: 'Rejected', failed: true, by: 'test-approver' });
    expect(j.done).toBe(2);
    expect(j.reason).toBe('[TEST] Missing disclosure.');
  });

  it('shows a failed build at the build step', () => {
    const j = journeyOf({ lifecycle_state: 'APPROVED', last_error_code: 'EMBEDDING_FAILED' }, ACTIVE_HISTORY.slice(2));
    expect(j.steps[3]).toMatchObject({ label: 'Build failed', failed: true });
    expect(j.done).toBe(3);
  });

  it('does not tick a step again from an earlier round after the rulebook went back to draft', () => {
    const j = journeyOf({ lifecycle_state: 'DRAFT', last_error_code: null }, [
      entry('RETURN_TO_DRAFT', 'DRAFT', 'test-admin', '2026-11-16T10:00:00Z'),
      entry('SUBMIT', 'REVIEW', 'test-admin', '2026-11-15T10:00:00Z'),
      entry('CREATE', 'DRAFT', 'test-admin', '2026-11-12T09:00:00Z'),
    ]);
    expect(j.done).toBe(1);
    expect(j.steps[1].at).toBeUndefined();
  });

  it('keeps all steps ticked for a retired rulebook that was once active, and gives the retire reason', () => {
    const j = journeyOf({ lifecycle_state: 'RETIRED', last_error_code: null }, [
      entry('RETIRE', 'RETIRED', 'test-admin', '2026-11-30T09:00:00Z', '[TEST] Replaced by version 3.'),
      ...ACTIVE_HISTORY,
    ]);
    expect(j.done).toBe(5);
    expect(j.reason).toBe('[TEST] Replaced by version 3.');
  });
});
