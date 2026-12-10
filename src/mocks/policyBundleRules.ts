import type { Schemas } from '@/api/schemas.gen';
import type { MockRule } from './types';
import { json, needCap, problem, type MetaRequest } from './metaAccounts';

/**
 * Fake GET /policy-bundles/{id}/rules (API main): the approved rules of an active or retired
 * bundle, in full. The simulation has one bundle, the placeholder rules every draft is checked
 * against; any other id is answered as a bundle that is not in use (404).
 */

// Visibly fake: the real API sends a UUID, and the client checks for one (NRC-20).
export const SIM_POLICY_BUNDLE_ID = '00000000-0000-4000-8000-00000000b001';

const EVERYWHERE: Schemas['RuleApplicabilityRead'] = {
  input_kinds: ['brief', 'text'], channels: [], post_formats: [], languages: [], audiences: [], jurisdictions: [],
  study_specific: false, effective_from: null, effective_to: null,
};

function bundleRule(r: MockRule): Schemas['BundleRuleRead'] {
  const phrases = r.check.kind === 'phrases' ? r.check.phrases : [];
  return {
    rule_id: r.rule_id, rule_version: r.rule_version, title: r.explanation, requirement: r.explanation,
    gate: r.gate, severity: r.severity, mandatory: r.mandatory,
    check_type: r.needs_human_decision ? 'manual_attestation' : r.check.kind === 'phrases' ? 'semantic' : 'deterministic',
    exact_wording: null, prohibited_phrases: phrases, applicability: EVERYWHERE,
    sources: [{ source_title: 'Placeholder rules (simulation)', clause_ref: r.source.clause, section: null, page: null, language: 'en', excerpt: r.source.excerpt ?? '' }],
    disclosures: [],
    interpretations: r.suggested_correction ? [{ node_key: `${r.rule_id}:reading`, language: 'en', text: r.suggested_correction }] : [],
    examples: [], exceptions: [],
  };
}

export const POLICY_BUNDLE_RULE_ROUTES: Record<string, (req: MetaRequest) => Response | Promise<Response>> = {
  'GET /policy-bundles/:id/rules': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const inUse = req.params.id === SIM_POLICY_BUNDLE_ID && !!req.tenantId && !(req.data.NO_ACTIVE_POLICY_TENANTS ?? []).includes(req.tenantId);
    if (!inUse) return problem(404, 'NOT_FOUND', 'Policy bundle not found.');
    const body: Schemas['PolicyBundleRulesRead'] = {
      policy_bundle_id: SIM_POLICY_BUNDLE_ID, version: req.data.POLICY_BUNDLE_VERSION, name: 'Placeholder rules (simulation)',
      lifecycle_state: 'ACTIVE', is_synthetic: true, rules: req.data.VALIDATION_RULES.map(bundleRule),
    };
    return json(200, body);
  },
};
