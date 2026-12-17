import { useMemo, useState, type ReactElement } from 'react';
import { useSearchParams } from 'react-router-dom';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Button } from '@/components/ui/Button';
import { useRowLink } from '@/components/ui/rowOpens';
import { Text } from '@/components/ui/Text';
import { useSession } from '@/auth/AuthProvider';
import type { AdRun, AdRunState } from '@/api/adRuns';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { ListFilters } from '@/components/ui/ListFilters';
import { EmptyState, ListArea, ListPager } from '@/components/ui/Misc';
import { ReadMore } from '@/components/ui/ReadMore';
import { Selector } from '@/components/ui/Selector';
import { DEFAULT_PAGE_SIZE } from '@/lib/listState';
import { fmtDateTime } from '@/lib/utils';
import { firstPage, newerPage, olderPage, type KeysetPage } from '@/pages/publications/listQuery';
import { QueryState } from '@/pages/shared/ui';
import { budgetWords, fmtCents, type Tr } from './adRunRules';
import { RunStateBadge, audienceWords, runHref } from './parts';
import { useAdRuns } from './useAdRuns';
import { Person } from '@/lib/people';
import { useT } from '@/context/LanguageContext';

const STATES: { value: AdRunState; label: string }[] = [
  { value: 'ACTIVE', label: 'Running' },
  { value: 'PAUSED', label: 'Paused' },
  { value: 'CREATING', label: 'Being created' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'UNKNOWN', label: 'Outcome not known' },
];
const isState = (v: string | null): v is AdRunState => STATES.some((s) => s.value === v);

/**
 * Every ad run of the organisation (GET /ad-runs), newest first. The API filters by state and study
 * and pages by keyset (no total, no search), so the list steps back and forth. The filters are kept in
 * the address; the page is not, because a page is only reachable through the pages before it.
 */
export function AdRunsList(): ReactElement {
  const { context } = useSession();
  const t = useT();
  const [params, setParams] = useSearchParams();
  const stateParam = params.get('state');
  const state = isState(stateParam) ? stateParam : undefined;
  const studyId = params.get('study') ?? undefined;
  const [size, setSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const listKey = `${state}|${studyId}|${size}`;
  const [paging, setPaging] = useState<{ key: string; at: KeysetPage }>(() => ({ key: listKey, at: firstPage() }));
  const at = paging.key === listKey ? paging.at : firstPage();
  const q = useAdRuns({ state, studyId, before: at.before, limit: size });
  // The next page is read ahead, with the key it gets when opened: Next turns on only if it has rows.
  const nextBefore = q.data?.next_before ?? undefined;
  const ahead = useAdRuns({ state, studyId, before: nextBefore, limit: size }, !!nextBefore);
  const hasMore = !!nextBefore && (ahead.data?.items.length ?? 0) > 0;
  const studyTitle = useMemo(() => new Map(context.studies.map((s) => [s.study_id, s.study_title])), [context.studies]);
  const columns = useMemo(() => runColumns(studyTitle, t), [studyTitle, t]);

  const setFilter = (key: 'state' | 'study', value: string | null) => setParams((p) => {
    const next = new URLSearchParams(p);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });
  const openRow = useRowLink(adRunHref);
  const active = (state ? 1 : 0) + (studyId ? 1 : 0);

  return (
    <Card aria-label={t('Ad runs')} data-tour="ads-runs">
      <CardHead title="Ad runs" icon="chart" />
      <CardBody>
        <VStack gap={4}>
          {/* The API has no search on ad runs yet: status and study are its only filters. */}
          <ListFilters search={null} active={active} onClear={active ? () => setParams(new URLSearchParams(), { replace: true }) : undefined}>
            <Selector label="Status" labelTooltip="Show only the ad runs in one status. Clear it to see every status." width="100%" value={state ?? null} hasClear placeholder="Any status"
              onChange={(v) => setFilter('state', v)} options={STATES} />
            <Selector label="Study" labelTooltip="Show only the ad runs of one study. Clear it to see every study." width="100%" value={studyId ?? null} hasClear placeholder="Any study"
              onChange={(v) => setFilter('study', v)}
              options={context.studies.map((s) => ({ value: s.study_id, label: s.study_title }))} />
          </ListFilters>
          <QueryState query={q} what="ad runs">
            {(page) => (page.items.length
              ? (
                <ListArea pager={(
                  <ListPager page={at.page} pageSize={size} shown={page.items.length} hasMore={hasMore} what="ad runs"
                    onPage={(n) => setPaging({ key: listKey, at: n > at.page ? (hasMore ? olderPage(at, page.next_before) : at) : newerPage(at) })}
                    onPageSize={setSize} />
                )}>
                  <Table<AdRun> data={page.items} columns={columns} idKey="ad_run_id" density="balanced" dividers="rows" hasHover plugins={{ open: openRow }} />
                </ListArea>
              )
              : <EmptyState icon="mega" title={active ? 'No ad runs match' : 'No ad runs'} description={active ? 'Change or clear the filters.' : 'Run an approved, published Facebook post as an ad to start one.'}
                  action={active ? <Button variant="secondary" onClick={() => setParams(new URLSearchParams(), { replace: true })}>Clear filters</Button> : undefined} />)}
          </QueryState>
        </VStack>
      </CardBody>
    </Card>
  );
}

const adRunHref = (r: AdRun): string => runHref(r.ad_run_id);

/** Every cell is two lines and each line keeps to one line with "…" and Read more, so every row is the same height. */
function runColumns(studyTitle: Map<string, string>, t: Tr): TableColumn<AdRun>[] {
  return [
    {
      key: 'ad_run_id', header: t('Ad'), width: proportional(3, { minWidth: 240 }),
      renderCell: (r) => (
        <VStack gap={0.5} hAlign="start" width="100%">
          <ReadMore><Link href={runHref(r.ad_run_id)}>{studyTitle.get(r.study_id) ?? t('Study not available to you')}</Link></ReadMore>
          <ReadMore type="supporting" color="secondary">{r.ad_run_id}</ReadMore>
        </VStack>
      ),
    },
    {
      key: 'state', header: t('Status'), width: proportional(2, { minWidth: 200 }),
      renderCell: (r) => {
        const note = r.pending_budget
          ? t('Budget change to {budget} waiting for approval', { budget: fmtCents(r.pending_budget.budget_amount, r.currency) })
          : r.state_message && r.state !== 'ACTIVE' ? r.state_message : null;
        return (
          <VStack gap={0.5} hAlign="start" width="100%">
            <HStack gap={1} wrap="wrap"><RunStateBadge run={r} /></HStack>
            <ReadMore type="supporting" color="secondary">{note ?? '\u00a0'}</ReadMore>
          </VStack>
        );
      },
    },
    {
      key: 'audience', header: t('Audience and budget'), width: proportional(2, { minWidth: 220 }),
      renderCell: (r) => (
        <VStack gap={0.5} width="100%">
          <ReadMore>{audienceWords(r.audience, t)}</ReadMore>
          <ReadMore type="supporting" color="secondary">{t('{budget} · {start} to {end}', { budget: budgetWords(r.budget_type, r.budget_amount, r.currency, t), start: fmtDateTime(r.start_at), end: fmtDateTime(r.end_at) })}</ReadMore>
        </VStack>
      ),
    },
    {
      key: 'created_at', header: t('Created'), width: pixel(170),
      renderCell: (r) => (
        <VStack gap={0.5} width="100%">
          <Text type="body" hasTabularNumbers maxLines={1}>{fmtDateTime(r.created_at)}</Text>
          <ReadMore type="supporting" color="secondary"><Person id={r.created_by} /></ReadMore>
        </VStack>
      ),
    },
  ];
}
