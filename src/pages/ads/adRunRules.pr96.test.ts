import { describe, expect, it } from 'vitest';
import { AdRunIn, type AdControls, type AdRun } from '@/api/adRuns';
import { ApiError } from '@/api/errors';
import type { Capability } from '@/api/session';
import older from '@/api/__fixtures__/adRuns.nrc52.json';
import pr96 from '@/api/__fixtures__/adRuns.pr96.json';
import { adRunProblem, runActions, runStateLook, stillSettling, unknownNotice } from './adRunRules';

/**
 * Vishnu's review of web PR #26 against Dinesh's API PR #96 (fix/NRC-52-unconfirmed-compensating-pause):
 * a stop Meta refused for good is UNKNOWN / PAUSE_REFUSED with may_be_spending and operator_action.
 * The samples are the API's own (contracts/examples/ad_runs.json on that branch), copied as they are.
 */

const refused = AdRunIn.parse(pr96.ad_run_pause_refused.body);
const unconfirmed = AdRunIn.parse(pr96.ad_run_pause_unconfirmed.body);
const live: AdControls = { ads_mode: 'live', stopped: false, reason: null, changed_by: null, changed_at: null, pause_results: [] };
const who = (me: string, caps: Capability[]) => ({ me, can: (c: Capability) => caps.includes(c) });
const publisher = who('someone-else', ['publication:manage']);
const reviewer = who('reviewer-sub-2c91', ['approval:decide']);
/** The same run as an API before #96 sends it: no may_be_spending, no operator_action. */
const beforePr96 = (r: AdRun): AdRun => { const { may_be_spending: _m, operator_action: _o, ...rest } = r; return rest; };

describe('reading ad runs', () => {
  it('reads the #96 answers, and the older answers without the two new fields', () => {
    expect(refused).toMatchObject({ state: 'UNKNOWN', state_code: 'PAUSE_REFUSED', may_be_spending: true, operator_action: 'PAUSE_IN_ADS_MANAGER', activated_at: null });
    const old = AdRunIn.parse(older.ad_run_unknown_after_a_lost_answer.body);
    expect(old.may_be_spending).toBeUndefined();
    expect(old.operator_action).toBeUndefined();
  });
});

describe('Pause on a stop Meta refused', () => {
  it('stays offered after an unconfirmed first activation (activated_at is null)', () => {
    expect(runActions(refused, live, reviewer).pause).toBe(true);
    expect(runActions(refused, live, publisher)).toMatchObject({ pause: true, reconcile: true });
    expect(runActions(refused, live, who('x', [])).pause).toBe(false);
  });

  it('follows the API signal when it is sent', () => {
    expect(runActions({ ...refused, may_be_spending: false }, live, reviewer).pause).toBe(false);
    expect(runActions({ ...unconfirmed, may_be_spending: true }, live, reviewer).pause).toBe(true);
  });

  it('with an API before #96, still offers Pause on PAUSE_REFUSED with activated_at null', () => {
    expect(runActions(beforePr96(refused), live, reviewer).pause).toBe(true);
    expect(runActions(beforePr96(unconfirmed), live, reviewer).pause).toBe(true);
  });

  it('is not read again by itself: the worker stopped retrying, unlike an unconfirmed stop', () => {
    expect(stillSettling(refused)).toBe(false);
    expect(stillSettling(unconfirmed)).toBe(true);
  });
});

describe('what the page says', () => {
  it('names the refused pause and gives the operator action, with the API message as it is', () => {
    expect(runStateLook(refused)).toEqual({ label: 'Pause refused', variant: 'blocked' });
    expect(unknownNotice(refused)).toEqual({
      tone: 'blocked',
      title: 'Pause this ad in Meta Ads Manager, then press Pause again',
      text: refused.state_message,
    });
  });

  it('still gives the action when the API sends no message', () => {
    expect(unknownNotice({ ...refused, state_message: null })).toEqual({
      tone: 'blocked',
      title: 'Pause this ad in Meta Ads Manager, then press Pause again',
      text: 'Meta refused the pause, so the ad may still be spending. NRC does not retry it by itself.',
    });
  });

  it('with an API before #96, still says the pause was refused and the ad may be spending', () => {
    expect(unknownNotice(beforePr96(refused))).toMatchObject({ tone: 'blocked', title: 'Meta refused the pause, the ad may still be spending' });
  });

  it('an unknown run the API says may be spending, under a code it does not name, is labelled so', () => {
    expect(runStateLook({ ...refused, state_code: 'SOMETHING_NEW' }).label).toBe('May still be spending');
    expect(runStateLook({ ...refused, state_code: 'SOMETHING_NEW', may_be_spending: false }).label).toBe('Outcome not known');
  });

  it('after a successful Pause again the run reads as paused, with nothing left to do', () => {
    const done: AdRun = { ...refused, state: 'PAUSED', state_code: null, state_message: null, may_be_spending: false, operator_action: null, pause_reason: 'MANUAL' };
    expect(runStateLook(done).label).toBe('Paused');
    expect(runActions(done, live, reviewer).pause).toBe(false);
  });

  it('Activate refused because of a stop says which, and that nothing was activated', () => {
    const refusal = (code: string) => new ApiError(409, { code: 'AD_RUN_STATE_CONFLICT', message: 'This ad cannot be activated now.', details: { state_code: code } });
    expect(adRunProblem(refusal('PAUSE_REFUSED'))).toMatchObject({ title: 'Meta refused the last pause', text: 'This ad cannot be activated now. Nothing was activated.' });
    expect(adRunProblem(refusal('PAUSE_UNCONFIRMED'))).toMatchObject({ title: 'Meta has not confirmed the last pause', text: 'This ad cannot be activated now. Nothing was activated.' });
  });
});
