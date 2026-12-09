import { useMemo, useState, type ReactElement } from 'react';
import { useSearchParams } from 'react-router-dom';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { useSession } from '@/auth/AuthProvider';
import type { AdRun, AdRunState } from '@/api/adRuns';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { ListFilters } from '@/components/ui/ListFilters';
import { EmptyState, ListPager } from '@/components/ui/Misc';
import { Selector } from '@/components/ui/Selector';
import { useT } from '@/context/LanguageContext';
import { DEFAULT_PAGE_SIZE } from '@/lib/listState';
import { fmtDateTime } from '@/lib/utils';
import { firstPage, newerPage, olderPage, type KeysetPage } from '@/pages/publications/listQuery';
import { QueryState } from '@/pages/shared/ui';
import { budgetWords, fmtCents, type Tr } from './adRunRules';
import { RunStateBadge, audienceWords, runHref } from './parts';
import { useAdRuns } from './useAdRuns';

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
  const studyTitle = useMemo(() => new Map(context.studies.map((s) => [s.study_id, s.study_title])), [context.studies]);
  const columns = useMemo(() => runColumns(studyTitle, t), [studyTitle, t]);

  const setFilter = (key: 'state' | 'study', value: string | null) => setParams((p) => {
    const next = new URLSearchParams(p);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });
  const active = (state ? 1 : 0) + (studyId ? 1 : 0);

  return (
    <Card aria-label={t('Ad runs')} data-tour="ads-runs">
      <CardHead title={t('Ad runs')} icon="chart" />
      <CardBody>
        <VStack gap={4}>
          {/* The API has no search on ad runs yet: status and study are its only filters. */}
          <ListFilters search={null} active={active} onClear={active ? () => setParams(new URLSearchParams(), { replace: true }) : undefined}>
            <Selector label={t('Status')} width="100%" value={state ?? null} hasClear placeholder={t('Any status')}
              onChange={(v) => setFilter('state', v)} options={STATES.map((s) => ({ ...s, label: t(s.label) }))} />
            <Selector label={t('Study')} width="100%" value={studyId ?? null} hasClear placeholder={t('Any study')}
              onChange={(v) => setFilter('study', v)}
              options={context.studies.map((s) => ({ value: s.study_id, label: s.study_title }))} />
          </ListFilters>
          <QueryState query={q} what="ad runs">
            {(page) => (page.items.length
              ? (
                <VStack gap={4}>
                  <Table<AdRun> data={page.items} columns={columns} idKey="ad_run_id" density="balanced" dividers="rows" hasHover />
                  <ListPager page={at.page} pageSize={size} shown={page.items.length} hasMore={!!page.next_before} what="ad runs"
                    onPage={(n) => setPaging({ key: listKey, at: n > at.page ? olderPage(at, page.next_before) : newerPage(at) })}
                    onPageSize={setSize} />
                </VStack>
              )
              : <EmptyState icon="mega" title="No ad runs" description={active ? 'Try another status or study.' : 'Run an approved, published Facebook post as an ad to start one.'} />)}
          </QueryState>
        </VStack>
      </CardBody>
    </Card>
  );
}

function runColumns(studyTitle: Map<string, string>, t: Tr): TableColumn<AdRun>[] {
  return [
    {
      key: 'ad_run_id', header: t('Ad'), width: proportional(3, { minWidth: 240 }),
      renderCell: (r) => (
        <VStack gap={0.5} hAlign="start">
          <Link href={runHref(r.ad_run_id)}>{studyTitle.get(r.study_id) ?? t('Study not available to you')}</Link>
          <Text type="supporting" color="secondary" wordBreak="break-word">{r.ad_run_id}</Text>
        </VStack>
      ),
    },
    {
      key: 'state', header: t('Status'), width: proportional(2, { minWidth: 200 }),
      renderCell: (r) => (
        <VStack gap={1} hAlign="start">
          <HStack gap={1} wrap="wrap"><RunStateBadge run={r} /></HStack>
          {r.pending_budget && (
            <Text type="supporting" color="secondary">{t('Budget change to {budget} waiting for approval', { budget: fmtCents(r.pending_budget.budget_amount, r.currency) })}</Text>
          )}
          {r.state_message && r.state !== 'ACTIVE' && <Text type="supporting" color="secondary" wordBreak="break-word">{r.state_message}</Text>}
        </VStack>
      ),
    },
    {
      key: 'audience', header: t('Audience and budget'), width: proportional(2, { minWidth: 220 }),
      renderCell: (r) => (
        <VStack gap={0.5}>
          <Text type="body" wordBreak="break-word">{audienceWords(r.audience, t)}</Text>
          <Text type="supporting" color="secondary">{t('{budget} · {start} to {end}', { budget: budgetWords(r.budget_type, r.budget_amount, r.currency, t), start: fmtDateTime(r.start_at), end: fmtDateTime(r.end_at) })}</Text>
        </VStack>
      ),
    },
    {
      key: 'created_at', header: t('Created'), width: pixel(170),
      renderCell: (r) => (
        <VStack gap={0.5}>
          <Text type="body" hasTabularNumbers>{fmtDateTime(r.created_at)}</Text>
          <Text type="supporting" color="secondary" wordBreak="break-word">{r.created_by}</Text>
        </VStack>
      ),
    },
  ];
}
