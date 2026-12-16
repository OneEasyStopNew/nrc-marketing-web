import { useMemo, useState, type ReactElement } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@/components/ui/Text';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { channelAccountsApi } from '@/api/channelAccounts';
import { publicationsApi, type PublicationSummary } from '@/api/publications';
import * as S from '@/api/schemas.gen';
import { Button } from '@/components/ui/Button';
import { ListFilters } from '@/components/ui/ListFilters';
import { Alert, EmptyState, ListArea, ListPager, PageHeader } from '@/components/ui/Misc';
import { useRowLink } from '@/components/ui/rowOpens';
import { PlatformLogo } from '@/components/ui/PlatformLogo';
import { Selector } from '@/components/ui/Selector';
import { DEFAULT_PAGE_SIZE } from '@/lib/listState';
import { fmtDateTime } from '@/lib/utils';
import NoPermission from '@/pages/NoPermission';
import { useIsSimulation } from '@/pages/shared/ui';
import { firstPage, listQueryOf, newerPage, olderPage, type KeysetPage } from './listQuery';
import { ProblemText, PublicationBadge, PublishingControls } from './publishParts';
import { publicationBlocked, publicationName, publicationStatus, publishProblem } from './publishRules';
import ReadyToPublish from './ReadyToPublish';

/**
 * Publications (NRC-14, NRC-49) on the backend's GET /publications: every post sent to a connected
 * account or waiting to be sent, newest first. The backend filters by status, account and post,
 * and pages by keyset (no total, no search), so the list steps back and forth. The filters are kept
 * in the address; the page is not, because a page is only reachable through the pages before it.
 * A row opens the publication itself. Above the list, the approved posts waiting to be published
 * (ReadyToPublish) open each post's publish page. The earlier planner design (calendar, scheduling to several
 * networks, search) is at /marketing/publications/planner, shown only in the simulation.
 */
export default function PublicationsList(): ReactElement {
  const { can } = useAuth();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const sim = useIsSimulation();
  const [params, setParams] = useSearchParams();
  const query = useMemo(() => listQueryOf(params), [params]);
  const [size, setSize] = useState(DEFAULT_PAGE_SIZE);
  // The page belongs to the filters and page size it was reached with: a new filter or size starts
  // again at the newest page in the same render, so the old page's cursor is never sent with it.
  const listKey = `${JSON.stringify(query)}|${size}`;
  const [paging, setPaging] = useState<{ key: string; at: KeysetPage }>(() => ({ key: listKey, at: firstPage() }));
  const at = paging.key === listKey ? paging.at : firstPage();
  const setAt = (next: (cur: KeysetPage) => KeysetPage) => setPaging({ key: listKey, at: next(at) });

  const list = useQuery({
    queryKey: ['publish', tenant, 'all', query, size, at.before ?? null],
    queryFn: ({ signal }) => publicationsApi.list({ ...query, before: at.before, limit: size }, signal),
    placeholderData: (previous) => previous,
  });
  // The next page is read ahead, with the key it gets when opened: Next turns on only if it has rows.
  const nextBefore = list.data?.next_before ?? undefined;
  const ahead = useQuery({
    queryKey: ['publish', tenant, 'all', query, size, nextBefore ?? null],
    queryFn: ({ signal }) => publicationsApi.list({ ...query, before: nextBefore, limit: size }, signal),
    enabled: !!nextBefore,
  });
  const hasMore = !!nextBefore && (ahead.data?.items.length ?? 0) > 0;
  const accounts = useQuery({
    queryKey: ['publish', tenant, 'accounts'],
    queryFn: ({ signal }) => channelAccountsApi.list({ limit: 100 }, signal),
  });
  const accountName = useMemo(() => new Map((accounts.data?.items ?? []).map((a) => [a.id, a.name])), [accounts.data]);
  const columns = useMemo(() => publicationColumns(accountName), [accountName]);
  const openRow = useRowLink(publicationHref);

  if (!can('creative:read')) return <NoPermission section="Publications" />;

  const setFilter = (key: 'state' | 'account' | 'post', value: string | null) => {
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (value) next.set(key, value); else next.delete(key);
      return next;
    }, { replace: true });
  };
  const active = (query.state ? 1 : 0) + (query.channelAccountId ? 1 : 0) + (query.creativeId ? 1 : 0);
  const clearFilters = () => setParams(new URLSearchParams(), { replace: true });
  const rows = list.data?.items ?? [];

  return (
    <VStack gap={8}>
      <PageHeader title="Scheduled and published" description="Posts sent to your connected accounts or waiting to be sent, newest first."
        actions={sim ? <Button variant="secondary" icon="cal" href="/marketing/publications/planner" tip="The calendar and scheduling to several networks, with sample data">Planner (next release)</Button> : undefined} />
      {can('publication:manage') && <section aria-label="Publishing controls" data-tour="publishing-controls"><PublishingControls /></section>}
      {can('publication:manage') && <ReadyToPublish />}
      <VStack gap={4}>
        <ListFilters data-tour="publication-filters" search={null} active={active} onClear={active ? clearFilters : undefined}>
          <Selector label="Status" labelTooltip="Show only the publications in one status. Clear it to see every status." width="100%" hasClear placeholder="Any status" value={query.state ?? null}
            options={S.PublicationState.options.map((s) => ({ value: s, label: publicationStatus({ state: s, state_code: null, simulated: false }).word }))}
            onChange={(v) => setFilter('state', v ?? null)} />
          <Selector label="Account" labelTooltip="Show only the publications sent to one connected account. Clear it to see every account." width="100%" hasClear placeholder={accounts.isError ? 'Accounts could not be loaded' : 'Every account'}
            value={query.channelAccountId ?? null}
            options={(accounts.data?.items ?? []).map((a) => ({ value: a.id, label: a.name }))}
            onChange={(v) => setFilter('account', v ?? null)} />
          {query.creativeId && (
            <Selector label="Post" labelTooltip="You opened this list from one post, so it shows that post's publications. Clear it to see all." width="100%" hasClear value={query.creativeId}
              options={[{ value: query.creativeId, label: query.creativeId }]}
              onChange={(v) => setFilter('post', v ?? null)} />
          )}
        </ListFilters>
        <section aria-label="Publications" data-tour="publication-list">
          {list.isError ? (
            <Alert tone="blocked" title="Could not load the publications"
              action={<Button size="sm" variant="secondary" icon="refresh" onClick={() => void list.refetch()}>Try again</Button>}>
              <ProblemText {...problemOf(list.error)} />
            </Alert>
          ) : !list.data ? (
            <Text type="supporting" color="secondary">Loading the publications.</Text>
          ) : rows.length ? (
            <ListArea pager={(
              <ListPager page={at.page} pageSize={size} shown={rows.length} hasMore={hasMore} what="publications"
                onPage={(n) => setAt((cur) => (n > cur.page ? (hasMore ? olderPage(cur, list.data?.next_before) : cur) : newerPage(cur)))}
                onPageSize={setSize} />
            )}>
              <Table<PublicationSummary> data={rows} columns={columns} idKey="publication_id" density="balanced" dividers="rows" hasHover plugins={{ open: openRow }} />
            </ListArea>
          ) : active ? (
            <EmptyState icon="search" title="No publications match" description="Change or clear the filters."
              action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>} />
          ) : (
            <EmptyState icon="send" title="Nothing published yet"
              description="A post appears here once it is published. Approved posts wait in the list above." />
          )}
        </section>
      </VStack>
    </VStack>
  );
}

const publicationHref = (p: PublicationSummary): string => `/marketing/publications/item/${encodeURIComponent(p.publication_id)}`;

/** When the post went out, or is set to. */
function whenOf(p: PublicationSummary): string {
  if (p.published_at) return `Published ${fmtDateTime(p.published_at)}`;
  if (p.scheduled_local_time) return `${p.scheduled_local_time.replace('T', ' ').slice(0, 16)} (${p.timezone ?? 'local time'})`;
  return 'As soon as possible';
}

function publicationColumns(accountName: Map<string, string>): TableColumn<PublicationSummary>[] {
  return [
    {
      key: 'post', header: 'Post', width: proportional(3, { minWidth: 200 }),
      renderCell: (p) => (
        <VStack gap={0.5} hAlign="start">
          <Link href={publicationHref(p)}>{publicationName(p)}</Link>
          <Text type="supporting" color="secondary">{`Made ${fmtDateTime(p.created_at)}`}</Text>
        </VStack>
      ),
    },
    {
      key: 'page', header: 'Account', width: proportional(2, { minWidth: 160 }),
      renderCell: (p) => (
        <HStack gap={2} vAlign="center">
          <PlatformLogo platform={p.channel} size={16} />
          <Text type="body" maxLines={1}>{accountName.get(p.channel_account_id) ?? 'An account you cannot see'}</Text>
        </HStack>
      ),
    },
    { key: 'when', header: 'When', width: pixel(220), renderCell: (p) => <Text type="body" hasTabularNumbers>{whenOf(p)}</Text> },
    {
      key: 'state', header: 'Status', width: proportional(2, { minWidth: 200 }),
      renderCell: (p) => {
        // A blocked row says why, so an expired approval reads as blocked without opening it.
        const why = publicationBlocked(p);
        return (
          <VStack gap={1} hAlign="start">
            <PublicationBadge p={p} />
            {why && <Text type="supporting" color="secondary">{why}</Text>}
          </VStack>
        );
      },
    },
  ];
}

const problemOf = (e: unknown): { message: string; reference?: string } => {
  const p = publishProblem(e);
  return { message: p.message, reference: p.reference };
};
