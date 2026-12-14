import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { isApiError } from './errors';
import { AnalyticsExportDownload, AnalyticsExportRead, analyticsExportsApi, isBuilding, newExportKey } from './analyticsExports';
import samples from './__fixtures__/analyticsExports.pr114.json';

/**
 * The export calls of NRC-46 on Dinesh's API PR #114, checked against #114's own sample exchanges
 * (contracts/examples/analytics_exports.json, copied here unchanged).
 */

const ID = samples.create.body.export_id;
interface Call { url: string; method: string; headers: Record<string, string>; body: unknown }
const calls: Call[] = [];
const reply = (status: number, body: unknown) => {
  configureHttp({
    fetch: vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, method: init?.method ?? 'GET', headers: init?.headers as Record<string, string>, body: init?.body ? JSON.parse(init.body as string) : undefined });
      return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
    }),
    tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing',
  });
};
const refusal = async (p: Promise<unknown>) => { try { await p; } catch (e) { return e; } throw new Error('expected a refusal'); };

beforeEach(() => { calls.length = 0; });

describe('analytics exports (API #114)', () => {
  it('reads every state sample and the download sample', () => {
    for (const k of ['create', 'running', 'ready', 'failed'] as const) expect(AnalyticsExportRead.safeParse(samples[k].body).success, k).toBe(true);
    expect(AnalyticsExportDownload.safeParse(samples.download.body).success).toBe(true);
    expect(isBuilding(AnalyticsExportRead.parse(samples.create.body))).toBe(true);
    expect(isBuilding(AnalyticsExportRead.parse(samples.ready.body))).toBe(false);
  });

  it('keeps a state it does not know as its text', () => {
    const e = AnalyticsExportRead.parse({ ...samples.running.body, state: 'paused' });
    expect(e.state).toBe('paused');
  });

  it('starts an export with the filters, the format and an Idempotency-Key', async () => {
    reply(202, samples.create.body);
    const key = newExportKey();
    const e = await analyticsExportsApi.start({ from_date: '2026-11-01', to_date: '2026-11-30', time_zone: 'Asia/Kolkata' }, 'csv', key);
    expect(calls[0]).toMatchObject({ method: 'POST', url: 'https://api.test/v1/marketing/analytics/exports' });
    expect(calls[0].headers['Idempotency-Key']).toBe(key);
    expect(calls[0].body).toEqual({ from_date: '2026-11-01', to_date: '2026-11-30', time_zone: 'Asia/Kolkata', study_id: null, format: 'csv' });
    expect(e.state).toBe('queued');
    expect(newExportKey()).not.toBe(key);
  });

  it('reads an export and its download link', async () => {
    reply(200, samples.ready.body);
    expect((await analyticsExportsApi.get(ID)).state).toBe('ready');
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/analytics/exports/${ID}`);
    reply(200, samples.download.body);
    const d = await analyticsExportsApi.download(ID);
    expect(calls[1].url).toBe(`https://api.test/v1/marketing/analytics/exports/${ID}/download`);
    expect(d.file_name).toBe('nrc-analytics-2026-11-01-to-2026-11-30.csv');
  });

  it('passes on the API refusals with their words: not ready, expired, too many', async () => {
    for (const [k, status] of [['not_ready', 409], ['expired', 410], ['limit', 429]] as const) {
      reply(status, samples[k].body);
      const e = await refusal(analyticsExportsApi.download(ID));
      expect(isApiError(e) && e.code, k).toBe(samples[k].body.code);
      expect(isApiError(e) && e.message, k).toBe(samples[k].body.message);
    }
  });
});
