import { useState, type ReactElement, type ReactNode } from 'react';
import { Blockquote } from '@astryxdesign/core/Blockquote';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Heading, Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import type { ContextEvidence, ContextRule, ValidationContext } from '@/api/validations';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Alert } from '@/components/ui/Misc';
import { missingContextNote, rulesWithEvidence, unlinkedEvidence, type RuleEvidence } from './evidence';
import { SeverityBadge } from './parts';
import { useT } from '@/context/LanguageContext';

const NODE_TYPE: Record<ContextEvidence['node_type'], string> = {
  RULE: 'Rule', CLAUSE: 'Clause', DISCLOSURE: 'Disclosure', EXCEPTION: 'Exception', INTERPRETATION: 'Interpretation', EXAMPLE: 'Example',
};
const CHECKED_BY: Record<ContextRule['check_type'], string> = {
  semantic: 'Checked by the model', deterministic: 'Checked by code', manual_attestation: 'Confirmed by a reviewer', irb_flag: 'Raises the Needs IRB notice',
};
const APPLIES: Record<ValidationContext['exceptions'][number]['applicable'], [BadgeVariant, string]> = {
  true: ['waiting', 'Applies'], false: ['neutral', 'Does not apply'], unresolved: ['waiting', 'Not settled'],
};

/** One piece of source text, exactly as the policy stores it. */
function Source({ e }: { e: ContextEvidence }) {
  const t = useT();
  const where = `${t(NODE_TYPE[e.node_type])} ${e.clause_ref ?? e.node_key}${e.matches.length > 0 ? ` · ${t('found by the search of the checked text')}` : ''}`;
  return (
    <VStack gap={2}>
      <Text type="supporting" color="secondary">{where}</Text>
      <Blockquote>{e.excerpt}</Blockquote>
    </VStack>
  );
}

/** A small "Show … / Hide …" link and what it opens, under a rule or an exception. */
function Toggle({ label, children }: { label: string; children: ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <VStack gap={3} hAlign="start">
      <Button variant="link" size="sm" data-ai-more="sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? t('Hide {what}', { what: label.toLowerCase() }) : t('Show {what}', { what: label.toLowerCase() })}
      </Button>
      {open && <VStack gap={4} width="100%">{children}</VStack>}
    </VStack>
  );
}

/** One rule, exception or piece of text: its own block, set apart from the next by a line. */
function Block({ children }: { children: ReactNode }) {
  return <VStack gap={2} paddingBlock={4}>{children}</VStack>;
}

/** Blocks with a line between each, and none above the first. */
function Blocks({ label, children }: { label: string; children: ReactNode[] }) {
  const t = useT();
  return (
    <VStack gap={0} aria-label={t(label)} role="list">
      {children.map((c, i) => (
        <VStack key={i} gap={0} role="listitem">
          {i > 0 && <Divider />}
          {c}
        </VStack>
      ))}
    </VStack>
  );
}

function RuleRow({ item, title }: { item: RuleEvidence; title?: string }) {
  const t = useT();
  const { rule, required, sources } = item;
  return (
    <Block>
      <Text type="body" weight="semibold">{title ?? rule.rule_id}</Text>
      <Text type="supporting" color="secondary">{`${rule.rule_id} · ${t('version {n}', { n: rule.rule_version })} · ${t(CHECKED_BY[rule.check_type])}`}</Text>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Badge variant={required ? 'regulatory' : 'neutral'}>{t(required ? 'Required' : 'Optional')}</Badge>
        <SeverityBadge severity={rule.severity} />
      </HStack>
      {rule.unresolved.length > 0 && (
        <Text type="body" color="secondary">{t('Could not be settled: {list}. The rule was kept.', { list: rule.unresolved.join(', ') })}</Text>
      )}
      {sources.length > 0
        ? <Toggle label={t('Source text ({n})', { n: sources.length })}>{sources.map((e) => <Source key={e.node_key} e={e} />)}</Toggle>
        : <Text type="supporting" color="secondary">{t('No source text was stored for this rule.')}</Text>}
    </Block>
  );
}

/**
 * The policy context of one validation run (NRC-5): the rules it was checked
 * against and the source text behind each. Evidence only: the result comes
 * from the run's own checks, and an incomplete context is never a pass.
 */
export function PolicyEvidence({ context, ruleTitle }: {
  context: ValidationContext;
  /** The rule's title from the active policy, when it still has that version. */
  ruleTitle?: (ruleId: string, ruleVersion: number) => string | undefined;
}): ReactElement {
  const t = useT();
  const rules = rulesWithEvidence(context);
  const other = unlinkedEvidence(context);
  return (
    <VStack gap={6}>
      <MetadataList>
        <MetadataListItem label={t('Policy rules')}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text type="body">{t('version {n}', { n: context.policy_bundle_version })}</Text>
            {context.is_synthetic && <Badge variant="waiting">Synthetic rules</Badge>}
          </HStack>
        </MetadataListItem>
        <MetadataListItem label={t('Study snapshot')}>{t('version {n}', { n: context.study_snapshot_version })}</MetadataListItem>
      </MetadataList>

      {context.missing_context.length > 0 && (
        <Alert tone="waiting" title={t('Some policy context was not found')}>
          <VStack gap={1}>
            {context.missing_context.map((m, i) => <Text key={i} type="body" wordBreak="break-word">{missingContextNote(m, t)}</Text>)}
            {/* NRC-57: this context is evidence; the verdict above comes from the run's own checks, so
                the two messages must not contradict each other. */}
            <Text type="body">{t("The result above comes from the run's own checks. These gaps are listed for the policy team to fill.")}</Text>
          </VStack>
        </Alert>
      )}

      {rules.length > 0
        ? (
          <VStack gap={2}>
            <Heading level={3}>{t('Rules checked ({n})', { n: rules.length })}</Heading>
            <Blocks label="Rules this run was checked against">
              {rules.map((item) => (
                <RuleRow key={`${item.rule.node_key}-${item.rule.rule_version}`} item={item} title={ruleTitle?.(item.rule.rule_id, item.rule.rule_version)} />
              ))}
            </Blocks>
          </VStack>
        )
        : <Text type="body" color="secondary">{t('No rules were selected for this run.')}</Text>}

      {context.exceptions.length > 0 && (
        <VStack gap={2}>
          <Heading level={3}>{t('Exceptions ({n})', { n: context.exceptions.length })}</Heading>
          <Blocks label="Exceptions to the rules">
            {context.exceptions.map((x) => (
              <Block key={`${x.for_rule_id}-${x.node_key}`}>
                <Text type="body" weight="semibold">{t('Exception to {rule}', { rule: x.for_rule_id })}</Text>
                <HStack gap={2}><Badge variant={APPLIES[x.applicable][0]}>{t(APPLIES[x.applicable][1])}</Badge></HStack>
                {x.reasons.length > 0 && <Text type="body" color="secondary">{x.reasons.join('; ')}</Text>}
                <Blockquote>{x.excerpt}</Blockquote>
              </Block>
            ))}
          </Blocks>
        </VStack>
      )}

      {context.superseded.length > 0 && (
        <VStack gap={1}>
          <Heading level={3}>{t('Replaced rules')}</Heading>
          {context.superseded.map((s) => <Text key={`${s.rule_id}-${s.superseded_by}`} type="body">{t('{old} was replaced by {new}.', { old: s.rule_id, new: s.superseded_by })}</Text>)}
        </VStack>
      )}

      {other.length > 0 && (
        <VStack gap={2}>
          <Heading level={3}>{t('Other source text ({n})', { n: other.length })}</Heading>
          <Blocks label="Other source text">{other.map((e) => <Block key={e.node_key}><Source e={e} /></Block>)}</Blocks>
        </VStack>
      )}
    </VStack>
  );
}
