import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { isApiError } from './errors';
import * as S from './schemas.gen';
import { AdRunIn, AdRunPageIn, adControlsApi, adRunsApi, adSpendApi, newAdRunKey, studyAdSettingsApi } from './adRuns';
import pr96 from './__fixtures__/adRuns.pr96.json';
import runs from './__fixtures__/adRuns.nrc52.json';
import spend from './__fixtures__/adSpend.nrc54.json';

/**
 * Running a published post as a Meta ad (NRC-52), the emergency stop, a study's ad settings and
 * the ad spend of a social set (NRC-54), checked against the backend's own sample responses
 * (contracts/examples/ad_runs.json, with the sandbox ad account id made synthetic, and
 * contracts/examples/meta_ad_spend.json, unchanged).
 */

const BASE = 'https://api.test/v1/marketing';
const RUN = '3f6b2c1e-8d4a-4c7b-9e2f-1a5d6c7b8e90';
const STUDY = '7d9e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a';
const SET = '3c9f1e2a-7b4d-4c8e-9a1f-2d3e4f5a6b7c';

interface Call { url: string; method: string; headers: Record<string, string>; body: unknown }
const calls: Call[] = [];
const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => {
  const fetchStub = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, method: init?.method ?? 'GET', headers: init?.headers as Record<string, string>,
      body: init?.body ? JSON.parse(init.body as string) : undefined,
    });
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } }));
  });
  configureHttp({ fetch: fetchStub, tokens: null, tenantId: null, baseUrl: BASE });
};
beforeEach(() => { calls.length = 0; });

const paused = runs.ad_run_created_paused.body as unknown as S.AdRunRead;
const waiting = runs.ad_run_active_with_budget_change_waiting.body as unknown as S.AdRunRead;

describe('the backend samples', () => {
  it('every ad run, control and settings sample reads with the generated schema', () => {
    // These samples are from before API #96, so they lack may_be_spending and operator_action: the app reads them as optional.
    for (const k of ['ad_run_created_paused', 'ad_run_active_with_budget_change_waiting', 'ad_run_unknown_after_a_lost_answer'] as const) {
      expect(AdRunIn.safeParse(runs[k].body).success, k).toBe(true);
    }
    expect(AdRunPageIn.safeParse(runs.ad_run_page.body).success).toBe(true);
    // API #96's own samples carry both fields and read with the generated schema as it is.
    for (const k of ['ad_run_pause_unconfirmed', 'ad_run_pause_refused', 'ad_run_created_paused'] as const) {
      expect(S.AdRunRead.safeParse(pr96[k].body).success, k).toBe(true);
    }
    expect(S.AdRunEventList.safeParse(runs.ad_run_events.body).success).toBe(true);
    expect(S.AdControlsRead.safeParse(runs.ad_controls_after_emergency_stop.body).success).toBe(true);
    expect(S.StudyAdSettingsRead.safeParse(runs.study_ad_settings.body).success).toBe(true);
  });

  it('every ad spend sample reads with the generated schema', () => {
    for (const k of ['ad_spend_summary_with_a_pacing_alert', 'ad_spend_summary_stale_after_a_failed_sync', 'ad_spend_after_the_asked_for_sync', 'ad_spend_after_meta_throttled_the_sync'] as const) {
      expect(S.AdSpendSummaryRead.safeParse(spend[k].body).success, k).toBe(true);
    }
    expect(S.AdCampaignPage.safeParse(spend.ad_campaigns_page.body).success).toBe(true);
    expect(S.AdPage.safeParse(spend.ads_of_a_campaign.body).success).toBe(true);
    expect(S.AdSpendSyncRequestRead.safeParse(spend.sync_asked_for.body).success).toBe(true);
  });
});

describe('adRunsApi', () => {
  const body: S.AdRunCreate = {
    publication_id: 'b2e4c6a8-1d3f-4a5b-8c7d-9e0f1a2b3c4d',
    audience: { site_key: 'doral', radius_miles: 15, age_min: 40, age_max: 64 },
    budget_type: 'DAILY', budget_amount: 2000, start_at: '2026-12-15T14:00:00Z', end_at: '2026-12-22T14:00:00Z', campaign_code: null,
  };

  it('creates a run with an Idempotency-Key and reads it PAUSED', async () => {
    reply(201, paused);
    const key = newAdRunKey();
    const r = await adRunsApi.create(body, key);
    expect([calls[0].method, calls[0].url]).toEqual(['POST', `${BASE}/ad-runs`]);
    expect(calls[0].headers['Idempotency-Key']).toBe(key);
    expect(calls[0].body).toEqual(body);
    expect(r.state).toBe('PAUSED');
  });

  it('makes a new key for each action, in the form the API accepts', () => {
    expect(newAdRunKey()).not.toBe(newAdRunKey());
    expect(newAdRunKey()).toMatch(/^[A-Za-z0-9_-]{8,128}$/);
  });

  it('lists runs newest first with the filters and the older-page cursor', async () => {
    reply(200, runs.ad_run_page.body);
    const p = await adRunsApi.list({ state: 'ACTIVE', studyId: STUDY, before: 'cursor-1', limit: 20 });
    expect(calls[0].url).toBe(`${BASE}/ad-runs?state=ACTIVE&study_id=${STUDY}&before=cursor-1&limit=20`);
    expect(p.items.length).toBeGreaterThan(0);
  });

  it('reads one run and its audit', async () => {
    reply(200, waiting);
    expect((await adRunsApi.get(RUN)).pending_budget?.budget_amount).toBe(3000);
    expect(calls[0].url).toBe(`${BASE}/ad-runs/${RUN}`);
    reply(200, runs.ad_run_events.body);
    expect((await adRunsApi.events(RUN)).items[0].action).toBe('CREATE_REQUESTED');
    expect(calls[1].url).toBe(`${BASE}/ad-runs/${RUN}/events`);
  });

  it.each([
    ['activate', 'activate'],
    ['resume', 'resume'],
    ['retry', 'retry'],
    ['approveBudget', 'budget-change/approve'],
    ['rejectBudget', 'budget-change/reject'],
  ] as const)('%s posts with If-Match "<version>" and no body', async (fn, path) => {
    reply(200, waiting);
    await adRunsApi[fn](RUN, 9);
    expect([calls[0].method, calls[0].url]).toEqual(['POST', `${BASE}/ad-runs/${RUN}/${path}`]);
    expect(calls[0].headers['If-Match']).toBe('"9"');
    expect(calls[0].body).toBeUndefined();
  });

  it.each([['pause', 'pause'], ['reconcile', 'reconcile']] as const)('%s posts without If-Match: it never waits for a reload', async (fn, path) => {
    reply(200, paused);
    await adRunsApi[fn](RUN);
    expect([calls[0].method, calls[0].url]).toEqual(['POST', `${BASE}/ad-runs/${RUN}/${path}`]);
    expect(calls[0].headers['If-Match']).toBeUndefined();
  });

  it('asks for a budget change in cents, with If-Match', async () => {
    reply(200, waiting);
    await adRunsApi.requestBudget(RUN, 9, 3000);
    expect([calls[0].method, calls[0].url]).toEqual(['POST', `${BASE}/ad-runs/${RUN}/budget-change`]);
    expect(calls[0].headers['If-Match']).toBe('"9"');
    expect(calls[0].body).toEqual({ budget_amount: 3000 });
  });

  it('surfaces a refusal with its code and details', async () => {
    reply(409, { code: 'SPEND_CAP_EXCEEDED', message: 'The study cap would be passed.', request_id: 'req-1', details: { cap: 150000 }, retryable: false });
    const err = await adRunsApi.create(body, 'adrun_12345678').catch((e: unknown) => e);
    expect(isApiError(err) && [err.status, err.code, err.requestId]).toEqual([409, 'SPEND_CAP_EXCEEDED', 'req-1']);
  });

  it('refuses an id that would change the path', async () => {
    reply(200, paused);
    await expect(adRunsApi.get('../x')).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(0);
  });
});

describe('adControlsApi', () => {
  it('reads the mode and the stop, stops with a reason and lifts', async () => {
    reply(200, runs.ad_controls_after_emergency_stop.body);
    expect((await adControlsApi.get()).stopped).toBe(true);
    await adControlsApi.stop('Site asked us to stop');
    await adControlsApi.lift();
    expect(calls.map((c) => `${c.method} ${c.url.replace(BASE, '')}`)).toEqual(['GET /ad-controls', 'POST /ad-controls/stop', 'POST /ad-controls/lift']);
    expect(calls[1].body).toEqual({ reason: 'Site asked us to stop' });
  });
});

describe('studyAdSettingsApi', () => {
  it('reads the settings with their version', async () => {
    reply(200, runs.study_ad_settings.body, { ETag: '"2"' });
    const s = await studyAdSettingsApi.get(STUDY);
    expect(calls[0].url).toBe(`${BASE}/studies/${STUDY}/ad-settings`);
    expect([s.irb_number, s.monthly_spend_cap, s.version]).toEqual(['IRB-2026-0417', 150000, 2]);
  });

  it('writes the first settings without If-Match, and later ones with it', async () => {
    reply(200, runs.study_ad_settings.body);
    const body = { irb_number: 'IRB-2026-0417', monthly_spend_cap: 150000, currency: 'USD' };
    await studyAdSettingsApi.put(STUDY, body, null);
    await studyAdSettingsApi.put(STUDY, body, 2);
    expect(calls.map((c) => [c.method, c.headers['If-Match']])).toEqual([['PUT', undefined], ['PUT', '"2"']]);
    expect(calls[0].body).toEqual(body);
  });

  it('reads and writes a study with no IRB number (NRC-65, IRB optional)', async () => {
    reply(200, { ...runs.study_ad_settings.body, irb_number: null });
    const s = await studyAdSettingsApi.get(STUDY);
    expect(s.irb_number).toBeNull();
    reply(200, { ...runs.study_ad_settings.body, irb_number: null });
    await studyAdSettingsApi.put(STUDY, { irb_number: null, monthly_spend_cap: 150000, currency: 'USD' }, 2);
    expect(calls.at(-1)?.body).toEqual({ irb_number: null, monthly_spend_cap: 150000, currency: 'USD' });
  });
});

describe('adSpendApi', () => {
  it('reads the summary for a date range', async () => {
    reply(200, spend.ad_spend_summary_with_a_pacing_alert.body);
    const s = await adSpendApi.summary(SET, { from: '2026-11-28', to: '2026-12-04' });
    expect(calls[0].url).toBe(`${BASE}/social-sets/${SET}/ad-spend?from_date=2026-11-28&to_date=2026-12-04`);
    expect(s.totals.spend).toBe('212.35');
  });

  it('pages the campaigns and the ads of one campaign with the cursor', async () => {
    reply(200, spend.ad_campaigns_page.body);
    await adSpendApi.campaigns(SET, { from: '2026-11-28', to: '2026-12-04', cursor: 'c2', limit: 25 });
    expect(calls[0].url).toBe(`${BASE}/social-sets/${SET}/ad-campaigns?from_date=2026-11-28&to_date=2026-12-04&cursor=c2&limit=25`);
    reply(200, spend.ads_of_a_campaign.body);
    await adSpendApi.ads(SET, '120214500000000101', { from: '2026-11-28', to: '2026-12-04' });
    expect(calls[1].url).toBe(`${BASE}/social-sets/${SET}/ad-campaigns/120214500000000101/ads?from_date=2026-11-28&to_date=2026-12-04`);
  });

  it('asks for a sync and reads the 202', async () => {
    reply(202, spend.sync_asked_for.body);
    const r = await adSpendApi.sync(SET);
    expect([calls[0].method, calls[0].url]).toEqual(['POST', `${BASE}/social-sets/${SET}/ad-spend/sync`]);
    expect(r.requested_at).toBe(spend.sync_asked_for.body.requested_at);
  });
});
