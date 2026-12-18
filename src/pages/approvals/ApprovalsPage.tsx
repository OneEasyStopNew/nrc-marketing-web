import { useMemo, type ReactElement } from 'react';
import { Route, Routes } from 'react-router-dom';
import { useRowLink } from '@/components/ui/rowOpens';
import { DateRangeInput, TextInput } from '@/components/ui/fields';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Table, pixel, proportional, useTableSortable, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@/components/ui/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { APPROVAL_SORTS, ApprovalCheck, type ApprovalRequest, type ApprovalSort } from '@/api/workspace';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { DATE_PRESETS, ListFilters, rangeOf, useListSearch } from '@/components/ui/ListFilters';
import { EmptyState, ListArea, ListPager, PageHeader, Tabs } from '@/components/ui/Misc';
import { Selector } from '@/components/ui/Selector';
import { TERMS } from '@/config/help';
import { useUrlList, type SortEntry } from '@/lib/listState';
import { useApprovalSearch } from '@/pages/shared/queries';
import { InDevelopment, QueryState, ReviewBadge, ValidationBadge, reviewWord, useInDevelopment, validationWord } from '@/pages/shared/ui';
import { approvalQueryOf, reviewHref, QUEUE_DATE_KEYS, QUEUE_FILTER_KEYS, VIEW_STATES, viewCount, VIEWS, type View } from './queueList';
import PostReview from './PostReview';
import { PostTitleLink } from '@/pages/shared/PostTitleLink';
import { Person } from '@/lib/people';
import { useT } from '@/context/LanguageContext';
import type { Tx } from '@/pages/create/tx';

/**
 * The review queue at /marketing/approvals (POST /approvals/search, NRC-23) and the review of one
 * post at /marketing/approvals/post/:creativeId (NRC-12). A row opens the post's review page: the
 * decision is recorded there, on the approval manifest of exactly what would be published.
 * Reviews have no due date yet (due_at is always null), so the queue shows none.
 */
export default function ApprovalsPage(): ReactElement {
  return (
    <Routes>
      <Route path="post/:creativeId" element={<PostReview />} />
      <Route path="client-post/:creativeId" element={<PostReview kind="client_creative" />} />
      <Route path="*" element={<ApprovalsQueue />} />
    </Routes>
  );
}

function ApprovalsQueue(): ReactElement {
  const approvalsInDev = useInDevelopment('approvals');
  // Formal approvals are outside the current demo (config/inDevelopment.ts).
  if (approvalsInDev) {
    return (
      <VStack gap={8}>
        <PageHeader title="Needs approval" description="Review posts before they can be published. Approval binds to the exact version you see." />
        <InDevelopment feature="Approvals" description="Reviewing posts and recording approval decisions is being built and will be available soon." />
      </VStack>
    );
  }
  return <Queue />;
}

/* ---------- Queue ---------- */

function Queue() {
  const t = useT();
  const list = useUrlList({ filters: QUEUE_FILTER_KEYS, dates: QUEUE_DATE_KEYS, sorts: APPROVAL_SORTS, defaultSort: DEFAULT_SORT });
  const { setPage, setSort, setFilters } = list;
  // The tab is in the address (?view=decided), so Back and the links back return to it.
  const view: View = (VIEWS as readonly string[]).includes(list.filters.view ?? '') ? list.filters.view as View : 'waiting';
  const { search, setSearch, settled } = useListSearch(setPage);
  const approvals = useApprovalSearch(approvalQueryOf({ view, filters: list.filters, search: settled, page: list.page, pageSize: list.pageSize, sort: list.sort }));
  const page = approvals.data;
  const rows = page?.items ?? [];
  const sortPlugin = useTableSortable<ApprovalRequest>({ sort: [list.sort], onSortChange: (st) => setSort(asApprovalSort(st[0])), allowUnsortedState: false });
  const openRow = useRowLink(requestHref);
  const plugins = useMemo(() => ({ open: openRow, sort: sortPlugin }), [openRow, sortPlugin]);
  const columns = useMemo(() => queueColumns(t), [t]);
  const datePresets = useMemo(() => DATE_PRESETS.map((p) => ({ ...p, label: t(p.label) })), [t]);
  const active = (['decision', 'check'] as const).filter((k) => list.filters[k]).length + (list.filters.submitted_from ? 1 : 0);
  const filtered = !!settled.trim() || active > 0;
  const clearFilters = () => {
    setSearch('');
    setFilters({ decision: undefined, check: undefined, submitted_from: undefined, submitted_to: undefined });
  };
  const waiting = viewCount(page?.counts, 'waiting');

  return (
    <VStack gap={8}>
      <PageHeader title="Needs approval" description="Review posts before they can be published. Approval binds to the exact version you see." info={t(TERMS.approvals.exactVersion.meaning)} />
      <VStack gap={4}>
        <Tabs<View> data-tour="queue-tabs" value={view} onChange={(v) => setFilters({ view: v === 'waiting' ? undefined : v, decision: undefined })} tabs={[
          { id: 'waiting', label: 'Waiting for review', count: waiting, attention: !!waiting },
          { id: 'decided', label: 'Decided', count: viewCount(page?.counts, 'decided') },
          { id: 'stale', label: 'Out of date', count: viewCount(page?.counts, 'stale') },
        ]} />
        <ListFilters data-tour="queue-search" active={active} onClear={filtered ? clearFilters : undefined}
          search={<TextInput label="Search the queue" labelTooltip="Find a request by post, caption, study or person. Type a few letters." type="search" placeholder="Post, study or person" value={search} onChange={setSearch} hasClear
            startIcon={<Icon name="search" />} />}>
          {view === 'decided' && (
            <Selector label="Decision" plain width="100%" hasClear placeholder="Any decision" value={list.filters.decision ?? null}
              options={VIEW_STATES.decided.map((v) => ({ value: v, label: t(reviewWord(v)) }))}
              onChange={(v) => setFilters({ decision: v ?? undefined })} />
          )}
          <Selector label="Check result" plain width="100%" hasClear placeholder="Any result" value={list.filters.check ?? null}
            options={ApprovalCheck.options.map((v) => ({ value: v, label: t(validationWord(v)) }))}
            onChange={(v) => setFilters({ check: v ?? undefined })} />
          <DateRangeInput label="Submitted" plain width="100%" placeholder="Any date" presets={datePresets}
            value={rangeOf(list.filters.submitted_from, list.filters.submitted_to)}
            onChange={(r) => setFilters({ submitted_from: r?.start, submitted_to: r?.end })} />
        </ListFilters>
        <section aria-label={t('Review queue')} data-tour="queue-list">
          <QueryState query={approvals} what="the review queue">
            {() => rows.length && page
              ? (
                <ListArea pager={<ListPager page={page.page} pageSize={page.page_size} total={page.total} what="requests" onPage={setPage} onPageSize={list.setPageSize} />}>
                  <Table<ApprovalRequest> data={rows} columns={columns} idKey="approval_id" density="balanced" dividers="rows" hasHover plugins={plugins} />
                </ListArea>
              )
              : filtered
                ? <EmptyState icon="search" title="No requests match" description="Change or clear the filters, or look in another tab."
                    action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>} />
                : <EmptyState icon="check" title={view === 'waiting' ? 'Nothing waiting for review' : 'Nothing here'} />}
          </QueryState>
        </section>
      </VStack>
    </VStack>
  );
}

const requestHref = (a: ApprovalRequest): string => reviewHref(a.creative_id);
const DEFAULT_SORT: SortEntry<ApprovalSort> = { sortKey: 'submitted_at', direction: 'descending' };
/** A header click's sort, if it is a column the server can sort by. */
const asApprovalSort = (e: { sortKey: string; direction: SortEntry['direction'] } | undefined): SortEntry<ApprovalSort> | undefined =>
  e && (APPROVAL_SORTS as readonly string[]).includes(e.sortKey) ? { sortKey: e.sortKey as ApprovalSort, direction: e.direction } : undefined;

const queueColumns = (t: Tx): TableColumn<ApprovalRequest>[] => [
  {
    key: 'caption', header: t('Post'), width: proportional(3, { minWidth: 220 }), sortable: { sortKey: 'creative_id' },
    renderCell: (a) => (
      <VStack gap={0.5}>
        <PostTitleLink post={a} version={a.creative_version} href={reviewHref(a.creative_id)} />
        <Text type="supporting" color="secondary" maxLines={2}>{a.caption}</Text>
      </VStack>
    ),
  },
  { key: 'submitted_by', header: t('Submitted'), width: pixel(170), sortable: { sortKey: 'submitted_at' }, renderCell: (a) => <VStack gap={0.5}><Text type="body"><Person id={a.submitted_by} name={a.submitted_by_name} /></Text><Timestamp value={a.submitted_at} format="relative" type="supporting" color="secondary" /></VStack> },
  { key: 'validation', header: t('Validation'), width: pixel(150), renderCell: (a) => <ValidationBadge value={a.validation.is_current ? a.validation.outcome : 'STALE'} /> },
  {
    key: 'state', header: t('Status'), width: pixel(170),
    // "For ad": the approval was marked "Post for ad" (API #81).
    renderCell: (a) => (
      <HStack gap={1} wrap="wrap">
        <ReviewBadge value={a.state} />
        {a.post_for_ad && <Badge variant="brand">For ad</Badge>}
      </HStack>
    ),
  },
];

