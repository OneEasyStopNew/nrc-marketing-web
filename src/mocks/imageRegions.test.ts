// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/**
 * 9 Dec 2026: the boxes over the checked image need an image check that points to areas. The
 * real image validator (NRC-8, Firoz) sends image_region with region_source; the fake one never
 * did, so a simulation switch makes the next image check return two visibly fake findings: one
 * area read by OCR and one estimated by the vision model.
 */

const data = await loadMockData();
const withData = describe.skipIf(!data);

const CREATOR = 'creator';
const CREATIVE = 'sim-cr-0001'; // version 3, has an image
const tokens: Record<string, string> = {};
let n = 0;
const call = async (as: string, method: string, path: string, body?: unknown) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' };
  if (body !== undefined) { headers['Content-Type'] = 'application/json'; headers['Idempotency-Key'] = `key_region_${++n}_000000`; }
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as unknown };
};

const checkImage = async () => {
  const c = S.CreativeRead.partial({ image_text: true }).parse((await call(CREATOR, 'GET', `/creatives/${CREATIVE}`)).body);
  const started = await call(CREATOR, 'POST', '/validations', { creative_id: CREATIVE, creative_version: c.version, input_kind: 'image', asset_id: c.asset_id });
  expect(started.status).toBe(202);
  const id = S.ValidationAccepted.parse(started.body).validation_run_id;
  return mockServer.runs(data!.VALIDATION_RUNS).get(id)!.final;
};

withData('fake image check with marked areas', () => {
  it('returns one OCR area and one model estimate after the switch, as fractions of the image', async () => {
    expect((await call(CREATOR, 'POST', '/__sim/next-image-regions', {})).status).toBe(200);
    const run = await checkImage();
    const marked = run.findings.filter((f) => f.image_region);
    expect(marked.map((f) => f.region_source)).toEqual(['ocr', 'model_estimate']);
    for (const f of marked) {
      const r = f.image_region!;
      expect(r.x + r.width).toBeLessThanOrEqual(1);
      expect(r.y + r.height).toBeLessThanOrEqual(1);
      expect(f.explanation).toMatch(/simulation/);
    }
    expect(run.outcome).toBe('NEEDS_REVIEW');
  });

  it('goes back to passing the image on the check after', async () => {
    await call(CREATOR, 'POST', '/__sim/next-image-regions', {});
    await checkImage();
    const next = await checkImage();
    expect(next.findings).toEqual([]);
    expect(next.outcome).toBe('PASS');
  });
});
