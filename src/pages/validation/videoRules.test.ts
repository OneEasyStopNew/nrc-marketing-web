import { describe, expect, it } from 'vitest';
import type { Finding, VideoCoverage } from '@/api/validations';
import { checkableVideos, clock, framesText, gapsOf, spanText, splitByTime } from './videoRules';

const finding = (rule: string, video?: Finding['video']): Finding => ({
  rule_id: rule, rule_version: 1, severity: 'critical', explanation: rule, source: { source_id: 's', clause: 'c', excerpt: null },
  text_span: null, image_region: null, region_source: null, offending_excerpt: null, suggested_correction: null, needs_human_decision: false,
  ...(video ? { video } : {}),
});

describe('video words', () => {
  it('writes moments as m:ss and a stretch as a span', () => {
    expect(clock(4200)).toBe('0:04');
    expect(clock(65_900)).toBe('1:05');
    expect(spanText({ start_ms: 4200, end_ms: 6100 })).toBe('0:04–0:06');
    expect(spanText({ start_ms: 4200, end_ms: 4900 })).toBe('0:04');
  });
  it('orders findings by time and lists those without one apart, never at 0:00', () => {
    const late = finding('LATE', { start_ms: 9000, end_ms: 9500, source: 'OVERLAY', frame_ms: [9000] });
    const early = finding('EARLY', { start_ms: 1000, end_ms: 2000, source: 'AUDIO', frame_ms: [1000] });
    const none = finding('NONE');
    const { timed, untimed } = splitByTime([late, none, early]);
    expect(timed.map((t) => t.finding.rule_id)).toEqual(['EARLY', 'LATE']);
    expect(untimed.map((f) => f.rule_id)).toEqual(['NONE']);
  });
  it('says how frames were sampled and what was not read', () => {
    const frames: VideoCoverage['frames'] = { interval_ms: 1000, sampled: 31, skipped: 0, covered_ms: 31_000, ocr_read: 29, ocr_failed: 2 };
    expect(framesText(frames)).toBe('31 frames, one every 1 s · text read on 29 · unreadable on 2');
  });
  it('lists the stretches nobody looked at', () => {
    const c = { unexamined_spans: [{ start_ms: 30_000, end_ms: 32_000 }], unreadable_spans: [{ start_ms: 5000, end_ms: 6000 }] } as VideoCoverage;
    expect(gapsOf(c).map((g) => `${g.label} ${spanText(g.span)}`)).toEqual(['Not examined 0:30–0:32', 'Text could not be read 0:05–0:06']);
  });
  it("offers only videos of the draft's study still in the library", () => {
    const m = (id: string, kind: 'image' | 'video', study: string, archived = false) => ({ asset_id: id, kind, study_id: study, archived }) as never;
    expect(checkableVideos([m('a', 'video', 's1'), m('b', 'image', 's1'), m('c', 'video', 's2'), m('d', 'video', 's1', true)], 's1').map((x: { asset_id: string }) => x.asset_id)).toEqual(['a']);
  });
});
