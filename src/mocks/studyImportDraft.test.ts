// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import { StudyImportReport, type StudyWordingMissing } from '@/api/studies';
import { publishState } from '@/pages/studies/studyRules';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/** An imported row without approved wording is an internal draft (API #94): kept, flagged, never publishable. */

const data = await loadMockData();
const withData = describe.skipIf(!data?.STUDIES);

const token = mockServer.issueToken('admin');
const send = async (method: string, path: string, body?: unknown) => {
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc', 'Content-Type': 'application/json' },
  });
  return { status: res.status, body: (await res.json()) as unknown };
};

const HEAD = 'external_ref,title,recruitment_status,condition,eligibility_summary,sites,approved_claims,required_disclosures';
const COMPLETE = 'DRAFT-T-OK,Complete study,recruiting,Asthma,Adults,Site A,"claim-one: May help","disc-one: Ask your doctor"';
const DRAFT = 'DRAFT-T-BAD,Draft study,recruiting,Asthma,Adults,Site A,,';
const csv = `${HEAD}\n${COMPLETE}\n${DRAFT}\n`;
const request = { csv, approved_by: 'qa@example.test', approved_at: '2026-12-01T00:00:00Z' };

withData('importing a study without approved wording', () => {
  it('checks one complete row and one internal draft, and counts the draft', async () => {
    const r = await send('POST', '/studies/import', { ...request, commit: false });
    expect(r.status).toBe(200);
    const report = StudyImportReport.parse(r.body);
    const [ok, draft] = report.rows;
    expect(ok).toMatchObject({ result: 'created', internal_draft: false, missing_wording: [] });
    expect(draft).toMatchObject({ result: 'created', internal_draft: true, missing_wording: ['approved_claims', 'required_disclosures'] });
    expect(report.internal_drafts).toBe(1);
    expect(report.refused).toBe(0);
  });

  it('saves the draft, reads it back as an internal draft and says it cannot be published', async () => {
    const saved = StudyImportReport.parse((await send('POST', '/studies/import', { ...request, commit: true })).body);
    expect(saved.committed).toBe(true);
    const read = async (id: string | null) => (await send('GET', `/studies/${id}`)).body as { internal_draft?: boolean; missing_wording?: StudyWordingMissing[] };
    const ok = await read(saved.rows[0]?.study_id ?? null);
    const draft = await read(saved.rows[1]?.study_id ?? null);
    expect(draft).toMatchObject({ internal_draft: true, missing_wording: ['approved_claims', 'required_disclosures'] });
    expect(publishState(draft).canPublish).toBe(false);
    expect(publishState(ok)).toEqual({ canPublish: true, reason: null });
  });
});
