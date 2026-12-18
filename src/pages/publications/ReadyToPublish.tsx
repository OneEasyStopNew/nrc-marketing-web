import { createContext, use, useMemo, useState, type ReactElement } from 'react';
import { useQuery } from '@tanstack/react-query';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@/components/ui/Text';
import { TextInput } from '@/components/ui/fields';
import { useSession } from '@/auth/AuthProvider';
import { approvalsApi, coveredAccounts } from '@/api/approvals';
import type { ApprovalRequest } from '@/api/workspace';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useListSearch } from '@/components/ui/ListFilters';
import { EmptyState, ListArea, ListPager } from '@/components/ui/Misc';
import { PLATFORM_NAME, PlatformLogo, type Platform } from '@/components/ui/PlatformLogo';
import { DEFAULT_PAGE_SIZE } from '@/lib/listState';
import { fmtMoment } from '@/lib/moment';
import { postTitle } from '@/lib/postTitle';
import { useApprovalSearch } from '@/pages/shared/queries';
import { QueryState, SectionTitle } from '@/pages/shared/ui';
import { setWords, useAccountSets } from './postParts';
import { useT } from '@/context/LanguageContext';
import type { Tx } from '@/pages/create/tx';

/**
 * Approved posts a publisher can publish (gap 1, 8 Dec 2026). Before this, the only way to the
 * publish page was its address. Reads POST /approvals/search with state APPROVED: the latest
 * decision on the version is an approval that is still current (a later edit makes it STALE and
 * drops it from here). The search cannot say whether a post was already sent, so the publish page
 * lists the publications of the post.
 */
export default function ReadyToPublish(): ReactElement {
  const t = useT();
  const columns = useMemo(() => columnsOf(t), [t]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const { search, setSearch, settled } = useListSearch(setPage);
  const q = settled.trim();
  const sets = useAccountSets();
  const list = useApprovalSearch({ state: ['APPROVED'], ...(q ? { q } : {}), sort: 'submitted_at', direction: 'desc', page, page_size: pageSize });

  return (
    <section aria-label={t('Approved, ready to publish')}>
      <VStack gap={4}>
        <SectionTitle title="Approved, ready to publish"
          description="Posts whose approval is still current. Open one to publish it now or set a time; its page shows if it was already sent."
          actions={(
            // Only a search box: a filter bar here would add an empty "Filters" button on phones.
            <VStack width={260} maxWidth="100%">
              <TextInput label="Search approved posts" labelTooltip="Type a post id, part of the caption, a study or a person to narrow the list." type="search" placeholder="Caption, study or person" value={search} onChange={setSearch} hasClear
                startIcon={<Icon name="search" />} />
            </VStack>
          )} />
        <QueryState query={list} what="the approved posts">
          {(data) => data.items.length ? (
            <ListArea pager={(
              <ListPager page={data.page} pageSize={pageSize} total={data.total} what="posts"
                onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} />
            )}>
              <Sets value={sets}>
                <Table<ApprovalRequest> data={data.items} columns={columns} idKey="approval_id" density="balanced" dividers="rows" hasHover />
              </Sets>
            </ListArea>
          ) : q ? (
            <EmptyState icon="search" title="No approved posts match" description="Change or clear the search."
              action={<Button variant="secondary" onClick={() => setSearch('')}>Clear the search</Button>} />
          ) : (
            <EmptyState icon="check" title="No approved posts waiting"
              description="A post appears here once a reviewer approves its current version." />
          )}
        </QueryState>
      </VStack>
    </section>
  );
}

/** The social set of each account, for the Goes to cells. */
const Sets = createContext<ReadonlyMap<string, string>>(new Map());

/** "Facebook · Feed image (1:1)" as its network and its kind of post. */
function placementOf(label: string): { platform: Platform | undefined; kind: string } {
  const [network, ...rest] = label.split(' · ');
  const platform = (Object.keys(PLATFORM_NAME) as Platform[]).find((p) => PLATFORM_NAME[p] === network.trim());
  return platform && rest.length ? { platform, kind: rest.join(' · ').replace(/\s*\(\d+:\d+\)$/, '') } : { platform: undefined, kind: label };
}

/**
 * Where an approved post goes: social set / network / kind of post (client review, 16 Dec 2026). The
 * approved list names no account, so the set comes from the account the approval itself names.
 */
function GoesTo({ a }: { a: ApprovalRequest }): ReactElement {
  const t = useT();
  const tenant = useSession().context.tenant.tenant_id;
  const sets = use(Sets);
  const history = useQuery({
    queryKey: ['publish', tenant, 'goes-to', a.creative_id, a.approval_id],
    queryFn: ({ signal }) => approvalsApi.history(a.creative_id, { limit: 10 }, signal),
    enabled: sets.size > 0, staleTime: Infinity, retry: false,
  });
  const approval = history.data?.items.find((x) => x.approval_id === a.approval_id);
  const accounts = approval ? coveredAccounts(approval.manifest, approval.channel_account_ids) : [];
  const names = [...new Set(accounts.map((id) => sets.get(id)).filter((n) => n !== undefined))].map((n) => setWords(n, t));
  const { platform, kind } = placementOf(a.channel_label);
  return (
    <HStack gap={1} vAlign="center" wrap="wrap">
      {names.length > 0 && <Text type="body">{names.join(', ')} /</Text>}
      {platform && <><PlatformLogo platform={platform} size={16} decorative /><Text type="body">{PLATFORM_NAME[platform]} /</Text></>}
      <Text type="body">{t(kind)}</Text>
    </HStack>
  );
}

const columnsOf = (t: Tx): TableColumn<ApprovalRequest>[] => [
  {
    key: 'post', header: t('Post'), width: proportional(3, { minWidth: 220 }),
    renderCell: (a) => (
      <VStack gap={0.5}>
        <Text type="body" maxLines={2}>{postTitle(a)}</Text>
        <Text type="supporting" color="secondary" maxLines={1}>{[t('Version {n}', { n: a.creative_version }), a.caption.trim()].filter(Boolean).join(' · ')}</Text>
      </VStack>
    ),
  },
  { key: 'study', header: t('Study'), width: proportional(2, { minWidth: 160 }), renderCell: (a) => <Text type="body" maxLines={2}>{a.study_title}</Text> },
  { key: 'goes', header: t('Goes to'), width: proportional(2, { minWidth: 200 }), renderCell: (a) => <GoesTo a={a} /> },
  { key: 'approved', header: t('Approved'), width: pixel(190), renderCell: (a) => <Text type="body" hasTabularNumbers>{a.decided_at ? fmtMoment(a.decided_at) : '—'}</Text> },
  {
    // Shown on the row pointed at or with the keyboard focus, always on a phone (option 6A): data-row-action in src/index.css.
    key: 'publish', header: '', width: pixel(120),
    renderCell: (a) => (
      <span data-row-action="">
        <Button variant="primary" size="sm" icon="send" href={`/marketing/publications/publish/${encodeURIComponent(a.creative_id)}`}
          aria-label={t('Publish {title}, version {n}', { title: postTitle(a), n: a.creative_version })}>Publish</Button>
      </span>
    ),
  },
];
