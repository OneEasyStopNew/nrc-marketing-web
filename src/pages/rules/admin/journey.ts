import type { PolicyAuditEntry, PolicyBundleDetail } from '@/api/policyAdmin';

/**
 * The journey of one rulebook version to active ("The journey to active on
 * top" design): Created, Sent for review, Approved, Build finished, Activated.
 * Each step that happened carries its date and person, taken from the history.
 * A rejection or a failed build is shown at its own step, never as done.
 */

export interface JourneyStep {
  label: string;
  /** When it happened; absent while the step has not happened. */
  at?: string;
  by?: string;
  /** The step went wrong: rejected, or the build failed. */
  failed?: boolean;
}

export interface Journey {
  steps: JourneyStep[];
  /** How many steps, from the start, are done. */
  done: number;
  /** The reason given for the status the rulebook is in now, if any. */
  reason: string | null;
}

type Action = PolicyAuditEntry['action'];

export function journeyOf(
  bundle: Pick<PolicyBundleDetail, 'lifecycle_state' | 'last_error_code'>,
  history: readonly PolicyAuditEntry[],
): Journey {
  const oldestFirst = [...history].sort((a, b) => a.created_at.localeCompare(b.created_at));
  // Going back to draft starts a new round: review and approval from before it no longer count.
  const restart = oldestFirst.map((e) => e.action).lastIndexOf('RETURN_TO_DRAFT');
  const round = oldestFirst.slice(restart + 1);
  const latest = (from: readonly PolicyAuditEntry[], ...actions: Action[]) =>
    [...from].reverse().find((e) => actions.includes(e.action));

  const created = latest(oldestFirst, 'CREATE');
  const submitted = latest(round, 'SUBMIT');
  const decided = latest(round, 'APPROVE', 'REJECT');
  const rejected = decided?.action === 'REJECT';
  const buildFailed = !!bundle.last_error_code;
  const built = buildFailed ? latest(round, 'BUILD_FAILED') : latest(round, 'BUILD_READY');
  const activated = latest(round, 'ACTIVATE', 'ROLLBACK');

  const step = (label: string, e: PolicyAuditEntry | undefined, failed = false): JourneyStep =>
    ({ label, ...(e ? { at: e.created_at, by: e.actor } : {}), ...(failed ? { failed } : {}) });

  const steps: JourneyStep[] = [
    step('Created', created),
    step('Sent for review', submitted),
    rejected ? step('Rejected', decided, true) : step('Approved', decided),
    buildFailed ? step('Build failed', built, true) : step('Build finished', built),
    step('Activated', activated),
  ];

  // An active version went through every step, even one its history does not hold (an import): it still reads as done.
  const firstOpen = bundle.lifecycle_state === 'ACTIVE' && !buildFailed ? -1 : steps.findIndex((s) => !s.at || s.failed);
  const done = firstOpen === -1 ? steps.length : firstOpen;
  const why = [...oldestFirst].reverse().find((e) => e.to_state === bundle.lifecycle_state && e.reason);
  return { steps, done, reason: why?.reason ?? null };
}
