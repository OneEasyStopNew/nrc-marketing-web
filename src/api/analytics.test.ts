import { describe, expect, it } from 'vitest';
import * as S from './schemas.gen';
import { GenerationAnalyticsRead, SocialAnalyticsRead, ValidationAnalyticsRead, isUnavailable } from './analytics';
import fx from './__fixtures__/analytics.nrc45.json';

/**
 * Dinesh's API PR #101 (NRC-45, feature/NRC-45-meta-engagement), read on its own samples
 * (contracts/examples/analytics.json, copied as __fixtures__/analytics.nrc45.json).
 */
describe('analytics on API PR #101', () => {
  it('the generated schemas from API main refuse #101, so without these readers every tab would fail', () => {
    expect(S.GenerationAnalytics.safeParse(fx.generation_admin.body).success).toBe(false);
    expect(S.SocialAnalytics.safeParse(fx.social.body).success).toBe(false);
  });

  it('reads the cost per usable image, and keeps it unavailable for a role without spend', () => {
    const admin = GenerationAnalyticsRead.parse(fx.generation_admin.body);
    if (isUnavailable(admin.spend)) throw new Error('admin has spend:read');
    const cost = admin.spend.cost_per_usable_output;
    if (isUnavailable(cost)) throw new Error('the admin sample has the cost per usable image');
    expect(Number.isInteger(cost.usable_outputs)).toBe(true);
    expect(GenerationAnalyticsRead.parse(fx.generation_reviewer.body).spend).toMatchObject({ status: 'unavailable' });
  });

  it('reads image checks with their asset figures', () => {
    const v = ValidationAnalyticsRead.parse(fx.validation.body);
    if (isUnavailable(v.image) || !('assets_checked' in v.image)) throw new Error('the sample has image checks');
    expect(v.image.input_kind).toBe('image');
    expect(v.image.assets_passed).toBeLessThanOrEqual(v.image.assets_checked);
  });

  it('reads approvals, publications and engagement per network, day and post', () => {
    const s = SocialAnalyticsRead.parse(fx.social.body);
    if (isUnavailable(s.approvals) || isUnavailable(s.publications) || isUnavailable(s.engagement)) throw new Error('all three are available in the sample');
    expect(s.approvals.approved).toBe(4);
    expect(s.publications.published_by_network).toEqual([{ network: 'facebook', published: 2 }, { network: 'instagram', published: 1 }]);
    expect(s.engagement.posts_total).toBe(3);
    expect(s.engagement.posts).toHaveLength(3);
    const reach = s.engagement.by_network[0]?.metrics.find((m) => m.metric === 'reach');
    expect(reach).toMatchObject({ additive: false, total: null });
    // A figure Meta did not give has a reason and no value, never 0.
    const saves = s.engagement.posts[0]?.metrics.find((m) => m.metric === 'saves');
    expect(saves).toMatchObject({ status: 'unavailable', value: null, reason: 'DATA_DELAYED' });
  });

  it('still reads an API without #101, where every social section is unavailable', () => {
    const body = structuredClone(fx.social.body) as Record<string, unknown>;
    const u = { status: 'unavailable', reason: 'DEPENDENCY_NOT_BUILT', message: 'Not stored yet.', depends_on: ['NRC-12'] };
    Object.assign(body, { approvals: u, publications: u, engagement: u });
    const s = SocialAnalyticsRead.parse(body);
    expect(isUnavailable(s.engagement)).toBe(true);
  });

  it('reads a reason this build does not know, instead of failing the page', () => {
    const body = structuredClone(fx.social.body);
    Object.assign(body.engagement.posts[0]?.metrics[0] ?? {}, { status: 'unavailable', value: null, reason: 'SOMETHING_NEW' });
    expect(SocialAnalyticsRead.safeParse(body).success).toBe(true);
  });
});
