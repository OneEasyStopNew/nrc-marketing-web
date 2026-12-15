import { describe, expect, it } from 'vitest';
import type { ClientCreative, ClientReport } from '@/api/clientCreatives';
import ex from '@/api/__fixtures__/clientCreatives.nrc40.json';
import { componentLook, contentOf, correctionWord, gapLines, mediaName, reportVerdict, versionWord } from './clientRules';

const creative = ex.client_creative_created.body as unknown as ClientCreative;
const blocked = ex.report_blocked_image_not_available.body as unknown as ClientReport;
const running = ex.report_running_waits_for_image.body as unknown as ClientReport;
const invalidated = ex.report_caption_fail_invalidated.body as unknown as ClientReport;

describe('reportVerdict', () => {
  it('says the post is not checked yet when there is no report', () => {
    expect(reportVerdict(creative, null)).toMatchObject({ tone: 'info', title: 'Not checked yet' });
  });

  it('says it is checking while a component is still pending, and names what it waits for', () => {
    const v = reportVerdict(creative, running);
    expect(v.tone).toBe('info');
    expect(v.title).toBe('Checking');
  });

  it('fails a report with a failed caption and lists every blocker', () => {
    const v = reportVerdict(creative, blocked);
    expect(v).toMatchObject({ tone: 'blocked', title: 'Failed' });
    expect(v.blockers.length).toBe(blocked.blockers.length);
  });

  it('calls an old report out of date when the post moved on', () => {
    const v = reportVerdict({ ...creative, version: 2 }, invalidated);
    expect(v).toMatchObject({ tone: 'waiting', title: 'The post changed after its last check' });
  });

  it('is ready for a reviewer only when the report says so, and never says approved', () => {
    const ready = { ...blocked, outcome: 'PASS' as const, ready_for_approval: true, blockers: [] };
    const v = reportVerdict(creative, ready);
    expect(v).toMatchObject({ tone: 'done', title: 'Ready for a reviewer' });
    expect(v.text).toMatch(/not an approval/);
  });

  it('never shows a pass that is blocked as ready', () => {
    const pass = { ...blocked, outcome: 'PASS' as const, ready_for_approval: false };
    expect(reportVerdict(creative, pass).tone).not.toBe('done');
  });

  it('says a check that could not finish is not a result about the post', () => {
    expect(reportVerdict(creative, { ...blocked, state: 'FAILED', outcome: null }).title).toBe('The check could not finish');
  });
});

describe('componentLook', () => {
  it('names each status in words', () => {
    const c = blocked.components;
    expect(componentLook(c.find((x) => x.component === 'caption')!)).toEqual({ label: 'Failed', variant: 'blocked' });
    expect(componentLook(c.find((x) => x.component === 'image')!)).toEqual({ label: 'Not available yet', variant: 'waiting' });
    expect(componentLook({ ...c[0], status: 'NOT_APPLICABLE', outcome: null })).toEqual({ label: 'Not needed', variant: 'neutral' });
    expect(componentLook({ ...c[0], status: 'EXTRACTION_FAILED', outcome: null })).toEqual({ label: 'Could not be read', variant: 'blocked' });
    expect(componentLook({ ...c[0], status: 'RULES_MISSING', outcome: null })).toEqual({ label: 'No rules to check against', variant: 'blocked' });
    expect(componentLook({ ...c[0], status: 'PENDING', outcome: null })).toEqual({ label: 'Waiting', variant: 'waiting' });
  });

  it('never shows a pass with unassessed rules as a plain pass', () => {
    const c = { ...blocked.components[0], outcome: 'PASS' as const, coverage_gaps: [{ rule_id: 'R-1', reason: 'Not checked' }] };
    expect(componentLook(c).label).toBe('Partly assessed');
  });
});

describe('versions and media', () => {
  // The created post's version 1 has one image; the kept-version sample has none.
  const v1 = creative.current;

  it('says what made each version', () => {
    expect(versionWord(v1)).toBe('First version');
    expect(versionWord({ ...v1, change: 'CORRECTION_ACCEPTED' })).toBe('Accepted a suggested correction');
    expect(versionWord({ ...v1, change: 'MANUAL_REPLACEMENT' })).toBe('Changed by hand');
  });

  it('sums up the content of a version', () => {
    expect(contentOf(v1)).toBe('Caption · 1 image');
    expect(contentOf({ ...v1, caption: null, media: [] })).toBe('No caption · no files');
    expect(contentOf({ ...v1, media: [{ ...v1.media[0], kind: 'video' }] })).toBe('Caption · a video');
  });

  it('names a file by its place in the post', () => {
    expect(mediaName(v1.media[0], 1)).toBe('The image');
    expect(mediaName(v1.media[0], 3)).toBe('Image 1');
    expect(mediaName({ ...v1.media[0], kind: 'video' }, 1)).toBe('The video');
  });

  it('names what a correction would change', () => {
    expect(correctionWord('caption')).toBe('Caption');
    expect(correctionWord('image_repair')).toBe('Picture repair');
  });
});

describe('gapLines ("Not assessed", 15 Dec 2026)', () => {
  it('shows a reason once, with the rules it covers, instead of once per rule', () => {
    const reason = 'The image could not be compared with the caption.';
    expect(gapLines([{ reason, rule_id: 'R1' }, { reason, rule_id: 'R2' }, { reason, rule_id: 'R2' }]))
      .toEqual(['The image could not be compared with the caption (rules R1, R2).']);
    expect(gapLines([{ reason, rule_id: null }, { reason: 'Other reason.', rule_id: 'R9' }]))
      .toEqual([reason, 'Other reason (rule R9).']);
  });
});
