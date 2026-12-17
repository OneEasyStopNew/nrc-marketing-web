import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { VStack } from '@astryxdesign/core/Layout';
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
import { Selector } from '@/components/ui/Selector';
import { DEFAULT_PAGE_SIZE } from '@/lib/listState';
import NoPermission from '@/pages/NoPermission';
import { useIsSimulation } from '@/pages/shared/ui';
import { firstPage, listQueryOf, newerPage, olderPage, type KeysetPage } from './listQuery';
import { AccountCell, PostedBy, WhenText, useAccountSets, usePostName, useWhyRows } from './postParts';
import { PausePublishing, ProblemText, PublicationBadge, PublishingControls } from './publishParts';
import { publicationKind, publicationName, publicationStatus, publicationWhen, publicationWhy, publishProblem } from './publishRules';
import ReadyToPublish from './ReadyToPublish';
import { useT } from '@/context/LanguageContext';
import type { Tx } from '@/pages/create/tx';

/**
 * Publications (NRC-14, NRC-49) on the backend's GET /publications: every post sent to a connected
 * account or waiting to be sent, newest first. The backend filters by status, account and post,
 * and pages by keyset (no total, no search), so the list steps back and forth. The filters are kept
 * in the address; the page is not, because a page is only reachable through the pages before it.
 * A row opens the publication itself; one that failed or was blocked opens its reason under it instead
 * (option 7C, 16 Dec 2026), and its name still opens the publication. Above the list, the approved posts waiting to be published
 * (ReadyToPublish) open each post's publish page. The earlier planner design (calendar, scheduling to several
 * networks, search) is at /marketing/publications/planner, shown only in the simulation.
 */
export default function PublicationsList(): ReactElement {
  const t = useT();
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
  const sets = useAccountSets();
  const columns = useMemo(() => publicationColumns(accountName, sets, t), [accountName, sets, t]);
  const navigate = useNavigate();
  const postName = usePostName(query.creativeId ?? '', query.creativeId ?? '', !!query.creativeId);
  const openPost = useCallback((p: PublicationSummary) => { void navigate(publicationHref(p)); }, [navigate]);
  const whyShown = useCallback((p: PublicationSummary) => publicationWhy(p, t), [t]);
  const nameShown = useCallback((p: PublicationSummary) => publicationName(p, t), [t]);
  const plugins = useWhyRows<PublicationSummary>({ keyOf, whyOf: whyShown, nameOf: nameShown, onOpen: openPost });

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
        actions={(
          <>
            {sim && <Button variant="secondary" icon="cal" href="/marketing/publications/planner" tip="The calendar and scheduling to several networks, with sample data">Planner (next release)</Button>}
            {can('publication:manage') && <PausePublishing />}
          </>
        )} />
      {can('publication:manage') && <PublishingControls />}
      {can('publication:manage') && <ReadyToPublish />}
      <VStack gap={4}>
        <ListFilters data-tour="publication-filters" search={null} active={active} onClear={active ? clearFilters : undefined}>
          <Selector label="Status" labelTooltip="Show only the publications in one status. Clear it to see every status." width="100%" hasClear placeholder="Any status" value={query.state ?? null}
            options={S.PublicationState.options.map((s) => ({ value: s, label: t(publicationStatus({ state: s, state_code: null, simulated: false }).word) }))}
            onChange={(v) => setFilter('state', v ?? null)} />
          <Selector label="Account" labelTooltip="Show only the publications sent to one connected account. Clear it to see every account." width="100%" hasClear placeholder={t(accounts.isError ? 'Accounts could not be loaded' : 'Every account')}
            value={query.channelAccountId ?? null}
            options={(accounts.data?.items ?? []).map((a) => ({ value: a.id, label: a.name }))}
            onChange={(v) => setFilter('account', v ?? null)} />
          {query.creativeId && (
            <Selector label="Post" labelTooltip="You opened this list from one post, so it shows that post's publications. Clear it to see all." width="100%" hasClear value={query.creativeId}
              options={[{ value: query.creativeId, label: postName }]}
              onChange={(v) => setFilter('post', v ?? null)} />
          )}
        </ListFilters>
        <section aria-label={t('Publications')} data-tour="publication-list">
          {list.isError ? (
            <Alert tone="blocked" title={t('Could not load the publications')}
              action={<Button size="sm" variant="secondary" icon="refresh" onClick={() => void list.refetch()}>Try again</Button>}>
              <ProblemText {...problemOf(list.error)} />
            </Alert>
          ) : !list.data ? (
            <Text type="supporting" color="secondary">{t('Loading the publications.')}</Text>
          ) : rows.length ? (
            <ListArea pager={(
              <ListPager page={at.page} pageSize={size} shown={rows.length} hasMore={hasMore} what="publications"
                onPage={(n) => setAt((cur) => (n > cur.page ? (hasMore ? olderPage(cur, list.data?.next_before) : cur) : newerPage(cur)))}
                onPageSize={setSize} />
            )}>
              <Table<PublicationSummary> data={rows} columns={columns} idKey="publication_id" density="balanced" dividers="rows" hasHover plugins={plugins} />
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

const keyOf = (p: PublicationSummary): string => p.publication_id;

/** The post by its brief (a list row has no brief of its own), then its kind and version. */
function PostCell({ p }: { p: PublicationSummary }): ReactElement {
  // A checked client post is not a draft of Marketing, so it has no brief to read.
  const t = useT();
  const own = p.creative_kind !== 'client_creative';
  const name = usePostName(p.creative_id, publicationName(p, t), own);
  return (
    <VStack gap={0.5} hAlign="start">
      <Link href={publicationHref(p)}>{name}</Link>
      {name !== publicationName(p, t) && <Text type="supporting" color="secondary">{t('{kind} · version {n}', { kind: t(publicationKind(p)), n: p.creative_version })}</Text>}
    </VStack>
  );
}

function publicationColumns(accountName: ReadonlyMap<string, string>, sets: ReadonlyMap<string, string>, t: Tx): TableColumn<PublicationSummary>[] {
  return [
    { key: 'post', header: t('Post'), width: proportional(3, { minWidth: 200 }), renderCell: (p) => <PostCell p={p} /> },
    {
      key: 'page', header: t('Account'), width: proportional(2, { minWidth: 170 }),
      renderCell: (p) => (
        <AccountCell channel={p.channel} accountId={p.channel_account_id} name={accountName.get(p.channel_account_id)} set={sets.get(p.channel_account_id)}
          permalink={p.simulated ? null : p.permalink_url} />
      ),
    },
    { key: 'when', header: t('When'), width: pixel(190), renderCell: (p) => <WhenText when={publicationWhen(p)} /> },
    { key: 'by', header: t('Posted by'), width: pixel(160), renderCell: (p) => <PostedBy id={p.created_by} /> },
    { key: 'state', header: t('Status'), width: pixel(150), renderCell: (p) => <PublicationBadge p={p} /> },
  ];
}

const problemOf = (e: unknown): { message: string; reference?: string } => {
  const p = publishProblem(e);
  return { message: p.message, reference: p.reference };
};
