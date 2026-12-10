import { useMemo, type ReactElement } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useSession } from '@/auth/AuthProvider';
import { Blockquote } from '@astryxdesign/core/Blockquote';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Selector } from '@/components/ui/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { useActivePolicy, type ActiveRule, type PolicyBundle } from '@/api/policy';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { InfoTip } from '@/components/ui/InfoTip';
import { EmptyState, ListPager, PageHeader, SkeletonRows } from '@/components/ui/Misc';
import { TERMS } from '@/config/help';
import { useT } from '@/context/LanguageContext';
import { DEFAULT_PAGE_SIZE, pageOf, readPage, readPageSize } from '@/lib/listState';
import { fmtDateTime, stagingLabel } from '@/lib/utils';
import { GATE_LABEL, QueryState, SectionTitle, SeverityBadge } from '@/pages/shared/ui';
import {
  filterFromParams,
  filterRules,
  inputsLabel,
  isFiltered,
  isMandatoryFilter,
  isSeverityFilter,
  labelFor,
  NO_FILTER,
  paramsWithFilter,
  POLICY_STATUS_TEXT,
  policyLoadState,
  type PolicyFilter,
} from './activePolicy';
import { RULEBOOKS_PATH } from './admin/paths';
import { RuleDetailDrawer } from './RuleDetailDrawer';
import { useCanReadRulebooks } from './admin/useRulebooks';

/**
 * Rules (NRC-20 demo slice): the tenant's active policy, read-only. Shows the
 * bundle version and every rule with its severity, mandatory status and the
 * clause it comes from, worded exactly as the API supplies it. No editing,
 * upload or activation here; policy roles manage rulebooks under Rulebooks.
 */
export default function ActivePolicyPage(): ReactElement {
  const policy = useActivePolicy();
  const rulebooks = useCanReadRulebooks();
  const { context } = useSession();
  const state = policyLoadState(policy, !!context.active_policy);
  const t = useT();

  return (
    <VStack gap={8}>
      <section aria-label={t('About this page')} data-tour="rules-intro">
        <PageHeader
          title="Rules"
          description="The active policy that every brief, caption and image is checked against. Read-only."
          actions={rulebooks ? <Button variant="secondary" href={RULEBOOKS_PATH} data-tour="rulebooks-link" tip="Open every version of the rulebook, including drafts and history">Rulebooks</Button> : undefined}
        />
      </section>
      {state === 'loading' ? (
        <Loading />
      ) : state === 'setup_required' ? (
        <SetupRequired />
      ) : (
        <QueryState query={policy} what="the active policy">
          {(p) => <PolicyView policy={p} />}
        </QueryState>
      )}
      {/* Mounted for the page's whole life so each state change is announced. */}
      <VisuallyHidden>
        <span role="status" aria-live="polite">
          {t(POLICY_STATUS_TEXT[state])}
        </span>
      </VisuallyHidden>
    </VStack>
  );
}

function Loading(): ReactElement {
  return (
    <VStack gap={6}>
      <Card>
        <SkeletonRows rows={3} />
      </Card>
      <Card>
        <SkeletonRows rows={5} />
      </Card>
    </VStack>
  );
}

/** No approved policy: validation cannot run. A setup gap, never "no violations". */
function SetupRequired(): ReactElement {
  const t = useT();
  return (
    <Card aria-label={t('Policy setup required')}>
      <EmptyState
        icon="shield"
        title="Policy setup required"
        description="This organisation has no active policy, so posts cannot be validated against it yet. Ask your policy administrator to approve a policy."
      />
    </Card>
  );
}

export function PolicyView({ policy: p }: { policy: PolicyBundle }): ReactElement {
  const t = useT();
  // Filters live in the URL: a filtered view can be shared and survives going to Rulebooks and back.
  const [params, setParams] = useSearchParams();
  const filter = useMemo(() => filterFromParams(params), [params]);
  const rows = useMemo(() => filterRules(p.rules, filter), [p.rules, filter]);
  // The whole policy comes in one answer, so it is cut into pages here; the page and size live in the address too.
  const pageSize = readPageSize(params.get('size'));
  const shown = pageOf(rows, readPage(params.get('page')), pageSize);
  const setPaging = (page: number, size: number): void => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (page > 1) next.set('page', String(page)); else next.delete('page');
    if (size === DEFAULT_PAGE_SIZE) next.delete('size'); else next.set('size', String(size));
    return next;
  }, { replace: true });
  const setFilter = (f: PolicyFilter): void => setParams((prev) => paramsWithFilter(prev, f), { replace: true });
  const set = <K extends keyof PolicyFilter>(k: K, v: PolicyFilter[K]): void => setFilter({ ...filter, [k]: v });
  const mandatoryCount = p.rules.filter((r) => r.mandatory).length;
  // The open rule lives in the address too, so a rule's details can be shared by link.
  const openRule = params.get('rule');
  const setOpenRule = (id: string | null): void => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (id) next.set('rule', id); else next.delete('rule');
    return next;
  });

  return (
    <>
      <Card aria-label={t('Active policy')} data-tour="active-policy">
          <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
            <HStack gap={3} vAlign="center" wrap="wrap">
              <HStack gap={1} vAlign="center">
                <Text type="label" color="secondary">{t('Active policy')}</Text>
                <InfoTip text={t(TERMS.rules.activePolicy.meaning)} label={t('What "{label}" means', { label: t(TERMS.rules.activePolicy.term) })} />
              </HStack>
              <Heading level={2}>{stagingLabel(p.name)}</Heading>
              <HStack gap={1.5} vAlign="center">
                <StatusDot variant="success" label={t('Active')} />
                <Text type="body" weight="medium">{t('Active')}</Text>
              </HStack>
              {p.is_synthetic && (
                <HStack gap={1} vAlign="center">
                  <Badge variant="waiting">Synthetic</Badge>
                  <InfoTip text={t(TERMS.rules.synthetic.meaning)} label={t('What "{label}" means', { label: t(TERMS.rules.synthetic.term) })} />
                </HStack>
              )}
            </HStack>
            <Text type="supporting" color="secondary">{t('New validation runs use this version.')}</Text>
          </HStack>
          <MetadataList orientation="horizontal">
            <MetadataListItem label={t('Version')}>
              <Text type="body">{t('Version {n}', { n: p.version })}</Text>
            </MetadataListItem>
            <MetadataListItem label={t('Approved')}>
              <Text type="body">
                {t('{date} by {name}', { date: fmtDateTime(p.approved_at), name: p.approved_by })}
              </Text>
            </MetadataListItem>
            <MetadataListItem label={t('Rules')}>
              <Text type="body">
                {t('{n}, {m} mandatory', { n: p.rules.length, m: mandatoryCount })}
              </Text>
            </MetadataListItem>
            <MetadataListItem label={t('Source')}>
              <Text type="body">{p.source_ref}</Text>
            </MetadataListItem>
          </MetadataList>
          {p.is_synthetic && (
            <HStack gap={2} vAlign="center">
              <Icon name="alert-circle" color="warning" />
              <Text type="body">
                <Text type="body" weight="semibold">{t('Synthetic staging rules.')}</Text>{' '}{t('Not the approved IPB rules. Do not rely on them for real content.')}
              </Text>
            </HStack>
          )}
      </Card>

      <VStack gap={4}>
        <SectionTitle
          title="Rules in this policy"
          description="A failed mandatory rule fails validation. A failed optional rule needs a person to decide."
        />
        <HStack gap={3} vAlign="center" wrap="wrap" data-tour="rule-filters">
          <StackItem size="fill">
            <TextInput
              label={t('Search rules')}
              isLabelHidden
              type="search"
              placeholder={t('Search by ID, wording or clause')}
              value={filter.search}
              onChange={(v) => set('search', v)}
              hasClear
              startIcon={<Icon name="search" />}
            />
          </StackItem>
          <Selector
            label={t('Severity')}
            isLabelHidden
            value={filter.severity}
            onChange={(v) => set('severity', isSeverityFilter(v) ? v : 'any')}
            options={[
              { value: 'any', label: t('Any severity') },
              { value: 'critical', label: t('Critical') },
              { value: 'major', label: t('Major') },
              { value: 'minor', label: t('Minor') },
            ]}
          />
          <InfoTip text={t(TERMS.rules.severity.meaning)} label={t('What "{label}" means', { label: t(TERMS.rules.severity.term) })} />
          <Selector
            label={t('Mandatory')}
            isLabelHidden
            value={filter.mandatory}
            onChange={(v) => set('mandatory', isMandatoryFilter(v) ? v : 'any')}
            options={[
              { value: 'any', label: t('Mandatory and optional') },
              { value: 'mandatory', label: t('Mandatory only') },
              { value: 'optional', label: t('Optional only') },
            ]}
          />
          <InfoTip text={t(TERMS.rules.mandatory.meaning)} label={t('What "{label}" means', { label: t(TERMS.rules.mandatory.term) })} />
          <Text type="supporting" color="secondary">
            <span role="status">
              {t('Showing {shown} of {total} rules', { shown: rows.length, total: p.rules.length })}
            </span>
          </Text>
        </HStack>
        {rows.length ? (
          <VStack gap={4}>
            {shown.items.map((r, i) => (
              <RuleCard key={r.rule_id} rule={r} first={i === 0} onOpen={() => setOpenRule(r.rule_id)} />
            ))}
            {rows.length > pageSize && (
              <ListPager page={shown.page} pageSize={pageSize} total={rows.length} what="rules"
                onPage={(n) => setPaging(n, pageSize)} onPageSize={(n) => setPaging(1, n)} />
            )}
          </VStack>
        ) : (
          <EmptyState
            icon="doc"
            kind="none"
            title="No rules match"
            description="Try another search, severity or mandatory filter."
            action={
              isFiltered(filter) ? (
                <Button variant="secondary" size="sm" onClick={() => setFilter(NO_FILTER)}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        )}
      </VStack>
      {openRule && <RuleDetailDrawer bundleId={p.policy_bundle_id} ruleId={openRule} onClose={() => setOpenRule(null)} />}
    </>
  );
}

/** One rule. Title, requirement, clause and excerpt are rendered exactly as supplied. */
function RuleCard({ rule: r, first, onOpen }: { rule: ActiveRule; first: boolean; onOpen: () => void }): ReactElement {
  const t = useT();
  return (
    <Card aria-label={t('Rule {id}', { id: r.rule_id })} data-tour={first ? 'rule-card' : undefined}>
      <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
        <Text type="code" color="secondary">
          {t('{id} · rule version {n}', { id: r.rule_id, n: r.rule_version })}
        </Text>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <SeverityBadge value={r.severity} />
          {r.mandatory ? <Badge variant="regulatory">Mandatory</Badge> : <Badge variant="neutral">Optional</Badge>}
        </HStack>
      </HStack>
      <Heading level={3}>{r.title}</Heading>
      {/* Shown only when it says more than the title; the wording itself is never changed. */}
      {r.requirement.trim() !== r.title.trim() && <Text type="body">{r.requirement}</Text>}
      <MetadataList orientation="horizontal">
        <MetadataListItem label={t('Clause')}>
          <Text type="body">{r.source.clause}</Text>
        </MetadataListItem>
        <MetadataListItem label={t('Source document')}>
          <Text type="code">{r.source.source_id}</Text>
        </MetadataListItem>
        <MetadataListItem label={t('Applies to')}>
          <Text type="body">{inputsLabel(r.applies_to, t)}</Text>
        </MetadataListItem>
        <MetadataListItem label={t('Check area')}>
          <Text type="body">{t(labelFor(GATE_LABEL, r.gate))}</Text>
        </MetadataListItem>
      </MetadataList>
      {r.source.excerpt && <Blockquote>{r.source.excerpt}</Blockquote>}
      <HStack gap={2}>
        <Button variant="secondary" size="sm" aria-label={t('Details of {id}', { id: r.rule_id })} onClick={onOpen}>Details</Button>
      </HStack>
    </Card>
  );
}
