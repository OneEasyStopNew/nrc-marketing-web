import { describe, expect, it, vi } from 'vitest';
import { adRunsApi, studyAdSettingsApi } from './adRuns';
import { configureHttp } from './http';
import samples from './__fixtures__/adRuns.pr86.json';

/** The apply link and ad results against Dinesh's API PR #86 (NRC-63): its own sample answers, copied unchanged. */
const sent: { url: string; body: unknown }[] = [];
const answer = (body: unknown, status = 200) => {
  sent.length = 0;
  configureHttp({
    fetch: vi.fn((url: string, init?: RequestInit) => {
      sent.push({ url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
      return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ETag: '"2"' } }));
    }) as unknown as typeof fetch,
    tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing',
  });
};

describe('apply link and ad results on API PR #86', () => {
  it('reads a link ad with its apply page and campaign code', async () => {
    answer(samples.ad_run_link_ad);
    const r = await adRunsApi.get('3f6b2c1e-8d4a-4c7b-9e2f-1a5d6c7b8e90');
    expect(r.apply_url).toBe('https://apply.example.org/studies/synthetic-0417');
    expect(r.campaign_code).toBe('nrc-3f6b2c1e8d4a');
    expect(r.objective).toBe('OUTCOME_TRAFFIC');
  });

  it("reads an ad's results, spend as a decimal string and leads not known yet", async () => {
    answer(samples.ad_run_results);
    const x = await adRunsApi.results('3f6b2c1e-8d4a-4c7b-9e2f-1a5d6c7b8e90');
    expect(sent[0].url).toBe('https://api.test/v1/marketing/ad-runs/3f6b2c1e-8d4a-4c7b-9e2f-1a5d6c7b8e90/results');
    expect(x).toMatchObject({ spend: '10.35', impressions: 2200, clicks: 31, days_synced: 2, leads: null });
  });

  it('keeps reading results when leads later become a number, or something unexpected', async () => {
    answer({ ...samples.ad_run_results, leads: 4 });
    await expect(adRunsApi.results('r-1')).resolves.toMatchObject({ leads: 4 });
    answer({ ...samples.ad_run_results, leads: 'soon' });
    await expect(adRunsApi.results('r-1')).resolves.toMatchObject({ leads: null });
  });

  it("reads a study's apply page, and an API before #86 as no apply page", async () => {
    answer(samples.study_ad_settings);
    await expect(studyAdSettingsApi.get('7d9e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a')).resolves.toMatchObject({ apply_url: 'https://apply.example.org/studies/synthetic-0417' });
    const { apply_url: _gone, ...before } = samples.study_ad_settings;
    answer(before);
    await expect(studyAdSettingsApi.get('7d9e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a')).resolves.toMatchObject({ apply_url: null });
  });

  it('sends the apply page with the settings as the sample request does', async () => {
    answer(samples.study_ad_settings);
    await studyAdSettingsApi.put('7d9e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a', {
      irb_number: 'IRB-2026-0417', monthly_spend_cap: 150000, currency: 'USD', apply_url: 'https://apply.example.org/studies/synthetic-0417',
    }, 1);
    expect(sent[0].body).toEqual({ irb_number: 'IRB-2026-0417', monthly_spend_cap: 150000, currency: 'USD', apply_url: 'https://apply.example.org/studies/synthetic-0417' });
  });
});
