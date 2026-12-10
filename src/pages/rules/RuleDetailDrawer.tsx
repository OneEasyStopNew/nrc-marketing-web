import type { ReactElement } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Blockquote } from '@astryxdesign/core/Blockquote';
import { VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Heading, Text } from '@astryxdesign/core/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { useSession } from '@/auth/AuthProvider';
import { bundleRulesKey, bundleRulesProblem, policyBundleRulesApi, ruleOf, type BundleRule } from '@/api/policyBundleRules';
import type * as S from '@/api/schemas.gen';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert, SkeletonRows } from '@/components/ui/Misc';
import { Drawer } from '@/components/ui/Overlay';
import { useT } from '@/context/LanguageContext';
import { GATE_LABEL, SeverityBadge } from '@/pages/shared/ui';
import { labelFor } from './activePolicy';
import { applicabilityLines, CHECK_TYPE_WORD, sourceLine } from './ruleDetail';

const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const day = (iso: string): string => DAY.format(new Date(iso));
// Approved rules of a bundle never change; one answer serves every rule opened from it.
const RULES_STALE_MS = 30 * 60_000;

/**
 * One rule of the active policy in full (GET /policy-bundles/{id}/rules): how it is checked,
 * where it applies, its sources, and the wording, readings, examples and exceptions the policy
 * approved. Wording is shown exactly as supplied.
 */
export function RuleDetailDrawer({ bundleId, ruleId, onClose }: { bundleId: string; ruleId: string; onClose: () => void }): ReactElement {
  const { context } = useSession();
  const t = useT();
  const rules = useQuery({
    queryKey: bundleRulesKey(context.tenant.tenant_id, bundleId),
    queryFn: ({ signal }) => policyBundleRulesApi.get(bundleId, signal),
    staleTime: RULES_STALE_MS,
    retry: false,
  });
  const rule = rules.data ? ruleOf(rules.data, ruleId) : undefined;
  return (
    <Drawer open onClose={onClose} title={rule?.title ?? t('Rule {id}', { id: ruleId })} width={640}
      subtitle={rule ? t('{id} · rule version {n}', { id: ruleId, n: rule.rule_version }) : ruleId}
      badge={rule ? <SeverityBadge value={rule.severity} /> : undefined}
      footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      {rules.isPending ? (
        <><SkeletonRows rows={4} /><VisuallyHidden><span role="status">{t('Loading the rule details')}</span></VisuallyHidden></>
      ) : rules.isError ? (
        <Alert tone="waiting" title="Rule details not available"
          action={rules.error && 'retryable' in rules.error && rules.error.retryable
            ? <Button variant="secondary" size="sm" onClick={() => void rules.refetch()}>Try again</Button> : undefined}>
          {bundleRulesProblem(rules.error)}
        </Alert>
      ) : rule ? (
        <RuleBody rule={rule} />
      ) : (
        <Alert tone="waiting" title="Rule not in this policy">This rule is not part of the active policy any more. Close this and pick a rule from the list.</Alert>
      )}
    </Drawer>
  );
}

function RuleBody({ rule: r }: { rule: BundleRule }): ReactElement {
  const t = useT();
  return (
    <VStack gap={6}>
      {r.requirement.trim() !== r.title.trim() && <Text type="body">{r.requirement}</Text>}
      <MetadataList columns={2}>
        <MetadataListItem label={t('Check area')}>{t(labelFor(GATE_LABEL, r.gate))}</MetadataListItem>
        <MetadataListItem label={t('Required')}>{r.mandatory ? <Badge variant="regulatory">Mandatory</Badge> : <Badge variant="neutral">Optional</Badge>}</MetadataListItem>
        <MetadataListItem label={t('How it is checked')}>{t(CHECK_TYPE_WORD[r.check_type])}</MetadataListItem>
        <MetadataListItem label={t('Where it applies')}>
          <VStack gap={1}>{applicabilityLines(r.applicability, day, t).map((l) => <Text key={l} type="body">{l}</Text>)}</VStack>
        </MetadataListItem>
      </MetadataList>

      {r.exact_wording !== null && (
        <Section title={t('Exact wording the post must use')}><Blockquote>{r.exact_wording}</Blockquote></Section>
      )}
      {r.prohibited_phrases.length > 0 && (
        <Section title={t('Phrases the post must not use')}>
          <VStack gap={1}>{r.prohibited_phrases.map((p) => <Text key={p} type="body">“{p}”</Text>)}</VStack>
        </Section>
      )}
      <TextList title={t('Wording the post must carry')} items={r.disclosures} />
      <TextList title={t('Approved readings of this rule')} items={r.interpretations} />
      <TextList title={t('Examples')} items={r.examples} />
      {r.exceptions.length > 0 && (
        <Section title={t('Exceptions')}>
          <VStack gap={4}>
            {r.exceptions.map((x) => (
              <VStack key={x.node_key} gap={1}>
                <Text type="body">{x.text}</Text>
                {x.requires_study_fact && <Text type="supporting" color="secondary">{t('Only when the study facts include: {fact}', { fact: x.requires_study_fact })}</Text>}
                <Text type="supporting" color="secondary">{applicabilityLines(x.applicability, day, t).join(' · ')}</Text>
              </VStack>
            ))}
          </VStack>
        </Section>
      )}
      <Section title={t('Sources')}>
        {r.sources.length ? (
          <VStack gap={4}>
            {r.sources.map((s, i) => (
              <VStack key={`${s.clause_ref}-${i}`} gap={2}>
                <Text type="label">{sourceLine(s, t)}</Text>
                {s.excerpt && <Blockquote>{s.excerpt}</Blockquote>}
              </VStack>
            ))}
          </VStack>
        ) : <Text type="body" color="secondary">{t('The policy names no source for this rule.')}</Text>}
      </Section>
    </VStack>
  );
}

function Section({ title, children }: { title: string; children: ReactElement }): ReactElement {
  return <VStack gap={2}><Heading level={3}>{title}</Heading>{children}</VStack>;
}

function TextList({ title, items }: { title: string; items: S.RuleTextRead[] }): ReactElement | null {
  if (!items.length) return null;
  return (
    <Section title={title}>
      <VStack gap={2}>{items.map((t) => <Text key={t.node_key} type="body">{t.text}</Text>)}</VStack>
    </Section>
  );
}
