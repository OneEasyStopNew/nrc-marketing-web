import { isApiError } from './errors';
import { http } from './http';
import * as S from './schemas.gen';

/**
 * The approved rules of one active or retired policy bundle, in full
 * (GET /policy-bundles/{id}/rules): sources, disclosures, readings, examples and
 * exceptions. The Rules page opens one rule from it. Wording is shown exactly as sent.
 */
export type BundleRules = S.PolicyBundleRulesRead;
export type BundleRule = S.BundleRuleRead;

export const policyBundleRulesApi = {
  get: (bundleId: string, signal?: AbortSignal): Promise<BundleRules> =>
    http.get(`/policy-bundles/${encodeURIComponent(bundleId)}/rules`, S.PolicyBundleRulesRead, { signal }),
};

export const bundleRulesKey = (tenantId: string, bundleId: string): readonly ['ws', string, 'policy-bundle-rules', string] =>
  ['ws', tenantId, 'policy-bundle-rules', bundleId] as const;

export const ruleOf = (bundle: Pick<BundleRules, 'rules'>, ruleId: string): BundleRule | undefined =>
  bundle.rules.find((r) => r.rule_id === ruleId);

/** Plain words for the two answers the contract names; the server's message otherwise. */
export function bundleRulesProblem(e: unknown): string {
  if (isApiError(e) && e.code === 'POLICY_CONTEXT_UNAVAILABLE') return 'The details of these rules are not ready yet. The rule itself still applies.';
  if (isApiError(e) && e.kind === 'not_found') return 'This rulebook is not in use, so its rule details are not available.';
  return e instanceof Error ? e.message : 'The rule details could not be loaded.';
}
