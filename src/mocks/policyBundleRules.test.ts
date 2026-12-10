// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';
import { SIM_POLICY_BUNDLE_ID } from './policyBundleRules';

/** GET /policy-bundles/{id}/rules must answer like API main: the bundle's approved rules in full. */

const data = await loadMockData();
const withData = describe.skipIf(!data?.VALIDATION_RULES);

const tokens: Record<string, string> = {};
const call = async (as: string, path: string) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method: 'GET', headers: { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' } });
  return { status: res.status, body: (await res.json()) as unknown };
};

withData('GET /policy-bundles/{id}/rules (fake)', () => {
  it('gives the active bundle with every rule in the contract shape', async () => {
    const { status, body } = await call('creator', `/policy-bundles/${SIM_POLICY_BUNDLE_ID}/rules`);
    expect(status).toBe(200);
    const bundle = S.PolicyBundleRulesRead.parse(body);
    expect(bundle.lifecycle_state).toBe('ACTIVE');
    expect(bundle.is_synthetic).toBe(true);
    expect(bundle.rules.map((r) => r.rule_id)).toEqual(data!.VALIDATION_RULES.map((r) => r.rule_id));
  });

  it('lists a phrase rule\'s phrases and cites its source clause', async () => {
    const { body } = await call('creator', `/policy-bundles/${SIM_POLICY_BUNDLE_ID}/rules`);
    const phraseRule = data!.VALIDATION_RULES.find((r) => r.check.kind === 'phrases')!;
    const rule = S.PolicyBundleRulesRead.parse(body).rules.find((r) => r.rule_id === phraseRule.rule_id)!;
    expect(rule.prohibited_phrases.length).toBeGreaterThan(0);
    expect(rule.sources[0].clause_ref).toBe(phraseRule.source.clause);
  });

  it('answers 404 for a bundle that is not active or retired', async () => {
    const { status, body } = await call('creator', '/policy-bundles/00000000-0000-4000-8000-0000000000ff/rules');
    expect(status).toBe(404);
    expect(body).toMatchObject({ code: 'NOT_FOUND' });
  });
});
