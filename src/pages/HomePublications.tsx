import { useState, type ReactElement } from 'react';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { Pagination } from '@astryxdesign/core/Pagination';
import type { Publication, PublicationQuery, PublicationState } from '@/api/workspace';
import { Seg } from '@/components/ui/Misc';
import { PlatformLogo } from '@/components/ui/PlatformLogo';
import { Text } from '@/components/ui/Text';
import { useT } from '@/context/LanguageContext';
import { postTitle } from '@/lib/postTitle';
import type { Tx } from '@/pages/create/tx';
import { whyOf } from '@/pages/publications/pubList';
import { usePublicationSearch } from './shared/queries';
import { PublicationBadge, QueryState } from './shared/ui';

/** Posts a page in a half-width card. The API sends 10 a page, so each answer holds two of these pages. */
const CARD_ROWS = 5;
/** Room for five rows, so a last page with fewer rows does not make the card jump: with a reason line, and without. */
const ROOM = { attention: 385, upcoming: 290 };

interface Kind { label: string; state: PublicationState[] }
/** The two buttons after "All" in each card. All also holds the rarer states, such as partly published. */
const KINDS: Record<keyof typeof ROOM, [Kind, Kind]> = {
  attention: [{ label: 'Failed', state: ['FAILED'] }, { label: 'Blocked', state: ['BLOCKED'] }],
  upcoming: [{ label: 'Scheduled', state: ['SCHEDULED'] }, { label: 'Sending', state: ['QUEUED', 'PROCESSING'] }],
};
type Pick3 = 'all' | 'first' | 'second';

/**
 * Posts in a card that keeps its size with 5 or 5,000 of them (client review, 16 Dec 2026): five at a
 * time, asked of the API page by page, with buttons that keep one kind of post and say how many there
 * are, arrows to step through and a link to the full list.
 */
export function PublicationPages({ query, what, href }: { query: Pick<PublicationQuery, 'sort' | 'direction'> & { view: keyof typeof ROOM }; what: string; href: string }): ReactElement {
  const t = useT();
  const [page, setPage] = useState(1);
  const [kind, setKind] = useState<Pick3>('all');
  const [first, second] = KINDS[query.view];
  const ask = { ...query, page: 1, page_size: CARD_ROWS * 2 };
  // One small question per button for its number; the first page of that kind is then already here.
  const all = usePublicationSearch(ask);
  const firsts = usePublicationSearch({ ...ask, state: first.state });
  const seconds = usePublicationSearch({ ...ask, state: second.state });
  const state = kind === 'first' ? first.state : kind === 'second' ? second.state : undefined;
  const list = usePublicationSearch({ ...ask, ...(state ? { state } : {}), page: Math.ceil(page / 2) });
  const named = (label: string, n: number | undefined) => (n === undefined ? t(label) : `${t(label)} ${n.toLocaleString('en-US')}`);
  const total = list.data?.total ?? 0;
  const from = page % 2 ? 0 : CARD_ROWS;
  const rows = (list.data?.items ?? []).slice(from, from + CARD_ROWS);
  const many = total > CARD_ROWS;
  const tall = (all.data?.total ?? 0) > CARD_ROWS;
  return (
    <>
    <HStack>
      <Seg<Pick3> label={t('Which {what}', { what: t(what) })} value={kind} onChange={(k) => { setKind(k); setPage(1); }} options={[
        { id: 'all', label: named('All', all.data?.total) },
        { id: 'first', label: named(first.label, firsts.data?.total) },
        { id: 'second', label: named(second.label, seconds.data?.total) },
      ]} />
    </HStack>
    <QueryState query={{ isPending: list.isPending, isError: list.isError, error: list.error, data: rows, refetch: list.refetch }} what={what}>
      {() => (
        <StackItem size="fill">
          <VStack gap={3} height="100%" vAlign="between">
            <VStack minHeight={tall ? ROOM[query.view] : undefined}>
              {rows.length ? <PublicationList rows={rows} /> : <Text type="supporting" color="secondary">{t('No posts of this kind.')}</Text>}
            </VStack>
            <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
              <Link href={href}>{t('Open the full list')}</Link>
              {many && <Pagination page={page} onChange={setPage} totalItems={total} pageSize={CARD_ROWS} variant="count" size="sm" label={t('Pages of {what}', { what: t(what) })} />}
            </HStack>
          </VStack>
        </StackItem>
      )}
    </QueryState>
    </>
  );
}

/** The accounts and the planned time. A post sent at once has no planned time: only one still waiting to go says so. */
function whereAndWhen(p: Publication, t: Tx): string {
  const when = p.publish_at ? `${p.publish_at.replace('T', ' ').slice(0, 16)} ${p.timezone}`
    : ['SCHEDULED', 'QUEUED', 'PROCESSING'].includes(p.state) ? t('As soon as possible') : '';
  return [p.channels.map((c) => c.account_name).join(', '), when].filter(Boolean).join(' · ');
}

/** Each row opens the post's own page: what happened on every account, the reason and what to do next. */
function PublicationList({ rows }: { rows: Publication[] }): ReactElement {
  const t = useT();
  return (
    <List hasDividers>
      {rows.map((p) => {
        const why = whyOf(p);
        return (
          <ListItem key={p.publication_id} href={`/marketing/publications/item/${encodeURIComponent(p.publication_id)}`}
            label={`${postTitle(p)} · v${p.creative_version}`}
            startContent={<HStack gap={1}>{[...new Set(p.channels.map((c) => c.channel))].map((ch) => <PlatformLogo key={ch} platform={ch} size={16} />)}</HStack>}
            description={(
              <VStack gap={0}>
                <Text type="supporting" color="secondary" maxLines={1}>{whereAndWhen(p, t)}</Text>
                {why && <Text type="supporting" maxLines={1}>{why}</Text>}
              </VStack>
            )}
            endContent={<PublicationBadge value={p.state} />} />
        );
      })}
    </List>
  );
}
