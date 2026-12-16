import { describe, expect, it } from 'vitest';
import { AVAILABILITY, changedBy, publishState, recruitmentWindow, sitesText } from './studyRules';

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
  const me = { user_id: 'sim-admin', display_name: 'Sim Admin' };
  it('says Imported when nobody is recorded, the name of the viewer, a name when known, else the id', () => {
    expect(changedBy(undefined, names, me)).toBe('Imported');
    expect(changedBy('', names, me)).toBe('Imported');
    expect(changedBy('sim-admin', names, me)).toBe('Sim Admin');
    expect(changedBy('sim-creator', names, me)).toBe('Sim Creator');
    expect(changedBy('sim-other', names, me)).toBe('sim-other');
  });
});

describe('publishState (internal drafts, API #94)', () => {
  it('lets a complete study through', () => {
    expect(publishState({ internal_draft: false, missing_wording: [] })).toEqual({ canPublish: true, reason: null });
  });
  it('blocks an internal draft and names the missing wording', () => {
    const s = publishState({ internal_draft: true, missing_wording: ['approved_claims'] });
    expect(s.canPublish).toBe(false);
    expect(s.reason).toContain('Approved claims missing');
    expect(publishState({ internal_draft: true, missing_wording: ['approved_claims', 'required_disclosures'] }).reason).toContain('Approved claims and Required disclosures');
  });
  it('still blocks when an older reply names no wording', () => {
    expect(publishState({ internal_draft: true }).canPublish).toBe(false);
  });
  it('reads an older API reply without the fields as ready; the API still decides', () => {
    expect(publishState({}).canPublish).toBe(true);
  });
});
