// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import { AnalyticsExportDownload, AnalyticsExportRead } from '@/api/analyticsExports';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';
import { resetMockExports } from './analyticsExports';

/** The fake exports must answer like Dinesh's API PR #114 (docs/analytics.md, "Exports"). */

const data = await loadMockData();
const withData = describe.skipIf(!data?.STUDIES);

const tokens: Record<string, string> = {};
let n = 0;
const call = async (as: string, method: string, path: string, body?: unknown, key?: string) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' };
  if (body !== undefined) { headers['Content-Type'] = 'application/json'; headers['Idempotency-Key'] = key ?? `export_test_${++n}_0000`; }
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const NOV = { from_date: '2026-11-01', to_date: '2026-11-30', time_zone: 'Asia/Kolkata', study_id: null };
const decode = (url: string) => decodeURIComponent(url.slice(url.indexOf(',') + 1));

beforeEach(() => resetMockExports());

withData('fake analytics exports', () => {
  it('builds a CSV in the background: queued, running, ready, then a download link', async () => {
    const made = await call('admin', 'POST', '/analytics/exports', { ...NOV, format: 'csv' });
    expect(made.status).toBe(202);
    const e = AnalyticsExportRead.parse(made.body);
    expect(e.state).toBe('queued');
    expect((await call('admin', 'GET', `/analytics/exports/${e.export_id}/download`)).body).toMatchObject({ code: 'ANALYTICS_EXPORT_NOT_READY', details: { state: 'queued' } });
    expect(AnalyticsExportRead.parse((await call('admin', 'GET', `/analytics/exports/${e.export_id}`)).body).state).toBe('running');
    const ready = AnalyticsExportRead.parse((await call('admin', 'GET', `/analytics/exports/${e.export_id}`)).body);
    expect(ready.state).toBe('ready');
    expect(ready.size_bytes).toBeGreaterThan(0);
    const d = AnalyticsExportDownload.parse((await call('admin', 'GET', `/analytics/exports/${e.export_id}/download`)).body);
    expect(d.file_name).toBe('nrc-analytics-2026-11-01-to-2026-11-30.csv');
    const csv = decode(d.download_url).split('\r\n');
    expect(csv[0]).toBe('report,section,item,metric,value');
    expect(csv.some((r) => r.startsWith('generation,'))).toBe(true);
    expect(csv.some((r) => r.startsWith('social,'))).toBe(true);
  });

  it('builds JSON with all three reports', async () => {
    const e = AnalyticsExportRead.parse((await call('admin', 'POST', '/analytics/exports', { ...NOV, format: 'json' })).body);
    await call('admin', 'GET', `/analytics/exports/${e.export_id}`);
    await call('admin', 'GET', `/analytics/exports/${e.export_id}`);
    const d = AnalyticsExportDownload.parse((await call('admin', 'GET', `/analytics/exports/${e.export_id}/download`)).body);
    expect(Object.keys(JSON.parse(decode(d.download_url)) as object)).toEqual(['export', 'generation', 'validation', 'social']);
  });

  it('answers a repeated Idempotency-Key with the same export', async () => {
    const a = await call('admin', 'POST', '/analytics/exports', { ...NOV, format: 'csv' }, 'export_same_key_01');
    const b = await call('admin', 'POST', '/analytics/exports', { ...NOV, format: 'csv' }, 'export_same_key_01');
    expect(b.body.export_id).toBe(a.body.export_id);
  });

  it('allows at most 3 being built at once', async () => {
    for (let i = 0; i < 3; i += 1) expect((await call('admin', 'POST', '/analytics/exports', { ...NOV, format: 'csv' })).status).toBe(202);
    const fourth = await call('admin', 'POST', '/analytics/exports', { ...NOV, format: 'csv' });
    expect(fourth.status).toBe(429);
    expect(fourth.body).toMatchObject({ code: 'ANALYTICS_EXPORT_LIMIT_REACHED', retryable: true });
  });

  it('shows an export only to the person who asked, and refuses a creator', async () => {
    const e = AnalyticsExportRead.parse((await call('admin', 'POST', '/analytics/exports', { ...NOV, format: 'csv' })).body);
    expect((await call('publisher', 'GET', `/analytics/exports/${e.export_id}`)).status).toBe(404);
    expect((await call('creator', 'POST', '/analytics/exports', { ...NOV, format: 'csv' })).status).toBe(403);
  });

  it('leaves spend out of the file for a role without spend:read', async () => {
    const e = AnalyticsExportRead.parse((await call('publisher', 'POST', '/analytics/exports', { ...NOV, format: 'csv' })).body);
    expect(e.includes_spend).toBe(false);
  });
});
