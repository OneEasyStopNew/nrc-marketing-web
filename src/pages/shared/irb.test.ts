import { describe, expect, it } from 'vitest';
import type * as S from '@/api/schemas.gen';
import nrc7 from '@/api/__fixtures__/pr121.nrc7.json';
import { irbReasons, needsIrb, reviewIrbLines } from './irb';

const flagged = nrc7.validation_run_pass_irb_flag.body.irb_flag as S.IrbFlag;
const term = (text: string, source: S.IrbTermSource, rule_id: string | null = null): S.IrbTerm =>
  ({ text, span: { start: 0, end: text.length }, source, rule_id, rule_version: rule_id ? 1 : null });

describe('Needs IRB words (NRC-66)', () => {
  it('shows the notice only when the flag says needed; null or missing means not checked, so nothing', () => {
    expect(needsIrb(flagged)).toBe(true);
    expect(needsIrb({ needed: false, reasons: [], terms: [] })).toBe(false);
    expect(needsIrb(null)).toBe(false);
    expect(needsIrb(undefined)).toBe(false);
  });

  it('names the words found and where each came from (#121 sample: Zorvelex, rule IRB-01)', () => {
    expect(irbReasons(flagged)).toEqual(['Found "Zorvelex" (rule IRB-01).']);
  });

  it('says the sponsor and the study\'s own term in plain words, and lists the same hit once', () => {
    const flag: S.IrbFlag = { needed: true, reasons: ['TERM_FOUND'], terms: [term('Acme Pharma', 'STUDY_SPONSOR'), term('Zorvelex', 'STUDY_TERM'), term('Zorvelex', 'STUDY_TERM')] };
    expect(irbReasons(flag)).toEqual(['Found "Acme Pharma" (study sponsor), "Zorvelex" (study\'s product or lab).']);
  });

  it('says when the study asks for IRB review of every post, with or without words', () => {
    expect(irbReasons({ needed: true, reasons: ['STUDY_SETTING'], terms: [] })).toEqual(['This study asks for IRB review of every post.']);
    expect(irbReasons({ needed: true, reasons: ['STUDY_SETTING', 'TERM_FOUND'], terms: [term('Zorvelex', 'BUNDLE_RULE', 'IRB-01')] }))
      .toEqual(['Found "Zorvelex" (rule IRB-01).', 'This study asks for IRB review of every post.']);
  });

  it('on the review page, names the part of the post each line is about', () => {
    const flags: S.ReviewIrbFlag[] = [
      { input_kind: 'brief', validation_run_id: 'b', irb_flag: { needed: false, reasons: [], terms: [] } },
      { input_kind: 'text', validation_run_id: 't', irb_flag: flagged },
    ];
    expect(reviewIrbLines(true, flags)).toEqual(['Caption: Found "Zorvelex" (rule IRB-01).']);
  });

  it('on the review page, shows nothing for "no" or "not checked", and the notice without words if only irb_needed says so', () => {
    expect(reviewIrbLines(false, [])).toBeNull();
    expect(reviewIrbLines(null, [])).toBeNull();
    expect(reviewIrbLines(undefined, undefined)).toBeNull();
    expect(reviewIrbLines(true, [])).toEqual([]);
  });
});
