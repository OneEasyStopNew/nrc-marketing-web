import { describe, expect, it } from 'vitest';
import { defaultWindow, durationText, postFigure, rateText, sourceText, spendParts, totalText } from './analyticsRules';

describe('defaultWindow', () => {
  it('is the last 30 days, today included, in the viewer\'s own days', () => {
    expect(defaultWindow(new Date('2026-12-08T10:00:00Z'), 'UTC')).toEqual({ from_date: '2026-11-09', to_date: '2026-12-08' });
  });
  it('takes "today" from the viewer\'s time zone, not UTC', () => {
    // 20:00 UTC on 8 Dec is already 9 Dec in Kolkata.
    expect(defaultWindow(new Date('2026-12-08T20:00:00Z'), 'Asia/Kolkata').to_date).toBe('2026-12-09');
  });
});

describe('rateText', () => {
  it('writes a share as a whole percent', () => expect(rateText(0.667)).toBe('67%'));
  it('says "Not available" when nothing finished, never 0%', () => expect(rateText(null)).toBe('Not available'));
});

describe('durationText', () => {
  it('uses seconds under a minute', () => expect(durationText(12_400)).toBe('12 s'));
  it('uses minutes and seconds above', () => expect(durationText(95_000)).toBe('1 min 35 s'));
  it('says "Not available" with no finished job', () => expect(durationText(null)).toBe('Not available'));
});

describe('sourceText', () => {
  it('says how current a live source is and what can still change', () => {
    expect(sourceText({ status: 'live', source: 'jobs', as_of: '2026-12-08T10:00:00Z', latest_record_at: null, unsettled_records: 2, complete: false }, (iso) => iso.slice(0, 10)))
      .toBe('Image jobs: read 2026-12-08. 2 still running, so these figures can change.');
  });
  it('says a closed, settled window will not change', () => {
    expect(sourceText({ status: 'live', source: 'validation_runs', as_of: '2026-12-08T10:00:00Z', latest_record_at: null, unsettled_records: 0, complete: true }, (iso) => iso.slice(0, 10)))
      .toBe('Validation checks: read 2026-12-08. Final for these dates.');
  });
  it('gives the API\'s reason when a source is unavailable', () => {
    expect(sourceText({ status: 'unavailable', source: 'publications', reason: 'DEPENDENCY_NOT_BUILT', message: 'Publishing is not built yet.', depends_on: ['NRC-31'] }, String))
      .toBe('Publications: not available. Publishing is not built yet.');
  });
});

describe('spendParts', () => {
  it('keeps the provider-stated cost and the estimate apart', () => {
    const p = spendParts({ provider_reported_usd: '0.094000', estimate_only_usd: '0.040000', reserved_usd: '0.000000' });
    expect(p).toEqual({ stated: '$0.094', estimate: '$0.04', reserved: null });
  });
  it('shows money still reserved only when there is some', () => {
    expect(spendParts({ provider_reported_usd: '0.000000', estimate_only_usd: '0.000000', reserved_usd: '0.120000' }).reserved).toBe('$0.12');
  });
});

describe('engagement figures (API PR #101)', () => {
  it('writes a missing figure as Not available with its reason, never 0', () => {
    expect(postFigure({ value: null, unit: 'count', reason: 'DATA_DELAYED' })).toEqual({ text: 'Not available', note: 'The network has not reported it yet' });
    expect(postFigure({ value: null, unit: 'count', reason: 'SOMETHING_NEW' })).toEqual({ text: 'Not available', note: 'Not available' });
    expect(postFigure({ value: 0, unit: 'count', reason: null })).toEqual({ text: '0' });
    expect(postFigure({ value: 3120, unit: 'count', reason: null })).toEqual({ text: '3,120' });
    expect(postFigure({ value: 95000, unit: 'milliseconds', reason: null })).toEqual({ text: '1 min 35 s' });
  });

  it('never adds up reach, and says when no post reported a figure', () => {
    expect(totalText({ additive: false, total: null, unit: 'count', posts_reporting: 2, posts_unavailable: 0 }).text).toBe('Not added up');
    expect(totalText({ additive: true, total: null, unit: 'count', posts_reporting: 0, posts_unavailable: 2 })).toEqual({ text: 'Not available', note: 'No post reported it' });
    expect(totalText({ additive: true, total: 2800, unit: 'count', posts_reporting: 2, posts_unavailable: 1 })).toEqual({ text: '2,800', note: 'From 2 posts; 1 without it' });
  });
});
