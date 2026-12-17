import type { ApprovalRead } from '@/api/approvals';
import type { CreativeVersion, ValidationRunSummary } from '@/api/creatives';
import { isInProgress } from '@/api/validations';
import type { ReviewState } from '@/api/workspace';

/**
 * The versions of one post, as the Posts list shows them when a row is opened (picked 17 Dec 2026):
 * one line per version with what changed, the check of each part (caption, brief, image) and the
 * review decision. Pure: the page reads the versions, the runs and the decisions and passes them in.
 */

export const PARTS = ['caption', 'brief', 'image'] as const;
export type PartKey = (typeof PARTS)[number];
/** NOT_ADDED: the version has no such part (no caption, no image). NOT_RUN: it has one, never checked. */
export type PartState = 'PASS' | 'FAIL' | 'NEEDS_REVIEW' | 'RUNNING' | 'NOT_RUN' | 'NOT_ADDED';
export interface PartCheck { state: PartState; /** The run to read the reasons from, for a part that did not pass. */ runId?: string }
export interface VersionReview {
  state: ReviewState;
  /** The reviewer's words: required for changes, optional for an approval. */
  reason: string | null;
  by: string | null;
  /** Absent while the version only waits for a reviewer. */
  at?: string;
}
export interface VersionRow extends Record<string, unknown> {
  key: string;
  version: number;
  current: boolean;
  savedAt: string;
  /** English phrases, translated where shown. */
  changes: string[];
  parts: Record<PartKey, PartCheck>;
  review: VersionReview | null;
  /**
   * Whether this version's checks are known. The API sends the checks of the current version only
   * (17 Dec 2026), so for an older version "no check" can mean "not sent", not "never checked":
   * such a version is 'unavailable', never shown as Not checked and never folded away. Runs of some
   * older versions prove nothing about the others; only the API saying it sent every version's runs
   * (`historyComplete`) does.
   */
  history: 'known' | 'unavailable';
  /** Something happened to it, or might have: a check, a review, or checks we cannot see. Plain edits are folded away by default. */
  touched: boolean;
}

const RANK: Record<PartState, number> = { FAIL: 5, NEEDS_REVIEW: 4, RUNNING: 3, PASS: 2, NOT_RUN: 1, NOT_ADDED: 0 };
/** Which runs speak for which column. The words drawn on the image belong to the image. */
const KINDS: Record<PartKey, readonly ValidationRunSummary['input_kind'][]> = { caption: ['text'], brief: ['brief'], image: ['image', 'image_text'] };

const runState = (r: ValidationRunSummary): PartState =>
  isInProgress(r.state) ? 'RUNNING' : r.outcome ?? 'NOT_RUN';

/** The newest run of each kind (a run still going has no time yet, so it is the newest). */
function newestByKind(runs: ValidationRunSummary[]): ValidationRunSummary[] {
  const at = (r: ValidationRunSummary): number => (r.evaluated_at ? Date.parse(r.evaluated_at) : Infinity);
  const newest = new Map<string, ValidationRunSummary>();
  for (const r of runs) {
    const seen = newest.get(r.input_kind);
    if (!seen || at(r) > at(seen)) newest.set(r.input_kind, r);
  }
  return [...newest.values()];
}

function partOf(part: PartKey, v: CreativeVersion, runs: ValidationRunSummary[]): PartCheck {
  const mine = newestByKind(runs.filter((r) => KINDS[part].includes(r.input_kind)));
  if (!mine.length) {
    const has = part === 'brief' ? true : part === 'caption' ? !!v.caption?.trim() : !!v.asset_id;
    return { state: has ? 'NOT_RUN' : 'NOT_ADDED' };
  }
  const worst = mine.reduce((a, b) => (RANK[runState(b)] > RANK[runState(a)] ? b : a));
  const state = runState(worst);
  return state === 'FAIL' || state === 'NEEDS_REVIEW' ? { state, runId: worst.validation_run_id } : { state };
}

/** What this version changed, against the one before it. `before` is absent when that one is not loaded. */
export function changesOf(v: CreativeVersion, before: CreativeVersion | undefined): string[] {
  if (v.version === 1) return ['Draft created'];
  if (!before) return ['Edited'];
  const out: string[] = [];
  if (v.current_prompt !== before.current_prompt) out.push('Brief edited');
  if ((v.caption ?? '') !== (before.caption ?? '')) out.push('Caption edited');
  if ((v.image_text ?? '') !== (before.image_text ?? '')) out.push('Text on the image edited');
  if (v.asset_id !== before.asset_id) out.push(!v.asset_id ? 'Image removed' : before.asset_id ? 'Image changed' : 'Image added');
  return out.length ? out : ['Saved again'];
}

const DECISION: Record<ApprovalRead['decision'], ReviewState> = { APPROVE: 'APPROVED', REQUEST_CHANGES: 'CHANGES_REQUESTED', REJECT: 'REJECTED' };

/**
 * One row per version, newest first as the server lists them. `currentReview` is the list's own
 * review state of the newest version: it is how a version that only waits for a reviewer is known,
 * since no decision exists for it yet.
 */
/** What the list already says of the current version, shown when its decision is not readable (a creator may not read them). */
const SHOWN_WITHOUT_DECISION: ReviewState[] = ['PENDING', 'APPROVED', 'CHANGES_REQUESTED', 'REJECTED'];

export function versionRows(o: {
  versions: CreativeVersion[]; runs: ValidationRunSummary[]; decisions: ApprovalRead[];
  currentVersion: number; currentReview: ReviewState;
  /**
   * True only when the API states that `runs` holds the runs of every version. No API says so yet
   * (17 Dec 2026), so an older version without runs is never assumed unchecked: the runs of one
   * older version do not show that another older version's runs were sent.
   */
  historyComplete?: boolean;
}): VersionRow[] {
  const byVersion = new Map(o.versions.map((v) => [v.version, v]));
  return o.versions.map((v) => {
    const runs = o.runs.filter((r) => r.creative_version === v.version);
    const parts = Object.fromEntries(PARTS.map((p) => [p, partOf(p, v, runs)])) as Record<PartKey, PartCheck>;
    const decided = o.decisions.filter((d) => d.creative_version === v.version).sort((a, b) => b.sequence - a.sequence)[0];
    const current = v.version === o.currentVersion;
    const history = current || runs.length > 0 || o.historyComplete === true ? 'known' : 'unavailable';
    const review: VersionReview | null = decided
      ? { state: DECISION[decided.decision], reason: decided.reason?.trim() || null, by: decided.approver_name, at: decided.created_at }
      : current && SHOWN_WITHOUT_DECISION.includes(o.currentReview) ? { state: o.currentReview, reason: null, by: null } : null;
    return {
      key: String(v.version), version: v.version, current, savedAt: v.created_at,
      changes: changesOf(v, byVersion.get(v.version - 1)), parts, review, history,
      touched: runs.length > 0 || !!review || history === 'unavailable',
    };
  });
}

/** The rows to show: all of them, or only those with a check or a review (the newest always stays). */
export const shownRows = (rows: VersionRow[], all: boolean): VersionRow[] =>
  all ? rows : rows.filter((r) => r.touched || r.current);
