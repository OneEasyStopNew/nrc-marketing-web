import { describe, expect, it } from 'vitest';
import { AVAILABILITY, recruitmentWindow } from './studyRules';

describe('AVAILABILITY', () => {
  it('says in words whether a study takes new drafts, with a colour that is never the only sign', () => {
    expect(AVAILABILITY.recruiting).toEqual({ word: 'Recruiting', variant: 'done', takesDrafts: true });
    expect(AVAILABILITY.not_yet_recruiting.takesDrafts).toBe(true);
    expect(AVAILABILITY.recruitment_ended.takesDrafts).toBe(false);
    expect(AVAILABILITY.closed.word).toBe('Closed');
    expect(AVAILABILITY.no_approved_snapshot.word).toBe('No approved facts yet');
  });
});

describe('recruitmentWindow', () => {
  const fmt = (iso: string) => iso.slice(0, 10);
  it('names both ends when the source gave them', () => {
    expect(recruitmentWindow('2026-11-01T00:00:00Z', '2027-02-01T00:00:00Z', fmt)).toBe('2026-11-01 to 2027-02-01');
  });
  it('says what is not known instead of guessing a date', () => {
    expect(recruitmentWindow(null, '2027-02-01T00:00:00Z', fmt)).toBe('Start not given, ends 2027-02-01');
    expect(recruitmentWindow('2026-11-01T00:00:00Z', null, fmt)).toBe('From 2026-11-01, no end date given');
    expect(recruitmentWindow(null, null, fmt)).toBe('No dates given');
  });
});
