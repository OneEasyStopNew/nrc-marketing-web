import { useState, type ReactElement, type ReactNode } from 'react';
import { Blockquote } from '@astryxdesign/core/Blockquote';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Drawer } from '@/components/ui/Overlay';
import { PagedRows } from '@/components/ui/PagedRows';
import { LookSwitch, mustPassWord, type Look } from '@/pages/rules/ruleLook';
import { Collapsible, CollapsibleGroup } from '@astryxdesign/core/Collapsible';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@/components/ui/Text';
import { useSession } from '@/auth/AuthProvider';
import { canEditBundle, type PolicyBundleDetail, type PolicyEdge, type PolicyIssue, type PolicyNode, type PolicyRuleRecord } from '@/api/policyAdmin';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { InfoTip } from '@/components/ui/InfoTip';
import { TERMS } from '@/config/help';
import { Icon } from '@/components/ui/Icon';
import { GATE_LABEL, QueryState, SeverityBadge } from '@/pages/shared/ui';
import { RuleForm, WordingForm } from './Editing';
import { ISSUE_WORD, NODE_TYPE_WORD, ORIGIN_WORD, ReviewDot, WORDING_KIND_WORD } from './labels';
import { ReviewButtons } from './Review';
import { useT } from '@/context/LanguageContext';
import { useRulebookEdges, useRulebookIssues, useRulebookNodes, useRulebookRules } from './useRulebooks';

/**
 * The rules of one rulebook with what each is linked to (NRC-20 evidence view):
 * rule → exception or required disclosure → source clause, each with its review
 * state. Each rule is one row that folds open ("The journey to active on top"
 * design). The Checks card sums up the server's blocking problems and the
 * coverage of the mandatory rules. A readable list, not a graph editor.
 * Wording is shown exactly as the API supplies it.
 */

const CHECK_WORD: Record<string, string> = {
  deterministic: 'Checked by exact rules', semantic: 'Checked by meaning (AI)', manual_attestation: 'Confirmed by a reviewer',
};

const EDGE_WORD: Record<PolicyEdge['edge_type'], string> = {
  supported_by: 'Comes from',
  requires_disclosure: 'Needs this disclosure',
  except_when: 'Except when',
  supersedes: 'Replaces',
  applies_to: 'Applies to',
};

interface Graph { nodes: Map<string, PolicyNode>; edgesFrom: Map<string, PolicyEdge[]> }

function graphOf(nodes: PolicyNode[], edges: PolicyEdge[]): Graph {
  const edgesFrom = new Map<string, PolicyEdge[]>();
  for (const e of edges) edgesFrom.set(e.from_node_id, [...(edgesFrom.get(e.from_node_id) ?? []), e]);
  return { nodes: new Map(nodes.map((n) => [n.id, n])), edgesFrom };
}

/** A mandatory rule is covered when it and every link it has are reviewed, and it names where it comes from. */
function gapsOf(r: PolicyRuleRecord, g: Graph): string[] {
  const links = g.edgesFrom.get(r.node.id) ?? [];
  const gaps: string[] = [];
  if (r.node.review_state !== 'APPROVED') gaps.push('the rule is not reviewed');
  if (!r.node.source_clause_id && !links.some((e) => e.edge_type === 'supported_by')) gaps.push('no source');
  if (links.some((e) => e.review_state !== 'APPROVED' || g.nodes.get(e.to_node_id)?.review_state !== 'APPROVED')) gaps.push('a linked item is not reviewed');
  return gaps;
}

/**
 * Rows start open where someone has work to do: every row of a draft or a
 * rulebook in review (so no review or edit button hides behind a closed row),
 * and only the first row of a read-only version.
 */
const startsOpen = (bundle: PolicyBundleDetail, index: number): boolean =>
  bundle.lifecycle_state === 'DRAFT' || bundle.lifecycle_state === 'REVIEW' || index === 0;

export function RulesList({ bundle }: { bundle: PolicyBundleDetail }): ReactElement {
  const t = useT();
  const rules = useRulebookRules(bundle.id);
  const nodes = useRulebookNodes(bundle.id);
  const edges = useRulebookEdges(bundle.id);
  const graph = graphOf(nodes.data ?? [], edges.data ?? []);
  const editable = canEditBundle(bundle.lifecycle_state, useSession().context.capabilities);
  const [form, setForm] = useState<{ kind: 'rule' | 'wording'; rule?: PolicyRuleRecord } | null>(null);
  // Cards to read (client review, 16 Dec 2026); the list where someone has work to do, so every review and edit button is in view.
  const [look, setLook] = useState<Look>(bundle.lifecycle_state === 'DRAFT' || bundle.lifecycle_state === 'REVIEW' ? 'list' : 'grid');
  const [opened, setOpened] = useState<string | null>(null);
  const open = rules.data?.find((r) => r.id === opened);
  const item = (r: PolicyRuleRecord) => (
    <RuleItem bundle={bundle} rule={r} graph={graph} editable={editable}
      onEdit={() => setForm({ kind: 'rule', rule: r })} onAddWording={() => setForm({ kind: 'wording', rule: r })} />
  );

  return (
    <>
      <Card aria-label="Rules" data-tour="rulebook-rules">
        <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
          <Heading level={3}>{t('Rules ({n})', { n: bundle.rule_count })}</Heading>
          <HStack gap={3} vAlign="center" wrap="wrap">
          <LookSwitch look={look} onChange={setLook} />
          {editable
            ? <Button variant="secondary" icon="plus" onClick={() => setForm({ kind: 'rule' })}>Add a rule</Button>
            : (
              <HStack gap={1.5} vAlign="center">
                <Icon name="lock" size={16} color="secondary" />
                <Text type="body" color="secondary">{t('Read-only')}</Text>
              </HStack>
            )}
          </HStack>
        </HStack>
        <QueryState query={rules} what="the rules in this rulebook">
          {(list) => (
            <PagedRows rows={list} what="rules" size={10}>{(shown) => (look === 'grid' ? (
              <Grid columns={{ minWidth: 340, max: 2 }} gap={4}>
                {shown.map((r) => <RuleTile key={r.id} rule={r} onOpen={() => setOpened(r.id)} />)}
              </Grid>
            ) : (
              <CollapsibleGroup type="multiple" hasDividers density="spacious"
                defaultValue={list.filter((_, i) => startsOpen(bundle, i)).map((r) => r.id)}>
                {shown.map((r) => (
                  <Collapsible key={r.id} value={r.id} aria-label={t('Rule {id}', { id: r.rule_id })} trigger={<RuleRow rule={r} />}>
                    {item(r)}
                  </Collapsible>
                ))}
              </CollapsibleGroup>
            ))}</PagedRows>
          )}
        </QueryState>
      </Card>
      {open && <Drawer open onClose={() => setOpened(null)} title={open.title} subtitle={t('{id} · version {n}', { id: open.rule_id, n: open.rule_version })}>{item(open)}</Drawer>}
      {form?.kind === 'rule' && <RuleForm bundle={bundle} rule={form.rule} onClose={() => setForm(null)} />}
      {form?.kind === 'wording' && form.rule && <WordingForm bundle={bundle} rule={form.rule} onClose={() => setForm(null)} />}
    </>
  );
}

/** One rule as a card; Details opens its wording, links and source in a side panel. */
function RuleTile({ rule: r, onOpen }: { rule: PolicyRuleRecord; onOpen: () => void }): ReactElement {
  const t = useT();
  return (
    <AxCard padding={5} aria-label={t('Rule {id}', { id: r.rule_id })}>
      <VStack gap={3} hAlign="stretch" height="100%">
        <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
          <Text type="code" color="secondary">{`${r.rule_id} · v${r.rule_version}`}</Text>
          <HStack gap={2} vAlign="center" wrap="wrap"><SeverityBadge value={r.severity} /><Badge variant="neutral">{mustPassWord(r.mandatory)}</Badge></HStack>
        </HStack>
        <Heading level={4}>{r.title}</Heading>
        {r.requirement.trim() !== r.title.trim() && <Text type="body" wordBreak="break-word">{r.requirement}</Text>}
        {/* Takes the spare height, so Details lines up along a row of cards. */}
        <StackItem size="fill"><Text type="supporting" color="secondary">{`${t(GATE_LABEL[r.gate] ?? r.gate)} · ${t(CHECK_WORD[r.check_type] ?? r.check_type)}`}</Text></StackItem>
        <HStack gap={3} hAlign="between" vAlign="center">
          <ReviewDot state={r.node.review_state} />
          <Button size="sm" variant="secondary" aria-label={t('Details of {id}', { id: r.rule_id })} onClick={onOpen}>Details</Button>
        </HStack>
      </VStack>
    </AxCard>
  );
}

/** The always-visible row of one rule: ID and version, title, severity, mandatory, review state. */
function RuleRow({ rule: r }: { rule: PolicyRuleRecord }): ReactElement {
  return (
    <HStack gap={4} vAlign="center" wrap="wrap" paddingInlineEnd={3}>
      <Text type="code" color="secondary">{`${r.rule_id} · v${r.rule_version}`}</Text>
      <StackItem size="fill">
        <Text type="body" weight="semibold" wordBreak="break-word">{r.title}</Text>
      </StackItem>
      <HStack gap={2} vAlign="center">
        <SeverityBadge value={r.severity} />
        <Badge variant="neutral">{mustPassWord(r.mandatory)}</Badge>
      </HStack>
      <ReviewDot state={r.node.review_state} />
    </HStack>
  );
}

/**
 * The checks of one rulebook: the server's blocking problems and the coverage
 * of the mandatory rules. An empty answer is said plainly; a gap is listed.
 */
export function Checks({ bundle }: { bundle: PolicyBundleDetail }): ReactElement {
  const t = useT();
  const issues = useRulebookIssues(bundle.id);
  const rules = useRulebookRules(bundle.id);
  const nodes = useRulebookNodes(bundle.id);
  const edges = useRulebookEdges(bundle.id);
  const atActivation = bundle.lifecycle_state === 'ACTIVE' || bundle.lifecycle_state === 'RETIRED';

  return (
    <Card aria-label="Checks" data-tour="rulebook-checks">
      <HStack gap={1} vAlign="center">
        <Heading level={3}>{t(atActivation ? 'Checks at activation' : 'Checks before approval and activation')}</Heading>
        <InfoTip text={TERMS.rules.checks.meaning} label={t('What "{label}" means', { label: t(TERMS.rules.checks.term) })} />
      </HStack>
      <QueryState query={issues} what="the checks for this rulebook">
        {(list) => <ProblemsCheck issues={list} />}
      </QueryState>
      <QueryState query={rules} what="the rules in this rulebook">
        {(list) => (nodes.data && edges.data ? <CoverageCheck rules={list} graph={graphOf(nodes.data, edges.data)} /> : null)}
      </QueryState>
    </Card>
  );
}

function CheckLine({ ok, title, children }: { ok: boolean; title: string; children: ReactNode }): ReactElement {
  return (
    <HStack gap={3} vAlign="start">
      <Icon name={ok ? 'check-circle' : 'alert-circle'} size={20} color={ok ? 'success' : 'warning'} />
      <StackItem size="fill">
        <VStack gap={2}>
          <Text type="body" weight="medium">{title}</Text>
          {children}
        </VStack>
      </StackItem>
    </HStack>
  );
}

function ProblemsCheck({ issues }: { issues: PolicyIssue[] }): ReactElement {
  const t = useT();
  if (issues.length === 0) {
    return (
      <CheckLine ok title={t('No blocking problems')}>
        <Text type="body" color="secondary">{t('A person still reviews and approves the rulebook.')}</Text>
      </CheckLine>
    );
  }
  return (
    <CheckLine ok={false} title={issues.length === 1 ? t('1 blocking problem') : t('{n} blocking problems', { n: issues.length })}>
      <Text type="body" color="secondary">{t('Fix these before the rulebook can be approved or activated.')}</Text>
      {issues.map((i, n) => (
        <VStack key={`${i.code}-${i.subject}-${n}`} gap={1}>
          <Text type="body" weight="semibold">{t(ISSUE_WORD[i.code])}</Text>
          <Text type="body" wordBreak="break-word">{i.message}</Text>
          <Text type="supporting" color="secondary" wordBreak="break-word">{t('About: {subject}', { subject: i.subject })}</Text>
        </VStack>
      ))}
    </CheckLine>
  );
}

function CoverageCheck({ rules, graph }: { rules: PolicyRuleRecord[]; graph: Graph }): ReactElement {
  const t = useT();
  const mandatory = rules.filter((r) => r.mandatory);
  const open = mandatory.map((r) => ({ r, gaps: gapsOf(r, graph) })).filter((x) => x.gaps.length > 0);
  return (
    <CheckLine ok={open.length === 0} title={t('{done} of {total} must-pass rules covered', { done: mandatory.length - open.length, total: mandatory.length })}>
      <Text type="body" color="secondary">{t('Reviewed, linked to a source, with only reviewed links.')}</Text>
      {open.map(({ r, gaps }) => <Text key={r.id} type="body" wordBreak="break-word">{t('Not covered yet: {id}, {gaps}', { id: r.rule_id, gaps: gaps.map((g) => t(g)).join(', ') })}</Text>)}
    </CheckLine>
  );
}

function RuleItem({ bundle, rule: r, graph, editable, onEdit, onAddWording }: {
  bundle: PolicyBundleDetail; rule: PolicyRuleRecord; graph: Graph; editable: boolean; onEdit: () => void; onAddWording: () => void;
}): ReactElement {
  const t = useT();
  const links = graph.edgesFrom.get(r.node.id) ?? [];
  return (
    <VStack gap={4}>
      <Blockquote>{r.requirement}</Blockquote>
      <Text type="supporting" color="secondary">
        {`${t(GATE_LABEL[r.gate] ?? r.gate)} · ${t(CHECK_WORD[r.check_type] ?? r.check_type)} · ${t(ORIGIN_WORD[r.node.origin])}`}
      </Text>
      {r.node.review_state === 'PROPOSED' && (
        <ReviewButtons bundle={bundle} item={{ kind: 'node', nodeType: r.node.node_type }} id={r.node.id} name={t('rule {id}', { id: r.rule_id })} />
      )}
      {editable && (
        <HStack gap={2} wrap="wrap">
          <Button size="sm" variant="secondary" icon="edit" aria-label={t('Edit {id}', { id: r.rule_id })} onClick={onEdit}>Edit</Button>
          <Button size="sm" variant="secondary" icon="plus" aria-label={t('Add wording to {id}', { id: r.rule_id })} onClick={onAddWording}>Add wording</Button>
        </HStack>
      )}

      {r.wordings.map((w) => (
        <VStack key={w.id} gap={2}>
          <HStack gap={3} vAlign="center" wrap="wrap">
            <Text type="label">{t(WORDING_KIND_WORD[w.kind])}</Text>
            <ReviewDot state={w.review_state} />
            {w.origin !== 'HUMAN' && <Text type="supporting" color="secondary">{t(ORIGIN_WORD[w.origin])}</Text>}
          </HStack>
          <Blockquote>{w.text}</Blockquote>
          {w.review_state === 'PROPOSED' && (
            <ReviewButtons bundle={bundle} item={{ kind: 'wording', wordingKind: w.kind }} id={w.id} name={t('{what} of {id}', { what: t(WORDING_KIND_WORD[w.kind]).toLowerCase(), id: r.rule_id })} />
          )}
        </VStack>
      ))}

      {links.length > 0 && (
        <VStack gap={3}>
          <HStack gap={1} vAlign="center">
            <Text type="label" color="secondary">{t('Linked items')}</Text>
            <InfoTip text={TERMS.rules.linkedItems.meaning} label={t('What "{label}" means', { label: t(TERMS.rules.linkedItems.term) })} />
          </HStack>
          {links.map((e) => <LinkedItem key={e.id} bundle={bundle} edge={e} to={graph.nodes.get(e.to_node_id)} ruleId={r.rule_id} />)}
        </VStack>
      )}
    </VStack>
  );
}

function LinkedItem({ bundle, edge: e, to, ruleId }: { bundle: PolicyBundleDetail; edge: PolicyEdge; to: PolicyNode | undefined; ruleId: string }): ReactElement {
  const t = useT();
  const what = to ? `${t(NODE_TYPE_WORD[to.node_type]).toLowerCase()} ${to.node_key}` : t('an item');
  return (
    <VStack gap={2}>
      <HStack gap={3} vAlign="center" wrap="wrap">
        <Text type="body" weight="semibold">{`${t(EDGE_WORD[e.edge_type])}: ${to ? `${t(NODE_TYPE_WORD[to.node_type])} ${to.node_key}` : t('an item not in this list')}`}</Text>
        {to && <ReviewDot state={to.review_state} />}
        {e.review_state !== 'APPROVED' && <Text type="supporting" color="secondary">{t('The link itself is not reviewed')}</Text>}
      </HStack>
      {to && <Blockquote>{to.text}</Blockquote>}
      {to?.review_state === 'PROPOSED' && (
        <ReviewButtons bundle={bundle} item={{ kind: 'node', nodeType: to.node_type }} id={to.id} name={t('{what} of {id}', { what, id: ruleId })} />
      )}
      {e.review_state === 'PROPOSED' && (
        <ReviewButtons bundle={bundle} item={{ kind: 'edge' }} id={e.id} name={t('the link from {id} to {what}', { id: ruleId, what })} />
      )}
    </VStack>
  );
}
