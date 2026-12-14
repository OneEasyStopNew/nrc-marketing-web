import { useState, type ReactElement } from 'react';
import { VStack } from '@astryxdesign/core/Layout';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@/components/ui/Text';
import { TextInput } from '@/components/ui/fields';
import type { ApprovalRequest } from '@/api/workspace';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useListSearch } from '@/components/ui/ListFilters';
import { EmptyState, ListArea, ListPager } from '@/components/ui/Misc';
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
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const { search, setSearch, settled } = useListSearch(setPage);
  const q = settled.trim();
  const list = useApprovalSearch({ state: ['APPROVED'], ...(q ? { q } : {}), sort: 'submitted_at', direction: 'desc', page, page_size: pageSize });

  return (
    <section aria-label="Approved, ready to publish">
      <VStack gap={4}>
        <SectionTitle title="Approved, ready to publish"
          description="Posts whose approval is still current. Open one to publish it now or set a time; its page shows if it was already sent." />
        {/* Only a search box: a filter bar here would add an empty "Filters" button on phones. */}
        <TextInput label="Search approved posts" labelTooltip="Type a post id, part of the caption, a study or a person to narrow the list." type="search" placeholder="Post, caption, study or person" value={search} onChange={setSearch} hasClear
          startIcon={<Icon name="search" />} />
        <QueryState query={list} what="the approved posts">
          {(data) => data.items.length ? (
            <ListArea pageSize={pageSize} pager={(
              <ListPager page={data.page} pageSize={pageSize} total={data.total} what="posts"
                onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} />
            )}>
              <Table<ApprovalRequest> data={data.items} columns={COLUMNS} idKey="approval_id" density="balanced" dividers="rows" hasHover />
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

const versionName = (a: ApprovalRequest): string => `Version ${a.creative_version} · ${shortId(a.creative_id)}`;

const COLUMNS: TableColumn<ApprovalRequest>[] = [
  {
    key: 'post', header: 'Post', width: proportional(3, { minWidth: 220 }),
    renderCell: (a) => (
      <VStack gap={0.5}>
        <Text type="body" maxLines={2}>{a.caption.trim() || versionName(a)}</Text>
        {a.caption.trim() && <Text type="supporting" color="secondary">{versionName(a)}</Text>}
      </VStack>
    ),
  },
  { key: 'study', header: 'Study', width: proportional(2, { minWidth: 160 }), renderCell: (a) => <Text type="body" maxLines={2}>{a.study_title}</Text> },
  { key: 'goes', header: 'Goes to', width: proportional(2, { minWidth: 160 }), renderCell: (a) => <Text type="body">{a.channel_label}</Text> },
  { key: 'approved', header: 'Approved', width: pixel(180), renderCell: (a) => <Text type="body" hasTabularNumbers>{a.decided_at ? fmtDateTime(a.decided_at) : '—'}</Text> },
  {
    key: 'publish', header: '', width: pixel(120),
    renderCell: (a) => (
      <Button variant="secondary" size="sm" icon="send" href={`/marketing/publications/publish/${encodeURIComponent(a.creative_id)}`}
        aria-label={`Publish version ${a.creative_version} of ${shortId(a.creative_id)}`}>Publish</Button>
    ),
  },
];
