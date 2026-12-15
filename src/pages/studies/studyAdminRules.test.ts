import { describe, expect, it } from 'vitest';
import fixture from '@/api/__fixtures__/studies.nrc72.json';
import { StudyFileRejected, StudyImportReport, StudyImportRunPage, StudySaved } from '@/api/studies';
import { approvedAtOf, emptyForm, fileRejectedLines, nextKey, savedText, toWrite, type StudyForm } from './studyAdminRules';

/** The Studies admin form (NRC-73) checks what API PR #94 (NRC-72) checks, and reads #94's own samples. */

const TODAY = '2026-12-11';
const filled = (patch: Partial<StudyForm> = {}): StudyForm => ({
  ...emptyForm(TODAY),
  title: 'Placeholder study (simulation)', condition: 'Placeholder condition', eligibility: 'Placeholder eligibility.',
  sites: 'sim-site-1\nsim-site-2', claims: [{ key: 'claim-1', text: 'Placeholder claim.' }], approvedBy: 'approver@example.test',
  ...patch,
});

describe('toWrite', () => {
  it('builds the #94 body: trimmed text, one site per line, dates at midnight UTC, no external_ref when empty', () => {
    const r = toWrite(filled({ startsOn: '2026-12-01', minAge: '18', maxAge: '65' }), TODAY);
    expect(r.errors).toBeNull();
    expect(r.body).toMatchObject({
      title: 'Placeholder study (simulation)', recruitment_starts_at: '2026-12-01T00:00:00Z', recruitment_ends_at: null,
      approved_at: '2026-12-11T00:00:00Z', facts: { sites: ['sim-site-1', 'sim-site-2'], min_age: 18, max_age: 65, approved_claims: [{ key: 'claim-1', text: 'Placeholder claim.' }] },
    });
    expect(r.body && 'external_ref' in r.body).toBe(false);
  });

  it('names each field to fix and sends nothing', () => {
    const r = toWrite({ ...emptyForm(TODAY), approvedOn: '2026-12-12' }, TODAY);
    expect(r.body).toBeNull();
    expect(Object.keys(r.errors ?? {})).toEqual(expect.arrayContaining(['title', 'condition', 'eligibility', 'sites', 'approvedBy', 'claims.0']));
    expect(r.errors?.approvedOn).toBe('The approval date cannot be in the future.');
  });

  it('refuses a maximum age below the minimum, an end before the start, a non-https link and [SYNTHETIC]', () => {
    const r = toWrite(filled({ minAge: '40', maxAge: '30', startsOn: '2026-12-10', endsOn: '2026-12-01', contactUrl: 'http://x.test', title: '[SYNTHETIC] x' }), TODAY);
    expect(Object.keys(r.errors ?? {}).sort()).toEqual(['contactUrl', 'endsOn', 'maxAge', 'title']);
  });

  it('needs at least one claim', () => {
    expect(toWrite(filled({ claims: [] }), TODAY).errors?.claims).toBe('Add at least one approved claim.');
  });
});

describe('form helpers', () => {
  it('gives a new row a key no other row uses', () => {
    expect(nextKey([{ key: 'claim-1', text: '' }, { key: 'claim-2', text: '' }], 'claim')).toBe('claim-3');
    expect(nextKey([{ key: 'claim-2', text: '' }], 'claim')).toBe('claim-3');
  });

  it('says what a save did', () => {
    expect(savedText({ result: 'new_version', version: 2 }, 'Study C')).toBe('Study C saved as version 2. Drafts already made keep the version they were made with.');
    expect(savedText({ result: 'unchanged', version: 2 }, 'Study C')).toMatch(/^Nothing changed/);
  });
});

describe("#94's samples", () => {
  it('parse with the readers the screens use', () => {
    expect(StudySaved.parse(fixture.study_created.body).result).toBe('created');
    expect(StudySaved.parse(fixture.study_snapshot_unchanged.body).result).toBe('unchanged');
    expect(StudyImportReport.parse(fixture.study_import_dry_run.body).committed).toBe(false);
    expect(StudyImportRunPage.parse(fixture.study_import_runs.body).items.length).toBeGreaterThan(0);
  });

  it('turn a refused file into plain lines', () => {
    const details = StudyFileRejected.parse((fixture.error_422_study_file_patient_data.body as { details: unknown }).details);
    expect(fileRejectedLines(details)[0]).toMatch(/^Looks like patient data, remove: /);
  });
});

describe('approvedAtOf', () => {
  it('sends midnight UTC for a day that has started in UTC', () => {
    expect(approvedAtOf('2026-12-14', new Date('2026-12-15T00:10:00Z'))).toBe('2026-12-14T00:00:00Z');
  });

  it('sends the current time for today when midnight UTC is still ahead (India before 05:30)', () => {
    const now = new Date('2026-12-14T23:50:00Z'); // 15 Dec, 05:20 IST
    expect(approvedAtOf('2026-12-15', now)).toBe(now.toISOString());
  });
});
