import { listHref } from '@/lib/urlState';
import { useUrlList, type SortEntry } from '@/lib/listState';
import { useMemo, type ReactElement } from 'react';
import { DateRangeInput } from '@astryxdesign/core/DateRangeInput';
import { Selector } from '@/components/ui/Selector';
import { ChannelLabel } from '@/components/ui/PlatformLogo';
import { Route, Routes, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Grid } from '@astryxdesign/core/Grid';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Table, pixel, proportional, useTableSortable, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { creativesApi } from '@/api/creatives';
import { fieldMessagesOf, isApiError } from '@/api/errors';
import { APPROVAL_SORTS, ApprovalCheck, workspaceApi, type ApprovalRequest, type ApprovalSort, type Decision } from '@/api/workspace';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Card } from '@/components/ui/Card';
import { Alert, EmptyState, ListPager, PageHeader, Tabs } from '@/components/ui/Misc';
import { DATE_PRESETS, ListFilters, rangeOf, useListSearch } from '@/components/ui/ListFilters';
import { useToast } from '@/components/ui/Toast';
import { imageAltForBrief } from '@/components/media/imageAlt';
import { fmtDateTime } from '@/lib/utils';
import { PostPreview } from '@/pages/create/parts';
import { InfoTip } from '@/components/ui/InfoTip';
import { TERMS } from '@/config/help';
import { useApprovalSearch, useWorkspaceMutation } from '@/pages/shared/queries';
import { InDevelopment, QueryState, ReviewBadge, ValidationBadge, reviewWord, useInDevelopment, validationWord } from '@/pages/shared/ui';
import { approvalQueryOf, QUEUE_DATE_KEYS, QUEUE_FILTER_KEYS, VIEW_STATES, viewCount, VIEWS, type View } from './queueList';
import { DecisionBar } from './DecisionBar';
import PostReview from './PostReview';

/**
 * /marketing/approvals/post/:creativeId (review of one post, on the real API: NRC-12), and the
 * queue at /marketing/approvals with /marketing/approvals/:id (still dummy data, behind the
 * "approvals" flag, until the backend lists the posts waiting for review).
 */
export default function ApprovalsPage(): ReactElement {
  return (
    <Routes>
      <Route path="post/:creativeId" element={<PostReview />} />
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
        <PageHeader title="Approvals" description="Review posts before they can be published. Approval binds to the exact version you see." />
        <InDevelopment feature="Approvals" description="Reviewing posts and recording approval decisions is being built and will be available soon." />
      </VStack>
    );
  }
  return (
    <Routes>
      <Route index element={<Queue />} />
      <Route path=":approvalId" element={<Review />} />
    </Routes>
  );
}

/* ---------- Queue ---------- */

function Queue() {
  const list = useUrlList({ filters: QUEUE_FILTER_KEYS, dates: QUEUE_DATE_KEYS, sorts: APPROVAL_SORTS, defaultSort: DEFAULT_SORT });
  const { setPage, setSort, setFilters } = list;
  // The tab is in the address (?view=decided), so Back and the links back return to it.
  const view: View = (VIEWS as readonly string[]).includes(list.filters.view ?? '') ? list.filters.view as View : 'waiting';
  const { search, setSearch, settled } = useListSearch(setPage);
  const approvals = useApprovalSearch(approvalQueryOf({ view, filters: list.filters, search: settled, page: list.page, pageSize: list.pageSize, sort: list.sort }));
  const page = approvals.data;
  const rows = page?.items ?? [];
  const sortPlugin = useTableSortable<ApprovalRequest>({ sort: [list.sort], onSortChange: (st) => setSort(asApprovalSort(st[0])), allowUnsortedState: false });
  const plugins = useMemo(() => ({ sort: sortPlugin }), [sortPlugin]);
  const active = (['decision', 'check'] as const).filter((k) => list.filters[k]).length + (list.filters.submitted_from ? 1 : 0);
  const filtered = !!settled.trim() || active > 0;
  const clearFilters = () => {
    setSearch('');
    setFilters({ decision: undefined, check: undefined, submitted_from: undefined, submitted_to: undefined });
  };
  const waiting = viewCount(page?.counts, 'waiting');

  return (
    <VStack gap={8}>
      <PageHeader title="Approvals" description="Review posts before they can be published. Approval binds to the exact version you see." info={TERMS.approvals.exactVersion.meaning} />
      <VStack gap={4}>
        <Tabs<View> data-tour="queue-tabs" value={view} onChange={(v) => setFilters({ view: v === 'waiting' ? undefined : v, decision: undefined })} tabs={[
          { id: 'waiting', label: 'Waiting for review', count: waiting, attention: !!waiting },
          { id: 'decided', label: 'Decided', count: viewCount(page?.counts, 'decided') },
          { id: 'stale', label: 'Out of date', count: viewCount(page?.counts, 'stale') },
        ]} />
        <ListFilters data-tour="queue-search" active={active} onClear={filtered ? clearFilters : undefined}
          search={<TextInput label="Search the queue" type="search" placeholder="Post, caption, study or person" value={search} onChange={setSearch} hasClear
            startIcon={<Icon name="search" />} />}>
          {view === 'decided' && (
            <Selector label="Decision" width="100%" hasClear placeholder="Any decision" value={list.filters.decision ?? null}
              options={VIEW_STATES.decided.map((v) => ({ value: v, label: reviewWord(v) }))}
              onChange={(v) => setFilters({ decision: v ?? undefined })} />
          )}
          <Selector label="Check result" width="100%" hasClear placeholder="Any result" value={list.filters.check ?? null}
            options={ApprovalCheck.options.map((v) => ({ value: v, label: validationWord(v) }))}
            onChange={(v) => setFilters({ check: v ?? undefined })} />
          <DateRangeInput label="Submitted" width="100%" placeholder="Any date" presets={DATE_PRESETS}
            value={rangeOf(list.filters.submitted_from, list.filters.submitted_to)}
            onChange={(r) => setFilters({ submitted_from: r?.start, submitted_to: r?.end })} />
        </ListFilters>
        <section aria-label="Review queue" data-tour="queue-list">
          <QueryState query={approvals} what="the review queue">
            {() => rows.length && page
              ? (
                <VStack gap={3}>
                  <Table<ApprovalRequest> data={rows} columns={queueColumns} idKey="approval_id" density="balanced" dividers="rows" hasHover plugins={plugins} />
                  <ListPager page={page.page} pageSize={page.page_size} total={page.total} what="requests" onPage={setPage} onPageSize={list.setPageSize} />
                </VStack>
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

const DEFAULT_SORT: SortEntry<ApprovalSort> = { sortKey: 'submitted_at', direction: 'descending' };
/** A header click's sort, if it is a column the server can sort by. */
const asApprovalSort = (e: { sortKey: string; direction: SortEntry['direction'] } | undefined): SortEntry<ApprovalSort> | undefined =>
  e && (APPROVAL_SORTS as readonly string[]).includes(e.sortKey) ? { sortKey: e.sortKey as ApprovalSort, direction: e.direction } : undefined;

const queueColumns: TableColumn<ApprovalRequest>[] = [
  {
    key: 'caption', header: 'Post', width: proportional(3, { minWidth: 220 }), sortable: { sortKey: 'creative_id' },
    renderCell: (a) => (
      <VStack gap={0.5}>
        <Link href={`/marketing/approvals/${encodeURIComponent(a.approval_id)}`}>{a.creative_id} · version {a.creative_version}</Link>
        <Text type="supporting" color="secondary" maxLines={2}>{a.caption}</Text>
      </VStack>
    ),
  },
  { key: 'submitted_by', header: 'Submitted', width: pixel(170), sortable: { sortKey: 'submitted_at' }, renderCell: (a) => <VStack gap={0.5}><Text type="body">{a.is_own ? 'You' : a.submitted_by}</Text><Timestamp value={a.submitted_at} format="relative" type="supporting" color="secondary" /></VStack> },
  { key: 'validation', header: 'Validation', width: pixel(150), renderCell: (a) => <ValidationBadge value={a.validation.is_current ? a.validation.outcome : 'STALE'} /> },
  { key: 'state', header: 'Status', width: pixel(170), renderCell: (a) => <ReviewBadge value={a.state} /> },
  { key: 'due_at', header: 'Due', width: pixel(120), sortable: true, renderCell: (a) => (a.due_at ? <Timestamp value={a.due_at} format="relative" type="supporting" color="secondary" /> : <Text type="supporting" color="secondary">—</Text>) },
];

/* ---------- One review ---------- */

/**
 * One review, laid out as "Decision bar pinned at the bottom": the facts of
 * the request across the top, the post on the left, the brief and the checks
 * on the right, and the decision in a bar under the post that scrolls with
 * the page. Once decided, the decision card takes the bar's place.
 */
function Review() {
  const { approvalId = '' } = useParams();
  const { context } = useSession();
  const { can } = useAuth();
  const { toast } = useToast();
  const req = useQuery({
    queryKey: ['ws', context.tenant.tenant_id, 'approval', approvalId],
    queryFn: ({ signal }) => workspaceApi.approval(approvalId, signal),
  });
  const a = req.data;
  const creative = useQuery({
    queryKey: ['creative-review', context.tenant.tenant_id, a?.creative_id],
    queryFn: ({ signal }) => creativesApi.get(a!.creative_id, signal),
    enabled: !!a,
  });
  const assetId = creative.data?.creative.asset_id;
  const decide = useWorkspaceMutation(
    (id: string, version: number, d: Decision, r: string) => workspaceApi.decide(id, version, d, r),
    ['approvals', 'drafts'],
  );
  const format = context.post_formats[0];

  const blocker = useMemo(() => {
    if (!a) return null;
    if (!can('approval:decide')) return 'Your role can see this request but cannot decide on it.';
    if (a.is_own) return 'You submitted this post. Someone else must review it.';
    if (a.state === 'STALE') return a.reason ?? 'The draft changed after it went to review. The new version goes to review once all its checks pass.';
    if (a.state !== 'PENDING') return null;
    if (creative.data && creative.data.creative.version !== a.creative_version) return `The draft is now version ${creative.data.creative.version}. This request is for version ${a.creative_version} and cannot be decided.`;
    return null;
  }, [a, can, creative.data]);

  if (!a) {
    const notFound = req.isError && isApiError(req.error) && (req.error.kind === 'not_found' || req.error.kind === 'forbidden');
    return (
      <VStack gap={8}>
        <PageHeader title="Review" crumbs={[{ label: 'Approvals', to: '/marketing/approvals' }, { label: 'Review' }]} />
        {notFound ? <EmptyState icon="search" title="Review request not found" description="It does not exist, or it is not available to you in this organisation." />
          : <QueryState query={req} what="the review request">{() => null}</QueryState>}
      </VStack>
    );
  }

  const v = a.validation;
  const canApprove = v.is_current && v.outcome === 'PASS';
  const approveBlockedWhy = `Validation for this version ${v.is_current ? `did not pass (${v.outcome.replace('_', ' ').toLowerCase()})` : 'is out of date'}. You can request changes or reject.`;
  const decided = a.state !== 'PENDING' && a.state !== 'STALE';

  /** Records the decision; hands the server's field messages back to the bar when it refuses. */
  const record = async (d: Decision, reason: string): Promise<{ decision?: string; reason?: string } | void> => {
    try {
      await decide.mutateAsync([a.approval_id, a.creative_version, d, reason]);
      await req.refetch();
      toast(d === 'APPROVE' ? `Version ${a.creative_version} approved` : d === 'REJECT' ? 'Post rejected' : 'Changes requested', 'done',
        d === 'APPROVE' ? 'It can now be scheduled. Approval is not publication.' : 'The creator sees your reason on the draft.');
    } catch (err) {
      if (!isApiError(err)) throw err;
      void req.refetch();
      const f = fieldMessagesOf(err);
      if (f.reason || f.decision) return { reason: f.reason, decision: f.decision };
      toast(err.message, 'blocked', err.requestId ? `Reference ${err.requestId}` : undefined);
    }
  };

  const body = (
    <>
      {blocker && <Alert tone={a.state === 'STALE' ? 'waiting' : 'info'} title="You cannot decide on this request">{blocker}</Alert>}

      <Card aria-label="What you are approving" data-tour="review-summary">
        <MetadataList orientation="horizontal">
          <MetadataListItem label="Study">{a.study_title}</MetadataListItem>
          <MetadataListItem label="Where it goes"><ChannelLabel text={a.channel_label} /></MetadataListItem>
          <MetadataListItem label="Validation">
            <HStack gap={3} vAlign="center" wrap="wrap">
              <ValidationBadge value={v.is_current ? v.outcome : 'STALE'} />
              <InfoTip text={TERMS.approvals.validation.meaning} label={'What "Validation" means'} />
              <Link href={evidenceHref(a)}>Evidence</Link>
            </HStack>
          </MetadataListItem>
          <MetadataListItem label="Open findings">
            <HStack gap={1} vAlign="center">
              <Text type="body">{v.open_findings}</Text>
              <InfoTip text={TERMS.approvals.openFindings.meaning} label={'What "Open findings" means'} />
            </HStack>
          </MetadataListItem>
          <MetadataListItem label="Submitted">{`${a.is_own ? 'You' : a.submitted_by} · ${fmtDateTime(a.submitted_at)}`}</MetadataListItem>
          <MetadataListItem label="Due">{a.due_at ? fmtDateTime(a.due_at) : 'No due date'}</MetadataListItem>
        </MetadataList>
      </Card>

      <Grid columns={{ minWidth: 340, repeat: 'fit' }} gap={6}>
        <section aria-label="Post preview" data-tour="review-post">
          <PostPreview tenantName={context.tenant.name} caption={a.caption} format={format} full
            image={assetId ? { assetId, alt: imageAltForBrief(a.prompt) } : undefined} />
        </section>
        <VStack gap={6}>
          <Card aria-label="Brief">
            <Heading level={3}>Brief</Heading>
            <Text type="body" wordBreak="break-word">{a.prompt}</Text>
          </Card>
          <ReviewChecks approval={a} />
          {decided && <DecisionSummary approval={a} />}
        </VStack>
      </Grid>
    </>
  );

  return (
    <VStack gap={6}>
      <PageHeader title={`Review ${a.creative_id} · version ${a.creative_version}`}
        crumbs={[{ label: 'Approvals', to: '/marketing/approvals' }, { label: a.creative_id, mono: true }]}
        badge={<ReviewBadge value={a.state} />}
        description="You are deciding on exactly this version. Any later edit makes this decision out of date."
        actions={<Button variant="secondary" href={listHref('/marketing/approvals')}>Back to the queue</Button>} />
      {body}
      {/* Part of the page, under the post: it scrolls with the content, so the post keeps the whole screen. */}
      {!decided && (
        <Card aria-label="Your decision" data-tour="review-decision">
          <DecisionBar version={a.creative_version} canApprove={canApprove} approveBlockedWhy={approveBlockedWhy}
            blocked={!!blocker} busy={decide.isPending} onSubmit={record} />
        </Card>
      )}
    </VStack>
  );
}

const evidenceHref = (a: ApprovalRequest) => `/marketing/validation/${encodeURIComponent(a.creative_id)}/${encodeURIComponent(a.validation.run_id)}`;

/** Validation and open findings, each as a line with a tick or a warning, in words. */
function ReviewChecks({ approval: a }: { approval: ApprovalRequest }): ReactElement {
  const v = a.validation;
  const passed = v.is_current && v.outcome === 'PASS';
  const validation = !v.is_current ? 'Validation is out of date for this version'
    : v.outcome === 'PASS' ? 'Validation passed its checks'
      : v.outcome === 'FAIL' ? 'Validation did not pass' : 'Validation needs a person to look at it';
  const n = v.open_findings;
  return (
    <Card aria-label="Checks" data-tour="review-checks">
      <Heading level={3}>Checks</Heading>
      <VStack gap={4}>
        <CheckLine ok={passed} text={validation} link={<Link href={evidenceHref(a)}>Evidence</Link>} />
        <CheckLine ok={n === 0} text={n === 0 ? 'No open findings' : `${n} open ${n === 1 ? 'finding' : 'findings'}`} />
      </VStack>
    </Card>
  );
}

function CheckLine({ ok, text, link }: { ok: boolean; text: string; link?: ReactElement }): ReactElement {
  return (
    <HStack gap={3} vAlign="center">
      <Icon name={ok ? 'check-circle' : 'alert-circle'} size={20} color={ok ? 'success' : 'warning'} />
      <StackItem size="fill"><Text type="body">{text}</Text></StackItem>
      {link}
    </HStack>
  );
}

/** Who decided what, when and why, in place of the decision bar. */
function DecisionSummary({ approval: a }: { approval: ApprovalRequest }): ReactElement {
  return (
    <Card aria-label="Decision">
      <Heading level={3}>Decision</Heading>
      <MetadataList>
        <MetadataListItem label="Result"><ReviewBadge value={a.state} /></MetadataListItem>
        <MetadataListItem label="By">{a.decided_by ?? '—'}</MetadataListItem>
        <MetadataListItem label="When">{a.decided_at ? fmtDateTime(a.decided_at) : '—'}</MetadataListItem>
        <MetadataListItem label="Reason">{a.reason ?? '—'}</MetadataListItem>
      </MetadataList>
      <Text type="supporting" color="secondary">Approval is not publication. A publisher schedules approved versions.</Text>
    </Card>
  );
}
