import { useMemo, useState, type ReactElement } from 'react';
import { VStack } from '@astryxdesign/core/Layout';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { ApprovalRequest } from '@/api/workspace';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useListSearch } from '@/components/ui/ListFilters';
import { EmptyState, ListPager } from '@/components/ui/Misc';
import { useT } from '@/context/LanguageContext';
import { DEFAULT_PAGE_SIZE } from '@/lib/listState';
import { fmtDateTime } from '@/lib/utils';
import { useApprovalSearch } from '@/pages/shared/queries';
import { QueryState, SectionTitle } from '@/pages/shared/ui';
import { shortId } from './publishRules';

/**
 * Approved posts a publisher can publish (gap 1, 8 Dec 2026). Before this, the only way to the
 * publish page was its address. Reads POST /approvals/search with state APPROVED: the latest
 * decision on the version is an approval that is still current (a later edit makes it STALE and
 * drops it from here). The search cannot say whether a post was already sent, so the publish page
 * lists the publications of the post.
 */
export default function ReadyToPublish(): ReactElement {
  const t = useT();
  const columns = useMemo(() => approvalColumns(t), [t]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const { search, setSearch, settled } = useListSearch(setPage);
  const q = settled.trim();
  const list = useApprovalSearch({ state: ['APPROVED'], ...(q ? { q } : {}), sort: 'submitted_at', direction: 'desc', page, page_size: pageSize });

  return (
    <section aria-label={t('Approved, ready to publish')}>
      <VStack gap={4}>
        <SectionTitle title="Approved, ready to publish"
          description="Posts whose approval is still current. Open one to publish it now or set a time; its page shows if it was already sent." />
        {/* Only a search box: a filter bar here would add an empty "Filters" button on phones. */}
        <TextInput label={t('Search approved posts')} type="search" placeholder={t('Post, caption, study or person')} value={search} onChange={setSearch} hasClear
          startIcon={<Icon name="search" />} />
        <QueryState query={list} what="the approved posts">
          {(data) => data.items.length ? (
            <VStack gap={3}>
              <Table<ApprovalRequest> data={data.items} columns={columns} idKey="approval_id" density="balanced" dividers="rows" hasHover />
              <ListPager page={data.page} pageSize={pageSize} total={data.total} what="posts"
                onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} />
            </VStack>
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

type T = ReturnType<typeof useT>;

const versionName = (a: ApprovalRequest, t: T): string => t('Version {n} · {id}', { n: a.creative_version, id: shortId(a.creative_id) });

const approvalColumns = (t: T): TableColumn<ApprovalRequest>[] => [
  {
    key: 'post', header: t('Post'), width: proportional(3, { minWidth: 220 }),
    renderCell: (a) => (
      <VStack gap={0.5}>
        <Text type="body" maxLines={2}>{a.caption.trim() || versionName(a, t)}</Text>
        {a.caption.trim() && <Text type="supporting" color="secondary">{versionName(a, t)}</Text>}
      </VStack>
    ),
  },
  { key: 'study', header: t('Study'), width: proportional(2, { minWidth: 160 }), renderCell: (a) => <Text type="body" maxLines={2}>{a.study_title}</Text> },
  { key: 'goes', header: t('Goes to'), width: proportional(2, { minWidth: 160 }), renderCell: (a) => <Text type="body">{a.channel_label}</Text> },
  { key: 'approved', header: t('Approved'), width: pixel(180), renderCell: (a) => <Text type="body" hasTabularNumbers>{a.decided_at ? fmtDateTime(a.decided_at) : '—'}</Text> },
  {
    key: 'publish', header: '', width: pixel(120),
    renderCell: (a) => (
      <Button variant="secondary" size="sm" icon="send" href={`/marketing/publications/publish/${encodeURIComponent(a.creative_id)}`}
        aria-label={t('Publish version {n} of {id}', { n: a.creative_version, id: shortId(a.creative_id) })}>Publish</Button>
    ),
  },
];
