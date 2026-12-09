import { useMemo, useState, type ReactElement } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { channelAccountsApi } from '@/api/channelAccounts';
import { publicationsApi, type PublicationSummary } from '@/api/publications';
import * as S from '@/api/schemas.gen';
import { Button } from '@/components/ui/Button';
import { ListFilters } from '@/components/ui/ListFilters';
import { Alert, EmptyState, ListPager, PageHeader } from '@/components/ui/Misc';
import { PlatformLogo } from '@/components/ui/PlatformLogo';
import { Selector } from '@/components/ui/Selector';
import { useT } from '@/context/LanguageContext';
import { DEFAULT_PAGE_SIZE } from '@/lib/listState';
import { fmtDateTime } from '@/lib/utils';
import NoPermission from '@/pages/NoPermission';
import { useIsSimulation } from '@/pages/shared/ui';
import { firstPage, listQueryOf, newerPage, olderPage, type KeysetPage } from './listQuery';
import { ProblemText, PublicationBadge, PublishingControls } from './publishParts';
import { publicationBlocked, publicationName, publicationStatus, publishProblem, translateMessage } from './publishRules';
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
  const t = useT();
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
  const accounts = useQuery({
    queryKey: ['publish', tenant, 'accounts'],
    queryFn: ({ signal }) => channelAccountsApi.list({ limit: 100 }, signal),
  });
  const accountName = useMemo(() => new Map((accounts.data?.items ?? []).map((a) => [a.id, a.name])), [accounts.data]);
  const columns = useMemo(() => publicationColumns(accountName, t), [accountName, t]);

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
      <PageHeader title="Publications" description="Posts sent to your connected accounts or waiting to be sent, newest first."
        actions={sim ? <Button variant="secondary" icon="cal" href="/marketing/publications/planner" tip="The calendar and scheduling to several networks, with sample data">Planner (next release)</Button> : undefined} />
      {can('publication:manage') && <section aria-label={t('Publishing controls')} data-tour="publishing-controls"><PublishingControls /></section>}
      {can('publication:manage') && <ReadyToPublish />}
      <VStack gap={4}>
        <ListFilters data-tour="publication-filters" search={null} active={active} onClear={active ? clearFilters : undefined}>
          <Selector label={t('Status')} width="100%" hasClear placeholder={t('Any status')} value={query.state ?? null}
            options={S.PublicationState.options.map((s) => ({ value: s, label: t(publicationStatus({ state: s, state_code: null, simulated: false }).word) }))}
            onChange={(v) => setFilter('state', v ?? null)} />
          <Selector label={t('Account')} width="100%" hasClear placeholder={accounts.isError ? t('Accounts could not be loaded') : t('Every account')}
            value={query.channelAccountId ?? null}
            options={(accounts.data?.items ?? []).map((a) => ({ value: a.id, label: a.name }))}
            onChange={(v) => setFilter('account', v ?? null)} />
          {query.creativeId && (
            <Selector label={t('Post')} width="100%" hasClear value={query.creativeId}
              options={[{ value: query.creativeId, label: query.creativeId }]}
              onChange={(v) => setFilter('post', v ?? null)} />
          )}
        </ListFilters>
        <section aria-label={t('Publications')} data-tour="publication-list">
          {list.isError ? (
            <Alert tone="blocked" title="Could not load the publications"
              action={<Button size="sm" variant="secondary" icon="refresh" onClick={() => void list.refetch()}>Try again</Button>}>
              <ProblemText {...problemOf(list.error)} />
            </Alert>
          ) : !list.data ? (
            <Text type="supporting" color="secondary">{t('Loading the publications.')}</Text>
          ) : rows.length ? (
            <VStack gap={3}>
              <Table<PublicationSummary> data={rows} columns={columns} idKey="publication_id" density="balanced" dividers="rows" hasHover />
              <ListPager page={at.page} pageSize={size} shown={rows.length} hasMore={!!list.data.next_before} what="publications"
                onPage={(n) => setAt((cur) => (n > cur.page ? olderPage(cur, list.data?.next_before) : newerPage(cur)))}
                onPageSize={setSize} />
            </VStack>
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

/** When the post went out, or is set to. */
function whenOf(p: PublicationSummary, t: T): string {
  if (p.published_at) return t('Published {when}', { when: fmtDateTime(p.published_at) });
  if (p.scheduled_local_time) return `${p.scheduled_local_time.replace('T', ' ').slice(0, 16)} (${p.timezone ?? t('local time')})`;
  return t('As soon as possible');
}

type T = ReturnType<typeof useT>;

function publicationColumns(accountName: Map<string, string>, t: T): TableColumn<PublicationSummary>[] {
  return [
    {
      key: 'post', header: t('Post'), width: proportional(3, { minWidth: 200 }),
      renderCell: (p) => (
        <VStack gap={0.5} hAlign="start">
          <Link href={`/marketing/publications/item/${encodeURIComponent(p.publication_id)}`}>{publicationName(p, t)}</Link>
          <Text type="supporting" color="secondary">{t('Made {when}', { when: fmtDateTime(p.created_at) })}</Text>
        </VStack>
      ),
    },
    {
      key: 'page', header: t('Account'), width: proportional(2, { minWidth: 160 }),
      renderCell: (p) => (
        <HStack gap={2} vAlign="center">
          <PlatformLogo platform={p.channel} size={16} />
          <Text type="body" maxLines={1}>{accountName.get(p.channel_account_id) ?? t('An account you cannot see')}</Text>
        </HStack>
      ),
    },
    { key: 'when', header: t('When'), width: pixel(220), renderCell: (p) => <Text type="body" hasTabularNumbers>{whenOf(p, t)}</Text> },
    {
      key: 'state', header: t('Status'), width: proportional(2, { minWidth: 200 }),
      renderCell: (p) => {
        // A blocked row says why, so an expired approval reads as blocked without opening it.
        const why = publicationBlocked(p);
        return (
          <VStack gap={1} hAlign="start">
            <PublicationBadge p={p} />
            {why && <Text type="supporting" color="secondary">{translateMessage(t, why)}</Text>}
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
