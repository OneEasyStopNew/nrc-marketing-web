import { describe, expect, it } from 'vitest';
import { AnalyticsExportRead } from '@/api/analyticsExports';
import samples from '@/api/__fixtures__/analyticsExports.pr114.json';
import { buttonText, coverText, failureText, sizeText } from './exportRules';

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
