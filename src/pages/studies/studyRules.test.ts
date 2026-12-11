import { describe, expect, it } from 'vitest';
import { AVAILABILITY, changedBy, recruitmentWindow, sitesText } from './studyRules';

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

describe('sitesText', () => {
  it('shows the first two sites and how many more', () => {
    expect(sitesText([])).toBe('None given');
    expect(sitesText(['sim-a'])).toBe('sim-a');
    expect(sitesText(['sim-a', 'sim-b', 'sim-c', 'sim-d'])).toBe('sim-a, sim-b and 2 more');
  });
});

describe('changedBy', () => {
  const names = new Map([['sim-creator', 'Sim Creator']]);
  it('says Imported when nobody is recorded, You for the viewer, a name when known, else the id', () => {
    expect(changedBy(undefined, names, 'sim-admin')).toBe('Imported');
    expect(changedBy('', names, 'sim-admin')).toBe('Imported');
    expect(changedBy('sim-admin', names, 'sim-admin')).toBe('You');
    expect(changedBy('sim-creator', names, 'sim-admin')).toBe('Sim Creator');
    expect(changedBy('sim-other', names, 'sim-admin')).toBe('sim-other');
  });
});
