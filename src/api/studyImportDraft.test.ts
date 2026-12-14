import { describe, expect, it } from 'vitest';
import { StudyImportReport } from './studies';

const row = { row: 2, external_ref: 'A-1', title: 'A', result: 'created', version: 1, study_id: null, reasons: [] };
const base = { committed: false, file_sha256: 'x'.repeat(64), created: 2, new_version: 0, unchanged: 0, refused: 0 };

describe('StudyImportReport keeps the internal-draft fields (API #94)', () => {
  it('keeps one complete row and one internal draft, and the count', () => {
    const r = StudyImportReport.parse({
      ...base, internal_drafts: 1,
      rows: [{ ...row, internal_draft: false, missing_wording: [] }, { ...row, row: 3, external_ref: 'B-1', internal_draft: true, missing_wording: ['approved_claims', 'required_disclosures'] }],
    });
    expect(r.internal_drafts).toBe(1);
    expect(r.rows[0]).toMatchObject({ internal_draft: false, missing_wording: [] });
    expect(r.rows[1]).toMatchObject({ internal_draft: true, missing_wording: ['approved_claims', 'required_disclosures'] });
  });
  it('still reads an older API reply without the fields', () => {
    const r = StudyImportReport.parse({ ...base, rows: [row] });
    expect(r.internal_drafts).toBeUndefined();
    expect(r.rows[0]?.internal_draft).toBeUndefined();
  });
  it('refuses a wording name it does not know', () => {
    expect(() => StudyImportReport.parse({ ...base, rows: [{ ...row, internal_draft: true, missing_wording: ['other'] }] })).toThrow();
  });
});
