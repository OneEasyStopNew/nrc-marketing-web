import { describe, expect, it } from 'vitest';
import type { AdControls, AdRun } from '@/api/adRuns';
import { ApiError } from '@/api/errors';
import type { Capability } from '@/api/session';
import runs from '@/api/__fixtures__/adRuns.nrc52.json';
import {
  actorWord, adRunProblem, budgetWords, fmtCents, fmtDecimal, runActions, runStateLook, runWindow, siteHint, stillSettling, toCents, unknownWords,
} from './adRunRules';

const paused = runs.ad_run_created_paused.body as unknown as AdRun;
const active = runs.ad_run_active_with_budget_change_waiting.body as unknown as AdRun;
const unknown = runs.ad_run_unknown_after_a_lost_answer.body as unknown as AdRun;
const live: AdControls = { ads_mode: 'live', stopped: false, reason: null, changed_by: null, changed_at: null, pause_results: [] };

const who = (me: string, caps: Capability[]) => ({ me, can: (c: Capability) => caps.includes(c) });
const publisher = who('publisher-sub-7f3a', ['publication:manage']);
const reviewer = who('reviewer-sub-2c91', ['approval:decide']);

describe('money', () => {
  it('shows cents as dollars', () => {
    expect(fmtCents(2000, 'USD')).toBe('$20.00');
    expect(fmtCents(150000, 'USD')).toBe('$1,500.00');
  });

  it('reads dollars typed by a person as cents, and refuses anything else', () => {
    expect(toCents('20')).toBe(2000);
    expect(toCents(' 20.5 ')).toBe(2050);
    expect(toCents('1,500.00')).toBe(150000);
    expect(toCents('0.07')).toBe(7);
    for (const bad of ['', 'abc', '20.555', '-5', '1e3']) expect(toCents(bad), bad).toBeNull();
  });

  it('shows the report decimals as they are, never through a float', () => {
    expect(fmtDecimal('212.35', 'USD')).toBe('$212.35');
    expect(fmtDecimal('1500.00', 'USD')).toBe('$1,500.00');
    expect(fmtDecimal('0.1', 'USD')).toBe('$0.10');
    expect(fmtDecimal('12345678.9', 'USD')).toBe('$12,345,678.90');
  });

  it('says a budget per day or in total', () => {
    expect(budgetWords('DAILY', 2000, 'USD')).toBe('$20.00 a day');
    expect(budgetWords('LIFETIME', 50000, 'USD')).toBe('$500.00 in total');
  });
});

describe('runStateLook', () => {
  it('a new run is paused and waits for a second person', () => {
    expect(runStateLook(paused)).toEqual({ label: 'Paused, waiting for activation', variant: 'waiting' });
  });

  it('says why a run that ran before is paused', () => {
    const at = { ...paused, activated_at: '2026-12-15T13:55:42Z' };
    expect(runStateLook({ ...at, pause_reason: 'MANUAL' }).label).toBe('Paused');
    expect(runStateLook({ ...at, pause_reason: 'EMERGENCY_STOP' }).label).toBe('Paused by the emergency stop');
    expect(runStateLook({ ...at, pause_reason: 'RECRUITMENT_ENDED' }).label).toBe('Paused: the study stopped recruiting');
  });

  it('marks running, failed and unknown runs', () => {
    expect(runStateLook(active)).toEqual({ label: 'Running', variant: 'done' });
    expect(runStateLook({ ...paused, state: 'FAILED' })).toEqual({ label: 'Failed', variant: 'blocked' });
    expect(runStateLook(unknown)).toEqual({ label: 'Outcome not known', variant: 'waiting' });
    expect(runStateLook({ ...paused, state: 'CREATING' })).toEqual({ label: 'Being created', variant: 'waiting' });
  });

  // NRC-55: the API marks a lost Meta answer UNKNOWN with a code saying which step was not confirmed.
  it('names the step Meta did not confirm', () => {
    const live = { ...unknown, activated_at: '2026-12-15T13:55:42Z' };
    expect(runStateLook({ ...live, state_code: 'PAUSE_UNCONFIRMED' })).toEqual({ label: 'Pause requested', variant: 'waiting' });
    expect(runStateLook({ ...live, state_code: 'ACTIVATION_UNCONFIRMED' })).toEqual({ label: 'Activation not confirmed', variant: 'waiting' });
    expect(runStateLook({ ...live, state_code: 'BUDGET_UNCONFIRMED' })).toEqual({ label: 'Budget change not confirmed', variant: 'waiting' });
    expect(runStateLook({ ...live, state_code: 'SOMETHING_NEW' }).label).toBe('Outcome not known');
  });
});

describe('unknownWords', () => {
  // Dinesh's API fix/NRC-52-unconfirmed-compensating-pause (docs/ads.md, "Web"): the API keeps retrying the pause.
  it('says a pause is requested and the ad may still spend until Meta confirms', () => {
    expect(unknownWords('PAUSE_UNCONFIRMED')).toEqual({
      title: 'Pause requested, may still be spending until Meta confirms',
      text: 'NRC keeps sending the pause until Meta confirms it, and this page updates by itself. Pause again sends it once more now.',
    });
  });

  it('explains an unconfirmed activation and budget change', () => {
    expect(unknownWords('ACTIVATION_UNCONFIRMED').title).toBe('Meta did not confirm the activation');
    expect(unknownWords('ACTIVATION_UNCONFIRMED').text).toBe('The ad may already be running. Check with Meta looks it up and never sends it twice. Pause stops it either way.');
    expect(unknownWords('BUDGET_UNCONFIRMED')).toEqual({
      title: 'Meta did not confirm the budget change',
      text: 'Meta may still be using the old budget. Check with Meta looks it up and never sends the change twice.',
    });
  });

  it('keeps the general words for a lost answer while creating, or a code it does not know', () => {
    const general = { title: "Meta's answer was lost", text: 'Check with Meta looks the ad up again and never sends it twice.' };
    expect(unknownWords('OUTCOME_UNKNOWN')).toEqual(general);
    expect(unknownWords(null)).toEqual(general);
  });
});

describe('runActions', () => {
  it('the creator cannot activate their own run; another approver can', () => {
    expect(runActions(paused, live, publisher).activate).toBe(false);
    expect(runActions(paused, live, reviewer).activate).toBe(true);
    expect(runActions(paused, live, who('publisher-sub-7f3a', ['approval:decide'])).activate).toBe(false);
  });

  // NRC-65/66: a login acting alone in one-person mode activates, resumes and approves its own.
  it('a person acting alone activates, resumes and approves a budget on their own ad', () => {
    const solo = { ...who('publisher-sub-7f3a', ['publication:manage', 'approval:decide']), actsAlone: true };
    expect(runActions(paused, live, solo).activate).toBe(true);
    expect(runActions({ ...paused, activated_at: '2026-12-15T13:55:42Z', pause_reason: 'MANUAL' as const }, live, solo).resume).toBe(true);
    expect(runActions(active, live, solo).approveBudget).toBe(true);
    expect(runActions(paused, { ...live, stopped: true }, solo).activate).toBe(false);
    expect(runActions(paused, live, { ...who('publisher-sub-7f3a', ['publication:manage']), actsAlone: true }).activate).toBe(false);
  });

  it('a run that ran before is resumed, not activated', () => {
    const was = { ...paused, activated_at: '2026-12-15T13:55:42Z', pause_reason: 'MANUAL' as const };
    expect(runActions(was, live, reviewer)).toMatchObject({ activate: false, resume: true });
  });

  it('nothing is activated, resumed or approved while the emergency stop is on', () => {
    const stopped = { ...live, stopped: true };
    expect(runActions(paused, stopped, reviewer).activate).toBe(false);
    expect(runActions(active, stopped, reviewer).approveBudget).toBe(false);
  });

  it('a running ad can be paused by a publisher or an approver', () => {
    expect(runActions(active, live, publisher).pause).toBe(true);
    expect(runActions(active, live, reviewer).pause).toBe(true);
    expect(runActions(active, live, who('x', [])).pause).toBe(false);
  });

  it('a waiting budget change is approved by someone other than who asked, and withdrawn by who asked', () => {
    expect(runActions(active, live, reviewer)).toMatchObject({ approveBudget: true, rejectBudget: true, requestBudget: false });
    expect(runActions(active, live, who('publisher-sub-7f3a', ['publication:manage', 'approval:decide']))).toMatchObject({ approveBudget: false, rejectBudget: true });
  });

  it('a publisher asks for a budget change when none is waiting', () => {
    expect(runActions({ ...active, pending_budget: null }, live, publisher).requestBudget).toBe(true);
  });

  it('FAILED offers Retry and UNKNOWN offers Reconcile, to publishers', () => {
    expect(runActions({ ...paused, state: 'FAILED', pending_operation: null }, live, publisher).retry).toBe(true);
    expect(runActions(unknown, live, publisher)).toMatchObject({ reconcile: true, retry: false, activate: false });
    expect(runActions(unknown, live, reviewer).reconcile).toBe(false);
  });

  // The API: pause is "always allowed while something may deliver"; an unknown run may.
  it('offers Pause again on an unknown run that may be delivering, not on one that never ran', () => {
    const ran = { ...unknown, activated_at: '2026-12-15T13:55:42Z', pending_operation: null };
    expect(runActions({ ...ran, state_code: 'PAUSE_UNCONFIRMED' }, live, reviewer).pause).toBe(true);
    expect(runActions({ ...ran, state_code: 'PAUSE_UNCONFIRMED' }, live, publisher)).toMatchObject({ pause: true, reconcile: true });
    expect(runActions({ ...unknown, state_code: 'ACTIVATION_UNCONFIRMED', activated_at: null }, live, reviewer).pause).toBe(true);
    expect(runActions(unknown, live, publisher).pause).toBe(false);
    expect(runActions({ ...ran, state_code: 'PAUSE_UNCONFIRMED' }, live, who('x', [])).pause).toBe(false);
  });

  // Vishnu's review of web PR #26: activation unconfirmed, then the pause unconfirmed too. The API
  // records PAUSE_UNCONFIRMED with activated_at still null; the ad may deliver and Pause is accepted.
  it('keeps Pause again after an unconfirmed activation followed by an unconfirmed pause', () => {
    const lost = { ...unknown, state_code: 'PAUSE_UNCONFIRMED', activated_at: null, pending_operation: null };
    expect(runActions(lost, live, reviewer).pause).toBe(true);
    expect(runActions(lost, live, publisher)).toMatchObject({ pause: true, reconcile: true });
    expect(runActions(lost, live, who('x', [])).pause).toBe(false);
  });

  it('a change still in flight keeps only Pause', () => {
    const busy = { ...active, pending_budget: null, pending_operation: 'BUDGET' as const };
    expect(runActions(busy, live, reviewer)).toMatchObject({ pause: true, approveBudget: false, resume: false });
    expect(runActions(busy, live, publisher).requestBudget).toBe(false);
  });

  it('with ads off nothing can be done', () => {
    const off = { ...live, ads_mode: 'off' as const };
    expect(Object.values(runActions(active, off, reviewer)).some(Boolean)).toBe(false);
  });
});

describe('words', () => {
  it('a null actor is the system', () => {
    expect(actorWord(null)).toBe('System');
    expect(actorWord('publisher-sub-7f3a')).toBe('publisher-sub-7f3a');
  });

  it('a refusal says what happened, keeps the server message and the reference', () => {
    const e = new ApiError(403, { code: 'SECOND_PERSON_REQUIRED', message: 'Someone else must activate it.', request_id: 'req-9' });
    expect(adRunProblem(e)).toEqual({ title: 'A second person must do this', text: 'Someone else must activate it.', reference: 'req-9' });
  });

  it('the monthly cap refusal says how much is committed and asked', () => {
    const e = new ApiError(409, {
      code: 'SPEND_CAP_EXCEEDED', message: 'The cap would be passed.', request_id: 'req-2',
      details: { month: '2026-12', cap: 150000, committed: 140000, requested: 20000, currency: 'USD' },
    });
    expect(adRunProblem(e).text).toBe('The cap would be passed. Cap for 2026-12: $1,500.00. Already committed: $1,400.00. This asks for $200.00.');
  });

  it('a refused site names the sites that would work', () => {
    const notInStudy = new ApiError(409, {
      code: 'AD_NOT_ALLOWED', message: "This site is not one of the study's sites.", request_id: 'req-3',
      details: { reason: 'AUDIENCE_NOT_ALLOWED', rule: 'SITE_NOT_IN_STUDY', evidence: { site_key: 'doral', site_label: 'Doral, FL', study_sites: ['Miami (Bird Road)', 'Doral'] } },
    });
    expect(adRunProblem(notInStudy).text).toBe("This site is not one of the study's sites. This study's sites: Miami (Bird Road), Doral.");
    const unknownSite = new ApiError(409, {
      code: 'AD_NOT_ALLOWED', message: 'This site has no preset; ask an admin to add it.', request_id: 'req-4',
      details: { rule: 'SITE_PRESET_UNKNOWN', evidence: { site_key: 'hialeah', known_site_keys: ['doral', 'tamarac'] } },
    });
    expect(adRunProblem(unknownSite).text).toBe('This site has no preset; ask an admin to add it. Sites set up here: doral, tamarac.');
    expect(siteHint({ rule: 'AGE_OUTSIDE_STUDY', evidence: { allowed_min: 40 } })).toBe('');
    expect(siteHint({ rule: 'SITE_PRESET_UNKNOWN', evidence: { known_site_keys: [] } })).toBe('');
  });

  it('ads off says so', () => {
    expect(adRunProblem(new ApiError(501, { code: 'NOT_IMPLEMENTED', message: 'Ads are off.', request_id: 'r' })).title).toBe('Ads are switched off here');
  });
});

describe('runWindow', () => {
  const now = new Date(2026, 11, 14, 10, 7); // 14 Dec 2026 10:07 local

  it('a start today begins at the next quarter hour, a later start at the start of that day', () => {
    expect(runWindow('2026-12-14', '2026-12-21', now)).toEqual({
      start_at: new Date(2026, 11, 14, 10, 15).toISOString(), end_at: new Date(2026, 11, 22, 0, 0).toISOString(),
    });
    expect(runWindow('2026-12-15', '2026-12-15', now)).toEqual({
      start_at: new Date(2026, 11, 15).toISOString(), end_at: new Date(2026, 11, 16).toISOString(),
    });
  });

  it('refuses a start in the past, an end before the start and a run longer than 92 days', () => {
    expect(runWindow('2026-12-13', '2026-12-20', now)).toBe('The start date has passed. Choose today or later.');
    expect(runWindow('2026-12-20', '2026-12-19', now)).toBe('The end date is before the start date.');
    expect(runWindow('2026-12-15', '2027-03-20', now)).toBe('An ad runs for 92 days at most.');
  });
});

// Dinesh's API fix/NRC-52-unconfirmed-compensating-pause: refresh until the run is PAUSED.
describe('stillSettling', () => {
  it('reads a run again while Meta has not settled a change, an unconfirmed pause included', () => {
    expect(stillSettling({ state: 'CREATING', state_code: null, pending_operation: null })).toBe(true);
    expect(stillSettling({ state: 'ACTIVE', state_code: null, pending_operation: 'BUDGET' })).toBe(true);
    expect(stillSettling({ state: 'UNKNOWN', state_code: 'PAUSE_UNCONFIRMED', pending_operation: 'PAUSE' })).toBe(true);
    // Meta refused the retried pause: the claim is gone, the pause is still not confirmed.
    expect(stillSettling({ state: 'UNKNOWN', state_code: 'PAUSE_UNCONFIRMED', pending_operation: null })).toBe(true);
  });

  it('stops once the run is settled', () => {
    expect(stillSettling({ state: 'PAUSED', state_code: null, pending_operation: null })).toBe(false);
    expect(stillSettling({ state: 'ACTIVE', state_code: null, pending_operation: null })).toBe(false);
    expect(stillSettling({ state: 'UNKNOWN', state_code: 'ACTIVATION_UNCONFIRMED', pending_operation: null })).toBe(false);
  });
});
