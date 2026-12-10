import { describe, expect, it, vi } from 'vitest';
import { adRunsApi, adSpendApi } from './adRuns';
import { configureHttp } from './http';
import older from './__fixtures__/adSpend.nrc54.json';
import olderRun from './__fixtures__/adRuns.pr86.json';
import runs from './__fixtures__/adRuns.nrc54-recruitment.json';
import spend from './__fixtures__/adSpend.nrc54-recruitment.json';

/**
 * NRC-54 recruitment figures (Dinesh's API branch feature/NRC-54-recruitment-results): his own
 * sample answers, copied unchanged. For 15 Dec the API answers NOT_REPORTED; an API before the
 * branch sends no recruitment object at all, and the page must still load.
 */
const answer = (body: unknown) => {
  configureHttp({
    fetch: vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }))),
    tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing',
  });
};
const week = { from: '2026-11-28', to: '2026-12-04' };

describe('recruitment figures on the spend summary', () => {
  it('reads NOT_REPORTED with every count empty, never 0', async () => {
    answer(spend.ad_spend_summary_stale_after_a_failed_sync.body);
    const s = await adSpendApi.summary('set-1', week);
    expect(s.recruitment).toMatchObject({ status: 'NOT_REPORTED', enrolled: null });
  });

  it('reads REPORTED with the enrolled count', async () => {
    answer(spend.ad_spend_summary_with_a_pacing_alert.body);
    const s = await adSpendApi.summary('set-1', week);
    expect(s.recruitment).toMatchObject({ status: 'REPORTED', enrolled: 5 });
  });

  it('still loads from an API without the recruitment object', async () => {
    answer(older.ad_spend_summary_with_a_pacing_alert.body);
    const s = await adSpendApi.summary('set-1', week);
    expect(s.recruitment).toBeUndefined();
    expect(s.totals.spend).toBeDefined();
  });

  it('treats a recruitment object it cannot read as missing instead of failing the page', async () => {
    answer({ ...spend.ad_spend_summary_with_a_pacing_alert.body, recruitment: { status: 'SOMETHING_NEW' } });
    const s = await adSpendApi.summary('set-1', week);
    expect(s.recruitment).toBeUndefined();
  });
});

describe('recruitment figures on a run', () => {
  it('reads the run results with their recruitment figures', async () => {
    answer(runs.ad_run_results.body);
    const r = await adRunsApi.results('run-1');
    expect(r.recruitment).toMatchObject({ status: 'REPORTED' });
  });

  it('still loads run results from an API without them (API PR #86)', async () => {
    answer(olderRun.ad_run_results);
    const r = await adRunsApi.results('run-1');
    expect(r.recruitment).toBeUndefined();
  });
});
