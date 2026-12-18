import { isApiError } from '@/api/errors';
import { coveredAccounts, type ApprovalCreate, type ApprovalManifestRead, type EffectiveApproval } from '@/api/approvals';
import type * as S from '@/api/schemas.gen';
import type { BadgeVariant } from '@/components/ui/Badge';
import { plainTx, type Tx } from '@/pages/create/tx';

/**
 * The words and rules of the review page for one post (NRC-12): how an approval's
 * freshness reads, when Approve is allowed, what goes in the decision and what
 * each refusal says. Pure functions, so the page stays thin.
 */

const STALE_WORDS: Record<S.StaleReason, string> = {
  EXPIRED: 'Approval expired',
  CONTENT_CHANGED: 'Content changed since approval',
  ASSET_CHANGED: 'Image changed since approval',
  VALIDATION_CHANGED: 'Checks changed since approval',
  // NRC-32 (API #100): an image of a multi-image post has no current image check.
  IMAGE_NOT_VALIDATED: 'An image is not checked',
  POLICY_CHANGED: 'Rules changed since approval',
  STUDY_CHANGED: 'Study facts changed since approval',
  STUDY_CLOSED: 'Study closed since approval',
  MEDIA_AUTHORIZATION_EXPIRED: 'Media permission expired',
  SUPERSEDED: 'A newer version exists',
};
export const staleWord = (r: S.StaleReason): string => STALE_WORDS[r];

const NEXT_WORDS: Record<S.NextAction, string> = {
  DISPATCH: 'A publisher can now schedule it. Approval is not publication.',
  REVIEW: 'A reviewer needs to review this version.',
  RESOLVE_BLOCKERS: 'Resolve the blockers below, then review it.',
  REVISE: 'The creator needs to change the post and check the new version.',
};

export interface EffectiveView {
  /** The status in one word or phrase; the colour (tone) never stands alone. */
  word: string;
  tone: BadgeVariant;
  /** Why the approval no longer holds, each in words. */
  reasons: string[];
  /** What happens next, in a sentence. */
  next: string;
}

/** The status of the post's approval. An approval that is not fresh is never shown as approved. */
export function effectiveView(e: EffectiveApproval, t: Tx = plainTx): EffectiveView {
  const reasons = e.stale_reasons.map((r) => t(staleWord(r)));
  const next = t(NEXT_WORDS[e.next_action]);
  if (e.state === 'APPROVED' && e.fresh) return { word: t('Approved'), tone: 'done', reasons, next };
  if (e.state === 'REJECTED') return { word: t('Rejected'), tone: 'blocked', reasons, next };
  if (e.state === 'CHANGES_REQUESTED') return { word: t('Changes requested'), tone: 'blocked', reasons, next };
  if (e.state === 'NOT_REVIEWED') return { word: t('Not reviewed yet'), tone: 'neutral', reasons, next };
  // STALE, or APPROVED that is no longer fresh.
  const expired = e.stale_reasons.includes('EXPIRED');
  return { word: t(expired ? 'Approval expired' : 'Approval out of date'), tone: 'waiting', reasons, next };
}

/** What the reviewer wrote for one adjudication, keyed by `${validation_run_id}:${rule_id}`. */
export type Answers = Record<string, { reason: string; evidence: string }>;
export const answerKey = (a: { validation_run_id: string; rule_id: string }): string => `${a.validation_run_id}:${a.rule_id}`;

/** What the reviewer checked in the image for one gap, keyed by `${validation_run_id}:${gap_id}`. */
export type GapNotes = Record<string, string>;
export const gapKey = (g: { validation_run_id: string; gap_id: string }): string => `${g.validation_run_id}:${g.gap_id}`;
/** The API's floor for a gap note (MIN_ADJUDICATION_REASON_CHARS, Dinesh's PR 70). */
export const MIN_GAP_NOTE_CHARS = 20;
const noteOk = (n: string | undefined): boolean => (n ?? '').trim().length >= MIN_GAP_NOTE_CHARS;

/** The reviewer's answer to "Post for ad?" and the optional IRB details of the ad (API #81). */
export interface AdAnswer { postForAd: boolean; reference: string; boardName: string; approvalDate: string; note: string }
export const NO_AD: AdAnswer = { postForAd: false, reference: '', boardName: '', approvalDate: '', note: '' };
/** IrbApprovalCreate's limits (API #81). */
export const IRB_LIMITS = { reference: 200, boardName: 200, note: 2000 } as const;
/** Today's UTC date: the API refuses an IRB approval date after it (422 irb_date_in_future). */
export const todayUtc = (now: Date = new Date()): string => now.toISOString().slice(0, 10);
const IRB_DATE_WHY = "The IRB approval date can't be after today (UTC). Change the date first.";
/** An IRB detail is longer than the API takes (it counts after trimming). */
export const irbTooLong = (ad: AdAnswer): boolean =>
  ad.reference.trim().length > IRB_LIMITS.reference || ad.boardName.trim().length > IRB_LIMITS.boardName || ad.note.trim().length > IRB_LIMITS.note;

/**
 * The ad fields of an approval. Nothing is sent for "No", so an API from before #81, which refuses
 * fields it does not know, still records the approval; irb only when something was filled in.
 */
export function adBody(ad: AdAnswer): Pick<ApprovalCreate, 'post_for_ad' | 'irb'> {
  if (!ad.postForAd) return {};
  const t = (s: string): string | null => s.trim() || null;
  const irb = { reference: t(ad.reference), board_name: t(ad.boardName), approval_date: ad.approvalDate || null, note: t(ad.note) };
  return { post_for_ad: true, ...(Object.values(irb).some((v) => v !== null) ? { irb } : {}) };
}

/**
 * An approval sent with "Post for ad: yes" whose answer did not come back: the decision is on file
 * but the ad choice or the IRB details are not. approvals.ts reads missing fields as false and null.
 */
export function adNotSaved(sent: Pick<ApprovalCreate, 'post_for_ad' | 'irb'>, kept: { post_for_ad: boolean; irb: IrbFields | null }): boolean {
  if (sent.post_for_ad !== true) return false;
  if (kept.post_for_ad !== true) return true;
  // Every IRB field must come back as sent: a field left out, an older value, or details the
  // reviewer never gave all mean the reply is not what was approved.
  return IRB_FIELDS.some((k) => irbText(sent.irb?.[k]) !== irbText(kept.irb?.[k]));
}

type IrbFields = Partial<Record<(typeof IRB_FIELDS)[number], string | null | undefined>>;
const IRB_FIELDS = ['reference', 'board_name', 'approval_date', 'note'] as const;
/** An IRB value as the API stores it: NFC, line breaks as \n, trimmed, blank as null (API #81, optional_text). */
const irbText = (v: string | null | undefined): string | null =>
  v == null ? null : v.normalize('NFC').replace(/\r\n?/g, '\n').trim() || null;

/**
 * Approve is allowed when nothing blocks the manifest, every required adjudication has a reason
 * and every gap a person must look at has a note. `me` is the signed-in person: the API refuses
 * anyone who wrote the post (SELF_APPROVAL_NOT_ALLOWED), so say it first; unless they act alone
 * in one-person mode (acts_alone in /context, NRC-65), who may approve their own post.
 */
export function approveGate(m: ApprovalManifestRead | undefined, answers: Answers, me?: string, notes: GapNotes = {}, ad: AdAnswer = NO_AD, actsAlone = false, t: Tx = plainTx): { canApprove: boolean; why?: string } {
  if (!m) return { canApprove: false, why: t('The post is still loading.') };
  if (me && !actsAlone && m.manifest.creative.authors.includes(me)) return { canApprove: false, why: t('You made this post, so someone else must approve it.') };
  if (m.blockers.length) return { canApprove: false, why: `${m.blockers[0].message} ${t('Resolve the blockers first.')}` };
  if (!m.approvable) return { canApprove: false, why: t('This version cannot be approved yet.') };
  const open = m.adjudications_required.filter((a) => !answers[answerKey(a)]?.reason.trim());
  if (open.length) return { canApprove: false, why: t('Answer {rules} first: say why you accept the result.', { rules: open.map((a) => a.rule_id).join(', ') }) };
  if (m.gap_acknowledgements_required.some((g) => !noteOk(notes[gapKey(g)]))) {
    return { canApprove: false, why: t('Look at the image and write what you checked for each unclear part first ({min} characters or more).', { min: MIN_GAP_NOTE_CHARS }) };
  }
  if (ad.postForAd && ad.approvalDate > todayUtc()) return { canApprove: false, why: t(IRB_DATE_WHY) };
  if (ad.postForAd && irbTooLong(ad)) {
    return { canApprove: false, why: t('Shorten the IRB details first: the reference and the board name up to {ref} characters, the note up to {note}.', { ref: IRB_LIMITS.reference, note: IRB_LIMITS.note }) };
  }
  return { canApprove: true };
}

/** One entry per required adjudication, as the API takes it (evidence only when written). */
export function adjudicationBody(m: ApprovalManifestRead, answers: Answers): S.AdjudicationCreate[] {
  return m.adjudications_required.map((a) => {
    const given = answers[answerKey(a)];
    const evidence = given?.evidence.trim();
    return {
      validation_run_id: a.validation_run_id, rule_id: a.rule_id, reason: given?.reason.trim() ?? '',
      ...(evidence ? { evidence } : {}),
    };
  });
}

/**
 * The decision, bound to the manifest the reviewer saw and the sequence they saw it at. Gap
 * acknowledgements go only with APPROVE, and the field is left out when there are none: an API
 * without PR 70 refuses fields it does not know.
 */
export function buildDecision(m: ApprovalManifestRead, decision: S.ApprovalDecision, reason: string, answers: Answers, notes: GapNotes = {}, ad: AdAnswer = NO_AD): ApprovalCreate {
  const accounts = coveredAccounts(m.manifest);
  const gaps = decision === 'APPROVE'
    ? m.gap_acknowledgements_required.map((g) => ({ validation_run_id: g.validation_run_id, gap_id: g.gap_id, note: (notes[gapKey(g)] ?? '').trim() }))
    : [];
  return {
    creative_id: m.creative_id,
    creative_version: m.creative_version,
    // Two or more accounts (#93): the manifest's list, in its order, and never channel_account_id too.
    ...(accounts.length > 1 ? { channel_account_ids: accounts } : { channel_account_id: m.manifest.placement.channel_account_id }),
    manifest_sha256: m.manifest_sha256,
    decision,
    reason: reason.trim() || null,
    adjudications: decision === 'APPROVE' ? adjudicationBody(m, answers) : [],
    expected_sequence: m.latest_sequence,
    ...(gaps.length ? { gap_acknowledgements: gaps } : {}),
    // Only a checked client post names its kind (API #99): an API before #99 refuses fields it does not know.
    ...(m.creative_kind === 'client_creative' ? { creative_kind: 'client_creative' as const } : {}),
    ...(decision === 'APPROVE' ? adBody(ad) : {}),
  };
}

const refOf = (t: Tx, id?: string): string => (id ? ` ${t('Reference {id}.', { id })}` : '');

/**
 * A refusal about the reason, in words for the reason box (15 Dec 2026: shown under the field, not
 * as a notice). The API words it "Value error, reason of at least 10 characters is required for
 * REJECT" and points it at the whole body, so the words are matched as well as the field name.
 */
function reasonWords(fields: { loc?: unknown[]; msg?: string }[], t: Tx): string | undefined {
  const f = fields.find((x) => (x.loc?.includes('reason') ?? false) || /\breason\b/i.test(x.msg ?? ''));
  if (!f) return undefined;
  const min = /at least (\d+) characters/i.exec(f.msg ?? '');
  if (min) return t('Write at least {min} characters, so the creator knows what to change.', { min: min[1] });
  return (f.msg ?? t('Check the reason.')).replace(/^Value error,\s*/i, '').replace(/^\w/, (c) => c.toUpperCase());
}

/**
 * What to tell the reviewer when recording a decision fails, and whether to reload the post first.
 * `reason`: the refusal is about the reason, so it goes under the reason box instead of a notice.
 */
export function decisionProblem(e: unknown, t: Tx = plainTx): { message: string; reload: boolean; reason?: string } {
  const ref = (id?: string): string => refOf(t, id);
  if (!isApiError(e)) return { message: t('The decision was not recorded. Try again.'), reload: false };
  switch (e.code) {
    case 'APPROVAL_MANIFEST_MISMATCH':
      return { message: `${t('The post changed after you opened it, so nothing was recorded. It has been loaded again: read it, then decide.')}${ref(e.requestId)}`, reload: true };
    case 'DECISION_CONFLICT':
      return { message: `${t('Someone else decided first, so nothing was recorded. The history has been loaded again: check it, then decide if it still needs you.')}${ref(e.requestId)}`, reload: true };
    case 'SELF_APPROVAL_NOT_ALLOWED':
      return { message: `${t('You made this post, so someone else must approve it.')}${ref(e.requestId)}`, reload: false };
    case 'AD_DETAILS_CONFLICT':
      return { message: `${t('This approval is already recorded with other ad details, so nothing changed. The history has been loaded again: check what is on file.')}${ref(e.requestId)}`, reload: true };
    case 'VALIDATION_FAILED': {
      const fields = (e.details as { fields?: { type?: string; loc?: unknown[]; msg?: string }[] } | null | undefined)?.fields ?? [];
      const reason = reasonWords(fields, t);
      if (reason) return { message: `${reason}${ref(e.requestId)}`, reload: false, reason };
      if (fields.some((f) => f.type === 'irb_date_in_future')) return { message: `${t(IRB_DATE_WHY)}${ref(e.requestId)}`, reload: false };
      // An API from before #81 refuses the ad fields it does not know, and records nothing.
      const unknownAd = (f: { type?: string; loc?: unknown[] }) => f.type === 'extra_forbidden' && ['post_for_ad', 'irb'].includes(String(f.loc?.[1]));
      if ((fields as { type?: string; loc?: unknown[] }[]).some(unknownAd)) {
        return { message: `${t('This version of the service does not take "Post for ad" yet, so nothing was recorded. Choose No for "Post for ad?" and approve again.')}${ref(e.requestId)}`, reload: false };
      }
      return { message: `${e.message}${ref(e.requestId)}`, reload: false };
    }
    case 'APPROVAL_NOT_ALLOWED': {
      const d = e.details as {
        missing_adjudications?: { rule_id: string }[]; invalid_adjudications?: { rule_id: string }[];
        missing_gap_acknowledgements?: unknown[]; invalid_gap_acknowledgements?: unknown[];
      } | null | undefined;
      const rules = [...(d?.missing_adjudications ?? []), ...(d?.invalid_adjudications ?? [])].map((a) => a.rule_id);
      const gaps = (d?.missing_gap_acknowledgements?.length ?? 0) + (d?.invalid_gap_acknowledgements?.length ?? 0);
      return {
        message: `${e.message}${rules.length ? ` ${t('Still to answer: {rules}.', { rules: rules.join(', ') })}` : ''}${gaps ? ` ${t('Still to acknowledge: the unclear words on the image.')}` : ''}${ref(e.requestId)}`,
        // An acknowledgement of a gap that is no longer required means the post changed: load it again.
        reload: (d?.invalid_gap_acknowledgements?.length ?? 0) > 0,
      };
    }
    default:
      return { message: `${e.message}${ref(e.requestId)}`, reload: false };
  }
}
