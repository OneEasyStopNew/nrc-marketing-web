// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { SocialAnalyticsRead } from '@/api/analytics';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/** The fake analytics must answer like API main (app/api/routes/analytics.py). */

const data = await loadMockData();
const withData = describe.skipIf(!data?.STUDIES);

const tokens: Record<string, string> = {};
const call = async (as: string, path: string) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method: 'GET', headers: { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' } });
  return { status: res.status, body: (await res.json()) as unknown };
};
const W = 'from_date=2026-11-01&to_date=2026-12-31&time_zone=Asia/Kolkata';

withData('fake analytics', () => {
  it('answers each section in the contract shape, with the window in the viewer\'s days', async () => {
    const g = S.GenerationAnalytics.parse((await call('admin', `/analytics/generation?${W}`)).body);
    expect(g.window.start_at).toBe('2026-10-31T18:30:00.000Z');
    expect(g.daily).toHaveLength(61);
    S.ValidationAnalytics.parse((await call('admin', `/analytics/validation?${W}`)).body);
    const s = SocialAnalyticsRead.parse((await call('admin', `/analytics/social?${W}`)).body);
    expect(s.engagement.status).toBe('available');
  });

  it('refuses a creator, who has no analytics:read', async () => {
    expect((await call('creator', `/analytics/generation?${W}`)).status).toBe(403);
  });

  it('hides provider spend from a role without spend:read', async () => {
    const { body } = await call('publisher', `/analytics/generation?${W}`);
    expect(S.GenerationAnalytics.parse(body).spend).toMatchObject({ status: 'unavailable', reason: 'NOT_PERMITTED' });
  });

  it('refuses dates in the wrong order, a range over 366 days and an unknown zone', async () => {
    expect((await call('admin', '/analytics/social?from_date=2026-12-02&to_date=2026-12-01&time_zone=UTC')).status).toBe(422);
    expect((await call('admin', '/analytics/social?from_date=2025-01-01&to_date=2026-01-02&time_zone=UTC')).status).toBe(422);
    expect((await call('admin', '/analytics/social?from_date=2026-12-01&to_date=2026-12-02&time_zone=Mars/Base')).body).toMatchObject({ code: 'UNKNOWN_TIME_ZONE' });
  });

  it('answers 404 for a study that is not one of yours', async () => {
    expect((await call('admin', `/analytics/validation?${W}&study_id=00000000-0000-4000-8000-0000000000ee`)).status).toBe(404);
  });
});
