import { describe, expect, it } from 'vitest';
import { ApiError } from './errors';
import { bundleRulesProblem, ruleOf } from './policyBundleRules';
import type * as S from './schemas.gen';

const rule = (rule_id: string): S.BundleRuleRead => ({
  rule_id, rule_version: 1, title: 'T', requirement: 'R', gate: 'policy', severity: 'major', mandatory: true,
  check_type: 'semantic', exact_wording: null, prohibited_phrases: [],
  applicability: { input_kinds: [], channels: [], post_formats: [], languages: [], audiences: [], jurisdictions: [], study_specific: false, effective_from: null, effective_to: null },
  sources: [], disclosures: [], interpretations: [], examples: [], exceptions: [],
});

describe('ruleOf', () => {
  it('finds a rule of the bundle by its id', () => {
    const bundle = { rules: [rule('NRC-PRIVACY-01'), rule('NRC-CLAIMS-02')] };
    expect(ruleOf(bundle, 'NRC-CLAIMS-02')?.rule_id).toBe('NRC-CLAIMS-02');
  });
  it('gives nothing for a rule the bundle does not hold', () => {
    expect(ruleOf({ rules: [rule('NRC-PRIVACY-01')] }, 'NRC-OTHER-09')).toBeUndefined();
  });
});

describe('bundleRulesProblem', () => {
  it('says the rule graph is missing in plain words', () => {
    const e = new ApiError(409, { code: 'POLICY_CONTEXT_UNAVAILABLE', message: 'x', details: { reason: 'GRAPH_MISSING' } });
    expect(bundleRulesProblem(e)).toMatch(/details of these rules are not ready/);
  });
  it('says a bundle that is not active or retired has no details', () => {
    expect(bundleRulesProblem(new ApiError(404, { code: 'NOT_FOUND', message: 'x' }))).toMatch(/not in use/);
  });
  it('falls back to the server message for anything else', () => {
    expect(bundleRulesProblem(new ApiError(500, { code: 'INTERNAL', message: 'Something failed.' }))).toBe('Something failed.');
  });
});
