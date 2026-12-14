import { describe, expect, it } from 'vitest';
import { AnalyticsExportRead } from '@/api/analyticsExports';
import samples from '@/api/__fixtures__/analyticsExports.pr114.json';
import { ApiError } from '@/api/errors';
import { attemptFor, buttonText, coverText, exportFingerprint, failureText, sizeText, startSettled } from './exportRules';

const at = (k: 'create' | 'running' | 'ready' | 'failed') => AnalyticsExportRead.parse(samples[k].body);

describe('export wording', () => {
  it('says why a build failed, and shows a code it does not know as itself', () => {
    expect(failureText(at('failed').failure_code)).toBe('The file could not be saved.');
    expect(failureText('ATTEMPTS_EXHAUSTED')).toBe('Building the file failed several times.');
    expect(failureText('DISK_ON_FIRE')).toBe('The file was not built (DISK_ON_FIRE).');
  });

  it('writes sizes the way people read them', () => {
    expect(sizeText(at('ready').size_bytes)).toBe('47 KB');
    expect(sizeText(512)).toBe('512 bytes');
    expect(sizeText(3_500_000)).toBe('3.3 MB');
    expect(sizeText(null)).toBeNull();
  });

  it('names what an export covers, from the filters the API fixed', () => {
    expect(coverText(at('ready'), () => undefined)).toBe('2026-11-01 to 2026-11-30 (Asia/Kolkata) · All studies (2) · CSV');
    const one = AnalyticsExportRead.parse({ ...samples.ready.body, study_count: 1, filters: { ...samples.ready.body.filters, study_id: 's1' } });
    expect(coverText(one, (id) => (id === 's1' ? 'Sample study (fake)' : undefined))).toContain('Sample study (fake)');
  });

  it('puts the state on the Export button', () => {
    expect(buttonText(undefined)).toBe('Export');
    expect(buttonText(at('create'))).toBe('Export: preparing');
    expect(buttonText(at('running'))).toBe('Export: preparing');
    expect(buttonText(at('ready'))).toBe('Export: ready');
    expect(buttonText(at('failed'))).toBe('Export');
  });
});

describe('the key of an export attempt', () => {
  const q = { from_date: '2026-11-01', to_date: '2026-11-30', time_zone: 'Asia/Kolkata' };
  const fp = (over: Partial<typeof q> & { study_id?: string } = {}, tenant = 't1', user = 'u1', format: 'csv' | 'json' = 'csv') =>
    exportFingerprint(tenant, user, { ...q, ...over }, format);
  let n = 0;
  const fresh = () => `key-${++n}`;

  it('keeps the key of an unresolved attempt with the same tenant, user, filters and format', () => {
    const first = attemptFor(null, fp(), fresh);
    expect(attemptFor(first, fp(), fresh)).toBe(first);
  });

  it('gives a new key when the tenant, user, a filter or the format changes', () => {
    const first = attemptFor(null, fp(), fresh);
    for (const other of [fp({}, 't2'), fp({}, 't1', 'u2'), fp({ from_date: '2026-10-01' }), fp({ time_zone: 'UTC' }), fp({ study_id: 's1' }), fp({}, 't1', 'u1', 'json')]) {
      expect(attemptFor(first, other, fresh).key).not.toBe(first.key);
    }
  });

  it('settles on a 4xx refusal, and stays open for a lost response, 5xx or unreadable answer', () => {
    expect(startSettled(new ApiError(429))).toBe(true);
    expect(startSettled(new ApiError(422))).toBe(true);
    expect(startSettled(new ApiError(0))).toBe(false);
    expect(startSettled(new ApiError(408))).toBe(false);
    expect(startSettled(new ApiError(503))).toBe(false);
    expect(startSettled(new ApiError(202, { code: 'CONTRACT_MISMATCH' }))).toBe(false);
    expect(startSettled(new Error('boom'))).toBe(false);
  });
});
