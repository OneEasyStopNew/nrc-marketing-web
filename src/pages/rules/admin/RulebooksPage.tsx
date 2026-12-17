import { useMemo, useState, type ReactElement } from 'react';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { useRowLink } from '@/components/ui/rowOpens';
import { Heading, Text } from '@/components/ui/Text';
import { ToggleButton, ToggleButtonGroup } from '@astryxdesign/core/ToggleButton';
import { POLICY_LIST_SIZE, type BundleState, type PolicyBundleDetail } from '@/api/policyAdmin';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHead } from '@/components/ui/Card';
import { TERMS } from '@/config/help';
import { InfoTip } from '@/components/ui/InfoTip';
import { Alert, EmptyState, ListArea, ListPager, PageHeader } from '@/components/ui/Misc';
import { fmtDateTime } from '@/lib/utils';
import { useUrlChoice } from '@/lib/urlState';
import { QueryState } from '@/pages/shared/ui';
import { BundleStateDot, STATE_WORD } from './labels';
import { rulebookHref, SOURCES_PATH } from './paths';
import { PagedRows } from '@/components/ui/PagedRows';
import { useRulebookPage } from './useRulebooks';
import { useT } from '@/context/LanguageContext';

const STATES = Object.keys(STATE_WORD) as BundleState[];
const ANY = 'any';

/**
 * Rulebooks (NRC-20), "Active version first, others below" design: the rulebook
 * in use sits on top in its own card, and every other version is listed under
 * it, newest first, with a status filter. The API has no counts: when every
 * version fits on one page (the usual case) that page is counted and filtered
 * here; when there are more, the filter asks the server, the list moves a page
 * at a time, and the counts are hidden because they would be short.
 * Read-only here; the status buttons live on each version's page.
 */
export default function RulebooksPage(): ReactElement {
  const t = useT();
  // The status is in the address (?status=DRAFT), so Back and the links back return to it.
  const [picked, pick] = useUrlChoice<BundleState | typeof ANY>('status', ANY, [ANY, ...STATES]);
  const state = picked === ANY ? null : picked;
  const setState = (v: BundleState | null) => pick(v ?? ANY);
  // The newest page decides the mode: all of it fits (counted here), or the server pages and filters.
  const first = useRulebookPage(null, undefined);
  const counted = !!first.data && first.data.next_cursor == null;
  // Paged mode: the cursors of the pages seen so far, newest first; undefined is the newest page.
  const [cursors, setCursors] = useState<(number | undefined)[]>([undefined]);
  const paged = useRulebookPage(state, cursors[cursors.length - 1], true, POLICY_LIST_SIZE);
  const activeQuery = useRulebookPage('ACTIVE', undefined);
  const list = counted ? first : paged;
  const rows = useMemo(() => list.data?.items ?? [], [list.data]);
  const active = (counted ? rows : activeQuery.data?.items ?? []).find((b) => b.lifecycle_state === 'ACTIVE');
  const others = useMemo(() => rows.filter((b) => b.lifecycle_state !== 'ACTIVE'), [rows]);
  const shown = useMemo(() => (state && counted ? others.filter((b) => b.lifecycle_state === state) : others), [others, state, counted]);
  const columns = useMemo(() => rulebookColumns(t), [t]);
  const openRow = useRowLink(bundleHref);
  const next = paged.data?.next_cursor ?? undefined;
  // Read the next page ahead, so Next turns on only when that page has versions (14 Dec 2026).
  const ahead = useRulebookPage(state, next, !counted && next != null, POLICY_LIST_SIZE);
  const hasMore = next != null && !ahead.isPlaceholderData && (ahead.data?.items.length ?? 0) > 0;
  const choose = (v: BundleState | null) => { setState(v); setCursors([undefined]); };

  return (
    <VStack gap={6}>
      <PageHeader
        crumbs={[{ label: 'Rulebook', to: '/marketing/rules' }, { label: 'Rulebooks' }]}
        title="Rulebooks"
        description="Every version of the policy rulebook. Only one is active at a time; the others are drafts, waiting for review, or kept as history."
        actions={<Button variant="secondary" icon="doc" href={SOURCES_PATH} data-tour="policy-files-link" tip="The policy documents rulebooks are written from">Policy files</Button>}
      />
      <QueryState query={{ isPending: list.isPending, isError: list.isError, error: list.error, data: rows, refetch: list.refetch }} what="the rulebooks"
        empty={<EmptyState icon="doc" title="No rulebooks yet" description="Upload a policy source and create a draft to start the first rulebook." />}>
        {() => (
          <VStack gap={6}>
            {active
              ? <ActiveRulebook bundle={active} />
              : <Alert tone="waiting" title="No rulebook is active.">Validation cannot pass anything until a rulebook is activated.</Alert>}
            {others.length > 0 && (
              <Card aria-label="Other versions" data-tour="other-versions">
                <CardHead title="Other versions" info={TERMS.rules.status.meaning} badge={counted ? <Text type="body" color="secondary" hasTabularNumbers>{others.length}</Text> : undefined} />
                {/* Its own row: beside the title it would cover the title on a phone. */}
                <StatusFilter others={others} value={state} onChange={choose} counted={counted} />
                <ListArea
                  pager={!counted ? (
                    <ListPager page={cursors.length} pageSize={POLICY_LIST_SIZE} shown={rows.length} hasMore={hasMore} sizes={[POLICY_LIST_SIZE]} what="versions"
                      onPage={(n) => setCursors(n > cursors.length ? (hasMore && next != null ? [...cursors, next] : cursors) : cursors.slice(0, Math.max(1, n)))}
                      onPageSize={() => undefined} />
                  ) : null}>
                  {shown.length > 0
                    ? (
                      <PagedRows key={state ?? ANY} rows={shown} what="versions" size={POLICY_LIST_SIZE}>{(part) => (
                        <Table<PolicyBundleDetail> data={part} columns={columns} idKey="id" density="balanced" dividers="rows" hasHover plugins={{ open: openRow }} />
                      )}</PagedRows>
                    )
                    : <EmptyState icon="doc" kind="none" title="No versions with this status" description="Change or clear the filter."
                        action={<Button variant="secondary" onClick={() => choose(null)}>Clear filters</Button>} />}
                </ListArea>
              </Card>
            )}
          </VStack>
        )}
      </QueryState>
    </VStack>
  );
}

const bundleHref = (b: PolicyBundleDetail): string => rulebookHref(b.id);

/**
 * The rulebook in use, first and large. The green frame and stripe are the one
 * look Astryx cards cannot draw (data-active-rulebook in src/index.css).
 */
function ActiveRulebook({ bundle }: { bundle: PolicyBundleDetail }): ReactElement {
  const t = useT();
  const narrow = useMediaQuery('(max-width: 900px)');
  const facts = (
    <VStack gap={4} hAlign="start">
      <MetadataList>
        <MetadataListItem label={t('Rules')}><Text type="body" hasTabularNumbers>{bundle.rule_count}</Text></MetadataListItem>
        <MetadataListItem label={t('Activated')}>{bundle.activated_at ? fmtDateTime(bundle.activated_at) : t('Never')}</MetadataListItem>
      </MetadataList>
      <Link href={rulebookHref(bundle.id)}>{t('Open the active rules')}</Link>
    </VStack>
  );
  return (
    <AxCard data-card="" data-active-rulebook="" data-tour="active-rulebook" aria-label={t('Active rulebook')} padding={6}>
      <HStack gap={6} vAlign="stretch" wrap="wrap">
        <StackItem size="fill">
          <VStack gap={2}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <StatusDot variant="success" label={t('Active')} isPulsing />
              <Text type="label">{t('Active rulebook')}</Text>
              <InfoTip text={TERMS.rules.rulebook.meaning} label={t('What "{label}" means', { label: t(TERMS.rules.rulebook.term) })} />
              {bundle.is_synthetic && <Badge variant="neutral">Synthetic</Badge>}
            </HStack>
            <HStack gap={3} vAlign="end" wrap="wrap">
              <Heading level={2}>{t('Version {n}', { n: bundle.version })}</Heading>
              <Text type="body" color="secondary" wordBreak="break-word">{bundle.name}</Text>
            </HStack>
            <Text type="body" color="secondary">{t('Every brief, caption and image is checked against it.')}</Text>
          </VStack>
        </StackItem>
        {narrow ? <StackItem size="fill">{facts}</StackItem> : (
          <>
            <Divider orientation="vertical" />
            <StackItem><VStack width={280}>{facts}</VStack></StackItem>
          </>
        )}
      </HStack>
    </AxCard>
  );
}

/** Pills for the statuses the other versions have, each with its count (when every version is loaded). */
function StatusFilter({ others, value, onChange, counted }: {
  others: PolicyBundleDetail[];
  value: BundleState | null;
  onChange: (v: BundleState | null) => void;
  counted: boolean;
}): ReactElement {
  const t = useT();
  // Counted: the statuses on the page. Paged: every status, since the server filters.
  const present = counted ? STATES.filter((s) => others.some((b) => b.lifecycle_state === s)) : STATES.filter((s) => s !== 'ACTIVE');
  const count = (n: number) => (counted ? <Text type="supporting" color="secondary" hasTabularNumbers>{n}</Text> : null);
  // On a phone the statuses do not fit on one line: stacked, each keeps its whole word and count.
  const narrow = useMediaQuery('(max-width: 640px)');
  return (
    <ToggleButtonGroup type="single" label={t('Status')} size="sm" value={value ?? ANY} orientation={narrow ? 'vertical' : 'horizontal'}
      onChange={(v) => onChange(present.find((s) => s === v) ?? null)}>
      <ToggleButton value={ANY} label={counted ? t('Any status, {n}', { n: others.length }) : t('Any status')}>
        <HStack gap={2} vAlign="center">{t('Any status')}{count(others.length)}</HStack>
      </ToggleButton>
      {present.map((s) => {
        const n = others.filter((b) => b.lifecycle_state === s).length;
        const word = t(STATE_WORD[s][1]);
        return (
          <ToggleButton key={s} value={s} label={counted ? t('{word}, {n}', { word, n }) : word}>
            <HStack gap={2} vAlign="center">{word}{count(n)}</HStack>
          </ToggleButton>
        );
      })}
    </ToggleButtonGroup>
  );
}

function rulebookColumns(t: ReturnType<typeof useT>): TableColumn<PolicyBundleDetail>[] {
  return [
    {
      key: 'version', header: t('Version'), width: proportional(1, { minWidth: 120 }),
      renderCell: (b) => <Link href={rulebookHref(b.id)}>{t('Version {n}', { n: b.version })}</Link>,
    },
    { key: 'lifecycle_state', header: t('Status'), width: proportional(1, { minWidth: 160 }), renderCell: (b) => <BundleStateDot state={b.lifecycle_state} /> },
    { key: 'rule_count', header: t('Rules'), width: pixel(80), align: 'end', renderCell: (b) => <Text type="body" hasTabularNumbers>{b.rule_count}</Text> },
    {
      key: 'activated_at', header: t('Activated'), width: proportional(1, { minWidth: 150 }),
      renderCell: (b) => <Text type="body" color={b.activated_at ? 'primary' : 'secondary'}>{b.activated_at ? fmtDateTime(b.activated_at) : t('Never')}</Text>,
    },
    { key: 'updated_at', header: t('Last change'), width: proportional(1, { minWidth: 150 }), renderCell: (b) => <Text type="body" color="secondary">{fmtDateTime(b.updated_at)}</Text> },
  ];
}
