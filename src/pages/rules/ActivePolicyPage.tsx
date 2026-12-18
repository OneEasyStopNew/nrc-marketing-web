import { useMemo, type ReactElement } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useSession } from '@/auth/AuthProvider';
import { Blockquote } from '@astryxdesign/core/Blockquote';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Grid } from '@astryxdesign/core/Grid';
import { Link } from '@astryxdesign/core/Link';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { rowOpens } from '@/components/ui/rowOpens';
import { useUrlChoice } from '@/lib/urlState';
import { LOOKS, LookSwitch, mustPassWord, type Look } from './ruleLook';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Selector } from '@/components/ui/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Heading, Text } from '@/components/ui/Text';
import { TextInput } from '@/components/ui/fields';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { useActivePolicy, type ActiveRule, type PolicyBundle } from '@/api/policy';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { InfoTip } from '@/components/ui/InfoTip';
import { EmptyState, ListArea, ListPager, PageHeader, SkeletonRows } from '@/components/ui/Misc';
import { TERMS } from '@/config/help';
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
import { Person } from '@/lib/people';
import { useT } from '@/context/LanguageContext';

/**
 * Rules (NRC-20 demo slice): the tenant's active policy, read-only. Shows the
 * bundle version and every rule with its severity, mandatory status and the
 * clause it comes from, worded exactly as the API supplies it. No editing,
 * upload or activation here; policy roles manage rulebooks under Rulebooks.
 */
export default function ActivePolicyPage(): ReactElement {
  const t = useT();
  const policy = useActivePolicy();
  const rulebooks = useCanReadRulebooks();
  const { context } = useSession();
  const state = policyLoadState(policy, !!context.active_policy);

  return (
    <VStack gap={8}>
      <section aria-label={t('About this page')} data-tour="rules-intro">
        <PageHeader
          title="Rulebook"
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
  return (
    <Card aria-label="Policy setup required">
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
  // Cards or a short list (client review, 16 Dec 2026); in the address, so it stays after a refresh.
  const [look, setLook] = useUrlChoice<Look>('look', 'grid', LOOKS);
  const mandatoryCount = p.rules.filter((r) => r.mandatory).length;
  // The open rule lives in the address too, so a rule's details can be shared by link.
  const openRule = params.get('rule');
  const setOpenRule = (id: string | null): void => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (id) next.set('rule', id); else next.delete('rule');
    return next;
  });
  const lineColumns = ruleLines(setOpenRule, t);
  const linePlugins = { open: rowOpens<RuleLine>((r) => setOpenRule(r.rule_id), { hasLink: true }) };

  return (
    <>
      <Card aria-label="Active policy" data-tour="active-policy">
          <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
            <HStack gap={3} vAlign="center" wrap="wrap">
              <HStack gap={1} vAlign="center">
                <Text type="label" color="secondary">{t('Active policy')}</Text>
                <InfoTip text={TERMS.rules.activePolicy.meaning} label={t('What "{label}" means', { label: t(TERMS.rules.activePolicy.term) })} />
              </HStack>
              <Heading level={2}>{stagingLabel(p.name)}</Heading>
              <HStack gap={1.5} vAlign="center">
                <StatusDot variant="success" label={t('Active')} isPulsing />
                <Text type="body" weight="medium">{t('Active')}</Text>
              </HStack>
              {p.is_synthetic && (
                <HStack gap={1} vAlign="center">
                  <Badge variant="waiting">Synthetic</Badge>
                  <InfoTip text={TERMS.rules.synthetic.meaning} label={t('What "{label}" means', { label: t(TERMS.rules.synthetic.term) })} />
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
                {fmtDateTime(p.approved_at)} {t('by')} <Person id={p.approved_by} />
              </Text>
            </MetadataListItem>
            <MetadataListItem label={t('Rules')}>
              <Text type="body">
                {p.rules.length}, {mandatoryCount} {t('must pass')}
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
                <Text type="body" weight="semibold">{t('Synthetic staging rules.')}</Text> {t('Not the approved IPB rules. Do not rely on them for real content.')}
              </Text>
            </HStack>
          )}
      </Card>

      <VStack gap={4}>
        <SectionTitle
          title="Rules in this policy"
          description="A failed must-pass rule fails validation. A failed optional rule needs a person to decide."
        />
        <HStack gap={3} vAlign="start" wrap="wrap" data-tour="rule-filters">
          <VStack width={240} maxWidth="100%">
            <TextInput
              label="Search rules"
              plain
              type="search"
              placeholder="ID, wording or clause"
              value={filter.search}
              onChange={(v) => set('search', v)}
              hasClear
              startIcon={<Icon name="search" />}
            />
          </VStack>
          <Selector
            label="Severity"
            labelTooltip={TERMS.rules.severity.meaning}
            value={filter.severity}
            onChange={(v) => set('severity', isSeverityFilter(v) ? v : 'any')}
            options={[
              { value: 'any', label: 'Any severity' },
              { value: 'critical', label: 'Critical' },
              { value: 'major', label: 'Major' },
              { value: 'minor', label: 'Minor' },
            ]}
          />
          <Selector
            label="Must pass"
            labelTooltip={TERMS.rules.mandatory.meaning}
            value={filter.mandatory}
            onChange={(v) => set('mandatory', isMandatoryFilter(v) ? v : 'any')}
            options={[
              { value: 'any', label: 'Must pass and optional' },
              { value: 'mandatory', label: 'Must pass only' },
              { value: 'optional', label: 'Optional only' },
            ]}
          />
          <Text type="supporting" color="secondary">
            <span role="status">
              {t('Showing {shown} of {total} rules', { shown: rows.length, total: p.rules.length })}
            </span>
          </Text>
          <StackItem size="fill">{null}</StackItem>
          <LookSwitch look={look} onChange={setLook} />
        </HStack>
        {rows.length ? (
          <ListArea
            pager={rows.length > pageSize ? (
              <ListPager page={shown.page} pageSize={pageSize} total={rows.length} what="rules"
                onPage={(n) => setPaging(n, pageSize)} onPageSize={(n) => setPaging(1, n)} />
            ) : null}>
            {look === 'grid' ? (
              <Grid columns={{ minWidth: 340, max: 2 }} gap={4}>
                {shown.items.map((r, i) => (
                  <RuleCard key={r.rule_id} rule={r} first={i === 0} onOpen={() => setOpenRule(r.rule_id)} />
                ))}
              </Grid>
            ) : <Table<RuleLine> data={shown.items.map((r) => ({ ...r }))} columns={lineColumns} idKey="rule_id" density="balanced" dividers="rows" hasHover plugins={linePlugins} />}
          </ListArea>
        ) : (
          <EmptyState
            icon="doc"
            kind="none"
            title="No rules match"
            description="Try another search or filter."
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

type RuleLine = ActiveRule & Record<string, unknown>;
const ruleLines = (onOpen: (id: string) => void, t: ReturnType<typeof useT>): TableColumn<RuleLine>[] => [
  { key: 'rule_id', header: t('Rule'), width: pixel(130), renderCell: (r) => <Text type="code" color="secondary">{r.rule_id}</Text> },
  { key: 'title', header: t('What it says'), width: proportional(4, { minWidth: 240 }), renderCell: (r) => <Link onClick={() => onOpen(r.rule_id)}>{r.title}</Link> },
  { key: 'severity', header: t('Severity'), width: pixel(120), renderCell: (r) => <SeverityBadge value={r.severity} /> },
  { key: 'mandatory', header: t('Must pass'), width: pixel(120), renderCell: (r) => <Text type="body">{r.mandatory ? t('Yes') : t('Optional')}</Text> },
];

/** One rule. Title, requirement, clause and excerpt are rendered exactly as supplied. */
function RuleCard({ rule: r, first, onOpen }: { rule: ActiveRule; first: boolean; onOpen: () => void }): ReactElement {
  const t = useT();
  return (
    <Card aria-label={t('Rule {id}', { id: r.rule_id })} data-tour={first ? 'rule-card' : undefined}>
      <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
        <Text type="code" color="secondary">
          {r.rule_id} · {t('rule version')} {r.rule_version}
        </Text>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <SeverityBadge value={r.severity} />
          <Badge variant="neutral">{mustPassWord(r.mandatory)}</Badge>
        </HStack>
      </HStack>
      <Heading level={3}>{r.title}</Heading>
      {/* Shown only when it says more than the title; the wording itself is never changed. */}
      {r.requirement.trim() !== r.title.trim() && <Text type="body">{r.requirement}</Text>}
      <MetadataList>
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
