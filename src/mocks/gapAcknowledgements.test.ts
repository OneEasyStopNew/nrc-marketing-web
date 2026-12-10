// @vitest-environment jsdom
import { assert, beforeAll, describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/**
 * Gap acknowledgements in the fake review API, as Dinesh's fix/NRC-12-reviewable-ocr-gap (PR 70)
 * builds them: an image run held at NEEDS_REVIEW only by words read with low OCR confidence asks
 * the approver to look at the image and acknowledge each such gap with a note.
 */

const data = await loadMockData();
const withData = describe.skipIf(!data);

const REVIEWER = 'reviewer';
const CREATIVE = 'sim-cr-0003'; // version 2, has an image, written by the creator
const GAP_REASON = '2 words were read below the minimum OCR confidence (simulation).';
const NOTE = 'Looked at the image: the words read "Join our study" and match the caption.';
const tokens: Record<string, string> = {};
let n = 0;
const call = async (as: string, method: string, path: string, body?: unknown) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' };
  if (body !== undefined) { headers['Content-Type'] = 'application/json'; headers['Idempotency-Key'] = `key_gap_${++n}_000000`; }
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as unknown };
};

let account = '';
let imageRun = '';
beforeAll(async () => {
  if (!data) return;
  account = S.ChannelAccountPage.parse((await call(REVIEWER, 'GET', '/channel-accounts')).body).items[0].id;
  const runs = mockServer.runs(data.VALIDATION_RUNS);
  const base = [...runs.values()].find((r) => r.creative_id === 'sim-cr-0001');
  assert(base, 'a seeded run of sim-cr-0001');
  for (const kind of ['brief', 'text', 'image'] as const) {
    const id = `sim-run-gap-${kind}`;
    runs.set(id, {
      ...structuredClone(base), creative_id: CREATIVE, started_ms: Date.parse('2026-11-05T10:30:30Z'),
      final: {
        ...structuredClone(base.final), validation_run_id: id, input_kind: kind, creative_version: 2,
        outcome: kind === 'image' ? 'NEEDS_REVIEW' : 'PASS',
        rule_results: kind === 'image' ? [{ rule_id: 'SIM-IMG-1', rule_version: 1, mandatory: false, result: 'PASS', reason: null }] : base.final.rule_results,
        coverage_gaps: kind === 'image' ? [{ rule_id: null, reason: GAP_REASON, code: 'LOW_OCR_CONFIDENCE' }] : [],
      },
    });
  }
  imageRun = 'sim-run-gap-image';
});

const manifest = async () => S.ApprovalManifestRead.parse((await call(REVIEWER, 'GET', `/creatives/${CREATIVE}/approval-manifest?channel_account_id=${account}`)).body);
const approve = async (gaps: S.GapAcknowledgementCreate[], decision: S.ApprovalCreate['decision'] = 'APPROVE') => {
  const m = await manifest();
  return call(REVIEWER, 'POST', '/approvals', {
    creative_id: CREATIVE, creative_version: m.creative_version, manifest_sha256: m.manifest_sha256, channel_account_id: account,
    decision, reason: decision === 'APPROVE' ? null : 'The words on the image need a second look by the creator.',
    adjudications: [], gap_acknowledgements: gaps, expected_sequence: m.latest_sequence,
  });
};

withData('fake gap acknowledgements', () => {
  it('lists the low-confidence gap with its id, and the version can still be approved', async () => {
    const m = await manifest();
    expect(m.blockers).toEqual([]);
    expect(m.gap_acknowledgements_required).toEqual([
      { validation_run_id: imageRun, input_kind: 'image', gap_id: 'LOW_OCR_CONFIDENCE:0', code: 'LOW_OCR_CONFIDENCE', reason: GAP_REASON },
    ]);
  });

  it('refuses an approval that leaves the gap unacknowledged, naming it', async () => {
    const r = await approve([]);
    expect(r.status).toBe(409);
    const e = S.ErrorBody.parse(r.body);
    expect(e.code).toBe('APPROVAL_NOT_ALLOWED');
    expect((e.details as { missing_gap_acknowledgements: { gap_id: string }[] }).missing_gap_acknowledgements[0].gap_id).toBe('LOW_OCR_CONFIDENCE:0');
  });

  it('refuses a note under 20 characters, and acknowledgements on anything but APPROVE', async () => {
    expect((await approve([{ validation_run_id: imageRun, gap_id: 'LOW_OCR_CONFIDENCE:0', note: 'Looks fine.' }])).status).toBe(422);
    expect((await approve([{ validation_run_id: imageRun, gap_id: 'LOW_OCR_CONFIDENCE:0', note: NOTE }], 'REJECT')).status).toBe(422);
  });

  it('names an acknowledgement of a gap that is not required', async () => {
    const r = await approve([
      { validation_run_id: imageRun, gap_id: 'LOW_OCR_CONFIDENCE:0', note: NOTE },
      { validation_run_id: imageRun, gap_id: 'LOW_OCR_CONFIDENCE:7', note: NOTE },
    ]);
    expect(r.status).toBe(409);
    expect((S.ErrorBody.parse(r.body).details as { invalid_gap_acknowledgements: unknown[] }).invalid_gap_acknowledgements)
      .toEqual([{ validation_run_id: imageRun, gap_id: 'LOW_OCR_CONFIDENCE:7' }]);
  });

  it('records the note with who acknowledged it', async () => {
    const r = await approve([{ validation_run_id: imageRun, gap_id: 'LOW_OCR_CONFIDENCE:0', note: NOTE }]);
    expect(r.status).toBe(201);
    const a = S.ApprovalRead.parse(r.body);
    expect(a.gap_acknowledgements).toMatchObject([{ gap_id: 'LOW_OCR_CONFIDENCE:0', code: 'LOW_OCR_CONFIDENCE', reason: GAP_REASON, note: NOTE, acknowledged_by: a.approver_sub }]);
  });
});
