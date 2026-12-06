import { describe, expect, it } from 'vitest';
import type { Finding, ValidationRun } from '@/api/validations';
import { applyAll, applyFix, flagsOf, locate, rangeAt, rangesIn } from './flagged';

/** Flagged words followed into the text being edited, so fixes work one at a time (NRC-22). */

// Test fixtures: only the fields these helpers read.
const finding = (start: number, end: number, replacement: string | null = '[approved wording]'): Finding =>
  ({ rule_id: 'RULE-A', severity: 'critical', explanation: 'x', text_span: { start, end }, replacement_text: replacement }) as unknown as Finding;
const run = (findings: Finding[]): ValidationRun => ({ validation_run_id: 'run-1', findings }) as unknown as ValidationRun;

const CHECKED = 'A guaranteed cure, and it is paid.';
const flags = flagsOf('caption', run([finding(2, 12), finding(13, 17), finding(29, 33)]), CHECKED);

describe('flagged words', () => {
  it('reads each finding\'s words from the checked text', () => {
    expect(flags.map((f) => f.phrase)).toEqual(['guaranteed', 'cure', 'paid']);
  });

  it('uses one fix at a time, and the others still find their words afterwards', () => {
    const once = applyFix(CHECKED, flags[0])!;
    expect(once).toBe('A [approved wording] cure, and it is paid.');
    const twice = applyFix(once, flags[2])!;
    expect(twice).toBe('A [approved wording] cure, and it is [approved wording].');
    expect(applyFix(twice, flags[1])).toBe('A [approved wording] [approved wording], and it is [approved wording].');
  });

  it('says a fix cannot be used when its words were changed by hand, or when it has no exact words', () => {
    expect(applyFix('A certain cure, and it is paid.', flags[0])).toBeNull();
    const advice = flagsOf('caption', run([finding(2, 12, null)]), CHECKED)[0];
    expect(applyFix(CHECKED, advice)).toBeNull();
  });

  it('picks the copy nearest to where the words were when they appear twice', () => {
    const second = flagsOf('caption', run([finding(15, 19)]), 'cure first and cure second')[0];
    expect(second.phrase).toBe('cure');
    expect(locate('cure first and cure second', second)).toEqual({ start: 15, end: 19 });
  });

  it('counts positions in code points, so emoji before the words do not shift them', () => {
    const text = '😀 guaranteed';
    expect(flagsOf('caption', run([finding(2, 12)]), text)[0].phrase).toBe('guaranteed');
  });

  it('marks the places in order, follows typing, and drops a mark once its words are gone', () => {
    const typed = 'New start. A guaranteed cure, and it is free.';
    expect(rangesIn(typed, flags).map((r) => typed.slice(r.start, r.end))).toEqual(['guaranteed', 'cure']);
  });
});

describe('fixing in place', () => {
  const ranges = rangesIn(CHECKED, flags);

  it('finds the flagged words a click landed in, edges included', () => {
    expect(rangeAt(ranges, 2)?.flag.phrase).toBe('guaranteed');
    expect(rangeAt(ranges, 7)?.flag.phrase).toBe('guaranteed');
    expect(rangeAt(ranges, 12)?.flag.phrase).toBe('guaranteed');
    expect(rangeAt(ranges, 15)?.flag.phrase).toBe('cure');
    expect(rangeAt(ranges, 0)).toBeUndefined();
    expect(rangeAt(ranges, 20)).toBeUndefined();
  });

  it('uses every suggestion that has exact words, and leaves advice and changed words alone', () => {
    const advice = flagsOf('caption', run([finding(13, 17, null)]), CHECKED);
    const mixed = [flags[0], ...advice, flags[2]];
    expect(applyAll(CHECKED, mixed)).toEqual({ text: 'A [approved wording] cure, and it is [approved wording].', used: [flags[0].key, flags[2].key] });
    expect(applyAll('Nothing flagged here.', flags)).toEqual({ text: 'Nothing flagged here.', used: [] });
  });
});
