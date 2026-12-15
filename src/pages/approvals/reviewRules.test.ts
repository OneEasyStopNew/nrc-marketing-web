import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/errors';
import * as S from '@/api/schemas.gen';
import samples from '@/api/__fixtures__/approvals.nrc12.json';
import batches from '@/api/__fixtures__/publication_batches.nrc68.json';
import { adBody, adNotSaved, adjudicationBody, approveGate, buildDecision, decisionProblem, effectiveView, gapKey, NO_AD, staleWord, todayUtc, type AdAnswer, type Answers } from './reviewRules';

const ready = S.ApprovalManifestRead.parse(samples.manifest_ready.body);
const noAccount = S.ApprovalManifestRead.parse(samples.manifest_no_account.body);
const needsAdj = S.ApprovalManifestRead.parse(samples.manifest_needs_adjudication.body);
const blocked = S.ApprovalManifestRead.parse(samples.manifest_blocked.body);
const RUN = needsAdj.adjudications_required[0].validation_run_id;
const key = (r: { validation_run_id: string; rule_id: string }) => `${r.validation_run_id}:${r.rule_id}`;

describe('staleWord', () => {
  it.each([
    ['EXPIRED', 'Approval expired'],
    ['CONTENT_CHANGED', 'Content changed since approval'],
    ['ASSET_CHANGED', 'Image changed since approval'],
    ['VALIDATION_CHANGED', 'Checks changed since approval'],
    ['POLICY_CHANGED', 'Rules changed since approval'],
    ['STUDY_CHANGED', 'Study facts changed since approval'],
    ['STUDY_CLOSED', 'Study closed since approval'],
    ['MEDIA_AUTHORIZATION_EXPIRED', 'Media permission expired'],
    ['SUPERSEDED', 'A newer version exists'],
  ] as const)('says %s in words', (reason, words) => {
    expect(staleWord(reason)).toBe(words);
  });
});

describe('effectiveView', () => {
  const base: S.EffectiveApproval = { state: 'NOT_REVIEWED', approval_id: null, decision_version: null, current_version: 1, fresh: false, stale_reasons: [], next_action: 'REVIEW', blockers: [] };

  it('says an expired approval is expired, in words and a waiting colour', () => {
    const v = effectiveView({ ...base, state: 'STALE', approval_id: 'a', decision_version: 1, stale_reasons: ['EXPIRED'], next_action: 'REVIEW' });
    expect(v.word).toBe('Approval expired');
    expect(v.tone).toBe('waiting');
    expect(v.reasons).toEqual(['Approval expired']);
    expect(v.next).toMatch(/review/i);
  });

  it('reads an approved state that is no longer fresh as out of date, never as approved', () => {
    const v = effectiveView({ ...base, state: 'APPROVED', approval_id: 'a', decision_version: 1, fresh: false, stale_reasons: ['CONTENT_CHANGED'] });
    expect(v.word).toBe('Approval out of date');
    expect(v.reasons).toEqual(['Content changed since approval']);
  });

  it('says approved only when fresh', () => {
    const v = effectiveView({ ...base, state: 'APPROVED', approval_id: 'a', decision_version: 1, fresh: true, next_action: 'DISPATCH' });
    expect(v).toMatchObject({ word: 'Approved', tone: 'done' });
    expect(v.next).toMatch(/publish/i);
  });

  it.each([
    ['REJECTED', 'Rejected', 'blocked'],
    ['CHANGES_REQUESTED', 'Changes requested', 'blocked'],
    ['NOT_REVIEWED', 'Not reviewed yet', 'neutral'],
  ] as const)('shows %s as %s', (state, word, tone) => {
    expect(effectiveView({ ...base, state })).toMatchObject({ word, tone });
  });

  it('says what to do next for each next action', () => {
    expect(effectiveView({ ...base, state: 'NOT_REVIEWED', next_action: 'RESOLVE_BLOCKERS' }).next).toMatch(/blocker/i);
    expect(effectiveView({ ...base, state: 'CHANGES_REQUESTED', next_action: 'REVISE' }).next).toMatch(/creator/i);
  });
});

describe('approveGate', () => {
  it('lets a reviewer approve a ready manifest', () => {
    expect(approveGate(ready, {})).toEqual({ canApprove: true });
  });

  it('keeps Approve off while blockers remain, and says so with the first blocker as sent', () => {
    const g = approveGate(noAccount, {});
    expect(g.canApprove).toBe(false);
    expect(g.why).toContain(noAccount.blockers[0].message);
    const b = approveGate(blocked, {});
    expect(b.canApprove).toBe(false);
    expect(b.why).toContain(blocked.blockers[0].message);
  });

  it('keeps Approve off until every required adjudication has a reason', () => {
    const g = approveGate(needsAdj, {});
    expect(g.canApprove).toBe(false);
    expect(g.why).toMatch(/REC-06/);
    const spaces: Answers = { [key(needsAdj.adjudications_required[0])]: { reason: '   ', evidence: '' } };
    expect(approveGate(needsAdj, spaces).canApprove).toBe(false);
    const answered: Answers = { [key(needsAdj.adjudications_required[0])]: { reason: 'Reviewed with the study team.', evidence: '' } };
    expect(approveGate(needsAdj, answered)).toEqual({ canApprove: true });
  });

  it('keeps Approve off for a person who wrote the post, before they try', () => {
    const author = ready.manifest.creative.authors[0];
    expect(approveGate(ready, {}, author)).toEqual({ canApprove: false, why: 'You made this post, so someone else must approve it.' });
    expect(approveGate(ready, {}, 'someone-else')).toEqual({ canApprove: true });
  });

  // NRC-65/66: in one-person mode a login holding every role (acts_alone) may approve its own post.
  it('lets a person who acts alone in one-person mode approve their own post', () => {
    const author = ready.manifest.creative.authors[0];
    expect(approveGate(ready, {}, author, {}, NO_AD, true)).toEqual({ canApprove: true });
    expect(approveGate(ready, {}, author, {}, NO_AD, false).canApprove).toBe(false);
  });

  it('keeps Approve off when there is no manifest yet', () => {
    expect(approveGate(undefined, {}).canApprove).toBe(false);
  });
});

describe('adjudicationBody', () => {
  it('sends one entry per required adjudication; evidence only when written', () => {
    const answers: Answers = { [key(needsAdj.adjudications_required[0])]: { reason: ' Looked at it. ', evidence: '' } };
    expect(adjudicationBody(needsAdj, answers)).toEqual([{ validation_run_id: RUN, rule_id: 'REC-06', reason: 'Looked at it.' }]);
    answers[key(needsAdj.adjudications_required[0])].evidence = 'Ticket 12';
    expect(adjudicationBody(needsAdj, answers)[0].evidence).toBe('Ticket 12');
  });
});

describe('buildDecision', () => {
  it('binds the decision to the manifest the reviewer saw and its latest sequence', () => {
    const b = buildDecision(ready, 'APPROVE', '', {});
    expect(b).toMatchObject({
      creative_id: ready.creative_id, creative_version: 1, channel_account_id: ready.manifest.placement.channel_account_id,
      manifest_sha256: ready.manifest_sha256, decision: 'APPROVE', expected_sequence: ready.latest_sequence, adjudications: [],
    });
    expect(S.ApprovalCreate.safeParse(b).success).toBe(true);
  });

  it('sends the reason only when written, and adjudications only with Approve', () => {
    expect(buildDecision(needsAdj, 'REJECT', ' Not suitable ', {}).reason).toBe('Not suitable');
    expect(buildDecision(needsAdj, 'REJECT', 'x', {}).adjudications).toEqual([]);
    expect(buildDecision(ready, 'APPROVE', '  ', {}).reason).toBeNull();
  });
});

describe('decisionProblem', () => {
  const err = (status: number, name: keyof typeof samples) => {
    const b = (samples[name] as { body: { code: string; message: string; request_id: string; details: unknown } }).body;
    return new ApiError(status, b);
  };

  it('puts a refused reason under the reason box, in plain words, never as a notice', () => {
    const e = new ApiError(422, {
      code: 'VALIDATION_FAILED', message: 'The request has invalid fields.', request_id: 'req-1',
      details: { fields: [{ loc: ['body'], msg: 'Value error, reason of at least 10 characters is required for REQUEST_CHANGES', type: 'value_error' }] },
    });
    const p = decisionProblem(e);
    expect(p.reason).toBe('Write at least 10 characters, so the creator knows what to change.');
    expect(p.reload).toBe(false);
  });

  it('tells the reviewer the post changed and asks for a reload on a manifest mismatch', () => {
    const p = decisionProblem(err(409, 'manifest_mismatch'));
    expect(p.reload).toBe(true);
    expect(p.message).toMatch(/post changed/i);
    expect(p.message).toMatch(/Reference 0f3a5c7e/);
  });

  it('says someone else decided first on a decision conflict, and reloads', () => {
    const p = decisionProblem(err(409, 'decision_conflict'));
    expect(p.reload).toBe(true);
    expect(p.message).toMatch(/someone else decided first/i);
  });

  it('shows the not-allowed message as sent, with the missing adjudications named', () => {
    const p = decisionProblem(err(409, 'not_allowed'));
    expect(p.reload).toBe(false);
    expect(p.message).toContain('This creative version cannot be approved yet.');
    expect(p.message).toContain('REC-06');
  });

  it('says why a self-approval is refused, in plain words', () => {
    const p = decisionProblem(err(403, 'self_approval'));
    expect(p.reload).toBe(false);
    expect(p.message).toMatch(/You made this post, so someone else must approve it/);
    expect(p.message).toMatch(/Reference/);
  });

  it('falls back to the error text and request id for anything else', () => {
    const p = decisionProblem(new ApiError(503, { code: 'X', message: 'Down.', request_id: 'r-1' }));
    expect(p).toEqual({ message: 'Down. Reference r-1.', reload: false });
  });
});

/* ---------- Gap acknowledgements (Dinesh's PR 70) ---------- */

describe('gap acknowledgements', () => {
  const needsGap = S.ApprovalManifestRead.parse(samples.manifest_needs_gap_acknowledgement.body);
  const gap = needsGap.gap_acknowledgements_required[0];
  const NOTE = 'Looked at the image: the words match the approved caption.';

  it('keeps Approve off until each gap has a note of 20 characters or more', () => {
    expect(approveGate(needsGap, {}, undefined, {})).toEqual({ canApprove: false, why: 'Look at the image and write what you checked for each unclear part first (20 characters or more).' });
    expect(approveGate(needsGap, {}, undefined, { [gapKey(gap)]: 'Looks fine.' }).canApprove).toBe(false);
    expect(approveGate(needsGap, {}, undefined, { [gapKey(gap)]: NOTE })).toEqual({ canApprove: true });
  });

  it('sends one acknowledgement per gap with an approval, the note trimmed', () => {
    const b = buildDecision(needsGap, 'APPROVE', '', {}, { [gapKey(gap)]: `  ${NOTE} ` });
    expect(b.gap_acknowledgements).toEqual([{ validation_run_id: gap.validation_run_id, gap_id: gap.gap_id, note: NOTE }]);
  });

  it('never sends acknowledgements with Reject or Request changes', () => {
    expect(buildDecision(needsGap, 'REJECT', 'The words on the image are wrong.', {}, { [gapKey(gap)]: NOTE })).not.toHaveProperty('gap_acknowledgements');
  });

  it('leaves the field out when there is no gap, so an API without PR 70 accepts the request', () => {
    expect(buildDecision(ready, 'APPROVE', '', {})).not.toHaveProperty('gap_acknowledgements');
  });

  it('says which parts of the image still need a note when the API refuses the approval', () => {
    const e = new ApiError(409, {
      code: 'APPROVAL_NOT_ALLOWED', message: 'This creative version cannot be approved yet.', request_id: 'req-1',
      details: { blockers: [], missing_adjudications: [], invalid_adjudications: [], missing_gap_acknowledgements: [gap], invalid_gap_acknowledgements: [] },
    });
    expect(decisionProblem(e).message).toBe('This creative version cannot be approved yet. Still to acknowledge: the unclear words on the image. Reference req-1.');
  });
});

describe('buildDecision for several accounts (NRC-68, API #93)', () => {
  it('sends the manifest\'s accounts in its order, and never channel_account_id with them', () => {
    const two = batches.manifest_two_accounts.body as unknown as Parameters<typeof buildDecision>[0];
    const b = buildDecision({ ...two, gap_acknowledgements_required: [] }, 'APPROVE', '', {});
    expect(b.channel_account_ids).toEqual(two.manifest.placement.channel_accounts!.map((a) => a.channel_account_id));
    expect(b).not.toHaveProperty('channel_account_id');
    expect(S.ApprovalCreate.safeParse(b).success).toBe(true);
  });
});

describe('Post for ad and IRB (API #81)', () => {
  const yes = (patch: Partial<AdAnswer> = {}): AdAnswer => ({ ...NO_AD, postForAd: true, ...patch });

  it('sends nothing for No, so an API from before #81 still records the approval', () => {
    expect(adBody(NO_AD)).toEqual({});
    expect(buildDecision(ready, 'APPROVE', '', {}, {}, NO_AD)).not.toHaveProperty('post_for_ad');
  });

  it('sends post_for_ad alone when no IRB detail is filled in', () => {
    expect(adBody(yes({ reference: '   ' }))).toEqual({ post_for_ad: true });
  });

  it('sends the IRB details trimmed, with blanks as null', () => {
    expect(adBody(yes({ reference: ' IRB-0042 ', approvalDate: '2026-12-01' }))).toEqual({
      post_for_ad: true, irb: { reference: 'IRB-0042', board_name: null, approval_date: '2026-12-01', note: null },
    });
  });

  it('sends the ad answer only with Approve', () => {
    const body = buildDecision(ready, 'REQUEST_CHANGES', 'Fix the caption.', {}, {}, yes({ reference: 'IRB-0042' }));
    expect(body).not.toHaveProperty('post_for_ad');
    expect(body).not.toHaveProperty('irb');
  });

  it('holds Approve while the IRB date is after today (UTC) or a detail is too long', () => {
    const tomorrow = todayUtc(new Date(Date.now() + 86_400_000));
    expect(approveGate(ready, {}, undefined, {}, yes({ approvalDate: tomorrow }))).toEqual({
      canApprove: false, why: "The IRB approval date can't be after today (UTC). Change the date first.",
    });
    expect(approveGate(ready, {}, undefined, {}, yes({ approvalDate: todayUtc() }))).toEqual({ canApprove: true });
    expect(approveGate(ready, {}, undefined, {}, yes({ reference: 'x'.repeat(201) })).canApprove).toBe(false);
    // With No, filled-in IRB fields are not sent, so they do not hold anything.
    expect(approveGate(ready, {}, undefined, {}, { ...NO_AD, approvalDate: tomorrow })).toEqual({ canApprove: true });
  });

  it('explains a decision already recorded with other ad details, and reloads', () => {
    const e = new ApiError(409, { code: 'AD_DETAILS_CONFLICT', message: 'Recorded with other details.', request_id: 'req-2', details: { approval_id: 'a-1', recorded: { post_for_ad: false, irb: null } } });
    expect(decisionProblem(e)).toEqual({
      message: 'This approval is already recorded with other ad details, so nothing changed. The history has been loaded again: check what is on file. Reference req-2.',
      reload: true,
    });
  });

  it('explains an API from before #81 that refuses the ad fields: nothing was recorded', () => {
    const e = new ApiError(422, { code: 'VALIDATION_FAILED', message: 'The request has invalid fields.', request_id: 'req-4', details: { fields: [{ loc: ['body', 'post_for_ad'], msg: 'Extra inputs are not permitted', type: 'extra_forbidden' }] } });
    expect(decisionProblem(e)).toEqual({
      message: 'This version of the service does not take "Post for ad" yet, so nothing was recorded. Choose No for "Post for ad?" and approve again. Reference req-4.',
      reload: false,
    });
  });

  it('finds an approval whose ad answer the API did not keep', () => {
    const sent = buildDecision(ready, 'APPROVE', '', {}, {}, yes({ reference: 'IRB-0042' }));
    const kept = { post_for_ad: true, irb: { reference: 'IRB-0042', board_name: null, approval_date: null, note: null } };
    expect(adNotSaved(sent, kept)).toBe(false);
    // An older API answers without the fields; approvals.ts reads that as false and null.
    expect(adNotSaved(sent, { post_for_ad: false, irb: null })).toBe(true);
    expect(adNotSaved(sent, { post_for_ad: true, irb: null })).toBe(true);
    expect(adNotSaved(buildDecision(ready, 'APPROVE', '', {}, {}, yes()), { post_for_ad: true, irb: null })).toBe(false);
    expect(adNotSaved(buildDecision(ready, 'APPROVE', '', {}, {}, NO_AD), { post_for_ad: false, irb: null })).toBe(false);
  });

  describe('compares each IRB field with the reply (Vishnu, PR #23)', () => {
    const full = yes({ reference: 'IRB-0042', boardName: 'Central IRB', approvalDate: '2026-12-01', note: 'Approved for Facebook ads.' });
    const sent = buildDecision(ready, 'APPROVE', '', {}, {}, full);
    const all = { reference: 'IRB-0042', board_name: 'Central IRB', approval_date: '2026-12-01', note: 'Approved for Facebook ads.' };

    it('is saved when every field the reviewer filled in comes back the same', () => {
      expect(adNotSaved(sent, { post_for_ad: true, irb: all })).toBe(false);
    });

    it('is not saved when the reply keeps only some of the fields', () => {
      expect(adNotSaved(sent, { post_for_ad: true, irb: { ...all, board_name: null, note: null } })).toBe(true);
    });

    it('is not saved when a field comes back with another (older) value', () => {
      expect(adNotSaved(sent, { post_for_ad: true, irb: { ...all, reference: 'IRB-0041' } })).toBe(true);
      expect(adNotSaved(sent, { post_for_ad: true, irb: { ...all, approval_date: '2026-11-01' } })).toBe(true);
    });

    it('is not saved when IRB details come back that the reviewer did not give', () => {
      const none = buildDecision(ready, 'APPROVE', '', {}, {}, yes());
      expect(adNotSaved(none, { post_for_ad: true, irb: all })).toBe(true);
    });

    it('reads the reply the way the API stores text: NFC, line breaks as \\n, trimmed', () => {
      const typed = buildDecision(ready, 'APPROVE', '', {}, {}, yes({ reference: 'IRB-0042', note: 'Line one\r\nLine two', boardName: 'Comité central' }));
      expect(adNotSaved(typed, { post_for_ad: true, irb: { reference: 'IRB-0042', board_name: 'Comité central', approval_date: null, note: 'Line one\nLine two' } })).toBe(false);
    });
  });

  it('explains an IRB date the API found in the future', () => {
    const e = new ApiError(422, { code: 'VALIDATION_FAILED', message: 'Some fields need a fix.', request_id: 'req-3', details: { fields: [{ loc: ['body', 'irb', 'approval_date'], msg: 'must be on or before the review date', type: 'irb_date_in_future' }] } });
    expect(decisionProblem(e)).toEqual({ message: "The IRB approval date can't be after today (UTC). Change the date first. Reference req-3.", reload: false });
  });
});
