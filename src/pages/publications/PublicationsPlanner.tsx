import { useUrlChoice } from '@/lib/urlState';
import { useEffect, useMemo, useState, type ComponentProps, type ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { publicationsApi } from '@/api/publications';
import { useNow } from '@/lib/useNow';
import { PLATFORM_NAME, PlatformLogo } from '@/components/ui/PlatformLogo';
import { DateRangeInput, DateTimeInput, TextInput, Typeahead } from '@/components/ui/fields';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Selector } from '@/components/ui/Selector';
import { Table, pixel, proportional, useTableSortable, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@/components/ui/Text';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { fieldMessagesOf, isApiError } from '@/api/errors';
import { isStaleChange, pinMatchesRow, POST_CHANGED, PUBLICATION_SORTS, SocialChannel, workspaceApi, type ApprovalRequest, type Publication, type PublicationSort, type PublicationView } from '@/api/workspace';
import { DEFAULT_PAGE_SIZE, useUrlList, type SortEntry } from '@/lib/listState';
import { DATE_PRESETS, ListFilters, rangeOf, useListSearch } from '@/components/ui/ListFilters';
import { Icon } from '@/components/ui/Icon';
import { PUB_DATE_KEYS, PUB_FILTER_KEYS, needsRecordTime, publicationQueryOf, VIEW_STATES, whenShown, whyOf } from './pubList';
import { useT } from '@/context/LanguageContext';
import { AccountCell, PostedBy, WhenText, useAccountSets, usePostName, useWhyRows } from './postParts';
import { Button } from '@/components/ui/Button';
import { Alert, EmptyState, ListArea, ListPager, PageHeader, Tabs } from '@/components/ui/Misc';
import { Drawer, Modal } from '@/components/ui/Overlay';
import { useToast } from '@/components/ui/Toast';
import { InfoTip } from '@/components/ui/InfoTip';
import { TERMS } from '@/config/help';
import { saveFile } from '@/lib/download';
import { fmtDateTime } from '@/lib/utils';
import { usePinnedPublication, usePublicationSearch, useRefreshPublications, useWorkspaceMutation } from '@/pages/shared/queries';
import { InDevelopment, PublicationBadge, QueryState, publicationWord, useInDevelopment } from '@/pages/shared/ui';
import { PublicationsCalendar } from './PublicationsCalendar';
import { ChosenPost } from './ChosenPost';
import { postTitle } from '@/lib/postTitle';
import { Person } from '@/lib/people';
import type { Tx } from '@/pages/create/tx';

/** A local date and time, as the Astryx date-time field reads and writes it. */
type ISODateTimeString = NonNullable<ComponentProps<typeof DateTimeInput>['value']>;

const PLANNER_CRUMBS = [{ label: 'Scheduled and published', to: '/marketing/publications' }, { label: 'Publishing planner' }];

const VIEWS = ['upcoming', 'calendar', 'attention', 'history'] as const;
type View = (typeof VIEWS)[number];

const TIMEZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Asia/Kolkata', 'UTC'];

/** "2026-11-12T09:00" (wall time in the post's zone) shown as written, with its zone. */
/** "2027-01-20 10:00 (America/Chicago)": the wall time to the minute, as the other screens show it (the API may send seconds). */
const wallTime = (p: Pick<Publication, 'publish_at' | 'timezone'>, t: Tx) => (p.publish_at ? `${p.publish_at.replace('T', ' ').slice(0, 16)} (${p.timezone})` : t('As soon as possible'));

/**
 * The publishing planner (NRC-24, eight networks NRC-39), the next release: what is scheduled, a
 * calendar of it, what needs attention and what was sent, with each account's own result, on the
 * sample data of the simulation. The live list at /marketing/publications runs on the backend's
 * GET /publications (PublicationsList.tsx). Simulation never marks anything as live, and an account
 * without a publishing API is handed off to post by hand, never shown as published.
 */
export default function PublicationsPlanner(): ReactElement {
  const t = useT();
  const publicationsInDev = useInDevelopment('publishingPlanner');
  const { can } = useAuth();
  // The view decides the usual order (upcoming: soonest first; the others: newest first), so it is read first.
  const [view] = useUrlChoice<View>('view', 'upcoming', VIEWS);
  const list = useUrlList({ filters: PUB_FILTER_KEYS, dates: PUB_DATE_KEYS, sorts: PUBLICATION_SORTS,
    defaultSort: { sortKey: 'publish_at', direction: view === 'upcoming' ? 'ascending' : 'descending' } });
  const { setPage, setSort, setFilters } = list;
  const { search, setSearch, settled } = useListSearch(setPage);
  const listView: PublicationView = view === 'calendar' ? 'upcoming' : view;
  // Not fetched while publishing is in development: the backend has no /publications yet.
  const pubs = usePublicationSearch(publicationQueryOf({ view: listView, filters: list.filters, search: settled, page: list.page, pageSize: list.pageSize, sort: list.sort }),
    !publicationsInDev);
  const [opened, setOpened] = useState<Publication | null>(null);
  // Schedule a post: false when closed, or the wall time a calendar day filled in ('' for none).
  const [scheduling, setScheduling] = useState<string | false>(false);
  const [moving, setMoving] = useState<Publication | null>(null);
  const [cancelling, setCancelling] = useState<Publication | null>(null);
  const page = pubs.data;
  const rows = page?.items ?? [];
  const sets = useAccountSets();
  const columns = useMemo(() => publicationColumns(setOpened, sets, t), [sets, t]);
  const sortPlugin = useTableSortable<Publication>({ sort: [list.sort], onSortChange: (st) => setSort(asPubSort(st[0])), allowUnsortedState: false });
  // A click on a row that failed or was blocked opens its reason under it (option 7C); on any other row, the side panel.
  const { open: openPlugin, why: whyPlugin } = useWhyRows<Publication>({ keyOf, whyOf: whyNotPosted, nameOf: postTitle, onOpen: setOpened });
  const plugins = useMemo(() => ({ open: openPlugin, sort: sortPlugin, why: whyPlugin }), [openPlugin, sortPlugin, whyPlugin]);
  // The open post as the latest page has it, so a change made in the panel shows at once.
  const open = opened && (rows.find((p) => p.publication_id === opened.publication_id) ?? opened);
  const active = (['state', 'channel'] as const).filter((k) => list.filters[k]).length + (list.filters.publish_from ? 1 : 0);
  const filtered = !!settled.trim() || active > 0;
  const clearFilters = () => {
    setSearch('');
    setFilters({ state: undefined, channel: undefined, publish_from: undefined, publish_to: undefined });
  };
  const attention = page?.counts.attention;

  if (publicationsInDev) {
    return (
      <VStack gap={8}>
        <PageHeader crumbs={PLANNER_CRUMBS} title="Publishing planner" description="Schedule approved posts to several networks and follow each one's result." />
        <InDevelopment feature="The publishing planner" description="The calendar and scheduling to several networks are being built. The Publications page lists what was sent to Facebook Pages." />
      </VStack>
    );
  }

  return (
    <VStack gap={8}>
      <PageHeader crumbs={PLANNER_CRUMBS} title="Publishing planner" description="Schedule approved posts and follow each account's result." info={TERMS.publications.scheduledVsPublished.meaning}
        actions={can('publication:manage') ? <Button variant="primary" icon="cal" data-tour="schedule-post" tip="Pick an approved version and the accounts to post it to" onClick={() => setScheduling('')}>Schedule a post</Button> : undefined} />
      <Alert tone="info" icon="clock" title="Next release · preview">
        The calendar and scheduling to several networks come in the next release. Posts sent to Facebook Pages are on the Publications page.
      </Alert>
      <VStack gap={4}>
        <Tabs<View> data-tour="publication-tabs" value={view}
          onChange={(v) => setFilters({ view: v === 'upcoming' ? undefined : v, state: undefined }, { resetSort: true })} tabs={[
          { id: 'upcoming', label: 'Upcoming', count: page?.counts.upcoming ?? (page ? 0 : undefined) },
          { id: 'calendar', label: 'Calendar' },
          { id: 'attention', label: 'Needs attention', count: attention ?? (page ? 0 : undefined), attention: !!attention },
          { id: 'history', label: 'History', count: page?.counts.history ?? (page ? 0 : undefined) },
        ]} />
        {view !== 'calendar' && (
        <ListFilters data-tour="publication-filters" active={active} onClear={filtered ? clearFilters : undefined}
          search={<TextInput label="Search posts" labelTooltip="Type a post id, part of the caption, a study or an account to narrow the list." type="search" placeholder="Post, caption, study or account" value={search} onChange={setSearch} hasClear
            startIcon={<Icon name="search" />} />}>
            <Selector label="Status" labelTooltip="Show only the posts in one status. Clear it to see every status in this tab." width="100%" hasClear placeholder="Any status" value={list.filters.state ?? null}
              options={VIEW_STATES[listView].map((v) => ({ value: v, label: publicationWord(v) }))}
              onChange={(v) => setFilters({ state: v ?? undefined })} />
          <Selector label="Network" labelTooltip="Show only the posts sent to one network. Clear it to see every network." width="100%" hasClear placeholder="Every network" value={list.filters.channel ?? null}
            options={SocialChannel.options.map((c) => ({ value: c, label: PLATFORM_NAME[c] }))}
            onChange={(v) => setFilters({ channel: v ?? undefined })} />
            <DateRangeInput label="Publish date" plain width="100%" placeholder="Any date" presets={DATE_PRESETS}
              value={rangeOf(list.filters.publish_from, list.filters.publish_to)}
              onChange={(r) => setFilters({ publish_from: r?.start, publish_to: r?.end })} />
        </ListFilters>
        )}
        <section aria-label={t('Publications')} data-tour="publication-list">
          {view === 'calendar'
            ? <PublicationsCalendar search={search} setSearch={setSearch} settled={settled} canManage={can('publication:manage')}
                onOpen={setOpened} onReschedule={setMoving} onCancel={setCancelling} onSchedule={(at) => setScheduling(at)} />
            : (
              <QueryState query={pubs} what="publications">
                {() => (rows.length && page
                  ? (
                    <ListArea pager={(
                      <ListPager page={page.page} pageSize={page.page_size} total={page.total} what="posts" onPage={setPage} onPageSize={list.setPageSize} />
                    )}>
                      <Table<Publication> data={rows} columns={columns} idKey="publication_id" density="balanced" dividers="rows" hasHover plugins={plugins} />
                    </ListArea>
                  )
                  : filtered
                    ? <EmptyState icon="search" title="No posts match" description="Change or clear the filters, or look in another tab."
                        action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>} />
                    : <EmptyState icon={view === 'attention' ? 'check' : 'cal'} title={view === 'upcoming' ? 'Nothing scheduled' : view === 'attention' ? 'All results confirmed' : 'No history yet'} />)}
              </QueryState>
            )}
        </section>
      </VStack>
      {open && <PublicationDrawer pub={open} onClose={() => setOpened(null)} />}
      {scheduling !== false && <ScheduleDialog initialAt={scheduling || undefined} onClose={() => setScheduling(false)} />}
      {moving && <RescheduleDialog pub={moving} onClose={() => setMoving(null)} />}
      {cancelling && <CancelPostDialog pub={cancelling} onClose={() => setCancelling(null)} />}
    </VStack>
  );
}

/** A header click's sort, if it is a column the server can sort by. */
const asPubSort = (e: { sortKey: string; direction: SortEntry['direction'] } | undefined): SortEntry<PublicationSort> | undefined =>
  e && (PUBLICATION_SORTS as readonly string[]).includes(e.sortKey) ? { sortKey: e.sortKey as PublicationSort, direction: e.direction } : undefined;

const keyOf = (p: Publication): string => p.publication_id;
/** A post that went out has no reason, whatever note its record keeps. */
const whyNotPosted = (p: Publication): string | undefined => (VIEW_STATES.attention.includes(p.state) ? whyOf(p) : undefined);

/** The post by its brief, which the search does not send, so it is read from the post; its caption under it. */
function PostCell({ p, onOpen }: { p: Publication; onOpen: (p: Publication) => void }): ReactElement {
  const t = useT();
  const name = usePostName(p.creative_id, postTitle(p));
  return (
    <VStack gap={0.5} hAlign="start">
      <Link onClick={() => onOpen(p)}>{name}</Link>
      <Text type="supporting" color="secondary" maxLines={1}>{`${t('Version {n}', { n: p.creative_version })} · ${p.caption}`}</Text>
    </VStack>
  );
}

function publicationColumns(onOpen: (p: Publication) => void, sets: ReadonlyMap<string, string>, t: ReturnType<typeof useT>): TableColumn<Publication>[] {
  return [
    {
      key: 'caption', header: t('Post'), width: proportional(3, { minWidth: 220 }), sortable: { sortKey: 'creative_id' },
      renderCell: (p) => <PostCell p={p} onOpen={onOpen} />,
    },
    { key: 'channels', header: t('Account'), width: proportional(2, { minWidth: 170 }), renderCell: (p) => (
        <VStack gap={2}>
          {p.channels.map((c) => (
            <AccountCell key={c.account_id} channel={c.channel} accountId={c.account_id} name={c.account_name} set={sets.get(c.account_id)} permalink={c.permalink} />
          ))}
        </VStack>
      ) },
    { key: 'publish_at', header: t('When'), width: pixel(200), sortable: true, renderCell: (p) => <WhenCell p={p} /> },
    { key: 'created_by', header: t('Posted by'), width: pixel(160), renderCell: (p) => <PostedBy id={p.created_by} /> },
    { key: 'state', header: t('Status'), width: pixel(160), renderCell: (p) => <PublicationBadge value={p.state} /> },
  ];
}

/**
 * When a post went out, or is set to (Praneeth, 15 Dec 2026: History must show the real date and
 * time, never "As soon as possible" for a post that already went out). The search does not send
 * published_at yet, so a published post with no planned time reads it from its own record
 * (GET /publications/{id}); once the search sends it, that call is no longer made.
 */
function WhenCell({ p }: { p: Publication }): ReactElement {
  const tenant = useSession().context.tenant.tenant_id;
  const record = useQuery({
    queryKey: ['publish', tenant, 'publication', p.publication_id],
    queryFn: ({ signal }) => publicationsApi.get(p.publication_id, signal),
    enabled: needsRecordTime(p),
    staleTime: 5 * 60_000,
  });
  return <WhenText when={whenShown(p, record.data, record.isPending)} />;
}

/* ---------- Detail ---------- */

function PublicationDrawer({ pub, onClose }: { pub: Publication; onClose: () => void }) {
  const t = useT();
  const { can } = useAuth();
  const [confirm, setConfirm] = useState(false);
  const [moving, setMoving] = useState(false);
  const manage = can('publication:manage');
  const cancellable = manage && (pub.state === 'SCHEDULED' || pub.state === 'QUEUED');
  const manual = pub.channels.filter((c) => c.state === 'MANUAL');

  /** The hand-off for accounts with no publishing API: the exact caption and what to post where. */
  const downloadHandoff = () => {
    const text = [
      t('Post: {title}, approved version {n}', { title: postTitle(pub), n: pub.creative_version }),
      t('When: {when}', { when: wallTime(pub, t) }),
      '',
      ...manual.map((c) => `${PLATFORM_NAME[c.channel]} · ${c.account_name} · ${c.format}`),
      '',
      t('Caption, exactly as approved:'),
      pub.caption,
      '',
      t('Post this by hand. Marketing cannot confirm it was posted, so it never shows as published.'),
    ].join('\r\n');
    saveFile(`post-by-hand-${pub.publication_id}.txt`, new Blob([text], { type: 'text/plain' }));
  };

  return (
    <Drawer open onClose={onClose} title={`${postTitle(pub)} · ${t('version {n}', { n: pub.creative_version })}`} subtitle={pub.study_title} badge={<PublicationBadge value={pub.state} />}
      footer={cancellable ? (
        <HStack gap={2} wrap="wrap">
          {cancellable && pub.state === 'SCHEDULED' && <Button variant="secondary" icon="cal" tip="Move this post to another date and time" onClick={() => setMoving(true)}>Reschedule</Button>}
          {cancellable && <Button variant="danger" tip="Stop this post before it is sent. You confirm first." onClick={() => setConfirm(true)}>Cancel this post</Button>}
        </HStack>
      ) : undefined}>
      <VStack gap={5}>
        {pub.state === 'UNKNOWN' && (
          <Alert tone="waiting" title="Result not confirmed">
            The network did not confirm whether this was posted. Check the page itself before doing anything; trying again could post it twice.
          </Alert>
        )}
        {pub.state_reason && pub.state !== 'UNKNOWN' && <Alert tone={pub.state === 'FAILED' || pub.state === 'PARTIAL' ? 'blocked' : 'info'} title={pub.state_reason} />}
        {manual.length > 0 && (
          <Alert tone="info" title="Some accounts are posted by hand"
            action={<Button size="sm" variant="secondary" icon="dl" tip="Save a text file with the exact caption and where to post it" onClick={downloadHandoff}>Download for posting by hand</Button>}>
            {t(manual.length === 1
              ? '{names} has no publishing API. Post it yourself; Marketing cannot confirm it, so it is never marked published.'
              : '{names} have no publishing API. Post it yourself; Marketing cannot confirm it, so it is never marked published.', { names: manual.map((c) => c.account_name).join(', ') })}
          </Alert>
        )}
        <MetadataList>
          <MetadataListItem label={t('When')}><WhenCell p={pub} /></MetadataListItem>
          <MetadataListItem label={t('Scheduled by')}><Person id={pub.created_by} /> · {fmtDateTime(pub.created_at)}</MetadataListItem>
          <MetadataListItem label={t('Draft')}><Link href={`/marketing/create/${encodeURIComponent(pub.creative_id)}`}>{t('Open the draft')}</Link></MetadataListItem>
        </MetadataList>
        <Divider />
        <VStack gap={2}>
          <HStack gap={1} vAlign="center">
            <Heading level={3}>{t('Result per account')}</Heading>
            <InfoTip text={TERMS.publications.resultPerAccount.meaning} label={t('What "Result per account" means')} />
          </HStack>
          <List hasDividers aria-label={t('Result per account')}>
            {pub.channels.map((c) => (
              <ListItem key={c.account_id} label={c.account_name} align="start"
                startContent={<PlatformLogo platform={c.channel} decorative />}
                description={(
                  <VStack gap={0.5}>
                    <Text type="supporting" color="secondary">{PLATFORM_NAME[c.channel]} · {c.format}</Text>
                    {c.error && <Text type="supporting" wordBreak="break-word">{c.error}</Text>}
                    {c.permalink && <Link href={c.permalink} target="_blank">{t('Open the post on {platform}', { platform: PLATFORM_NAME[c.channel] })}</Link>}
                  </VStack>
                )}
                endContent={<PublicationBadge value={c.state} />} />
            ))}
          </List>
          {pub.state === 'PARTIAL' && <Text type="supporting" color="secondary">{t('Only the failed account would be retried. Accounts that posted are never posted to again.')}</Text>}
        </VStack>
        <Divider />
        <VStack gap={2}>
          <Heading level={3}>{t('Caption')}</Heading>
          <Text type="body" wordBreak="break-word">{pub.caption}</Text>
        </VStack>
      </VStack>
      {confirm && <CancelPostDialog pub={pub} onClose={() => setConfirm(false)} />}
      {moving && <RescheduleDialog pub={pub} onClose={() => setMoving(false)} />}
    </Drawer>
  );
}

/**
 * The version a dialog acts on (Vishnu, PR #34): read once when it opens and held. When that read
 * no longer shows the time of the row the person clicked, someone moved the post in between: the
 * dialog says so and the list reloads, and nothing is sent.
 */
function usePinnedVersion(pub: Publication): { version: number | undefined; loading: boolean; failed: boolean; changed: boolean } {
  const pin = usePinnedPublication(pub.publication_id);
  const refresh = useRefreshPublications();
  const changed = !!pin.data && !pinMatchesRow(pub, pin.data);
  useEffect(() => { if (changed) refresh(); }, [changed, refresh]);
  return { version: changed ? undefined : pin.data?.version, loading: pin.isPending, failed: pin.isError, changed };
}

/** "Cancel this post?", from the post's panel and from the calendar's pop-up. */
function CancelPostDialog({ pub, onClose }: { pub: Publication; onClose: () => void }) {
  const t = useT();
  const { toast } = useToast();
  const refresh = useRefreshPublications();
  const pin = usePinnedVersion(pub);
  const cancel = useWorkspaceMutation((version: number) => workspaceApi.cancelPublication(pub.publication_id, version), ['publications']);
  return (
    <AlertDialog isOpen onOpenChange={(o) => { if (!o) onClose(); }} title={t('Cancel this post?')}
      description={t(pin.changed ? POST_CHANGED : pin.failed ? 'The post could not be loaded. Close this and try again.' : 'It has not been sent yet. Cancelling stops it; you can schedule the approved version again later.')}
      actionLabel={t('Cancel post')} cancelLabel={t('Keep it scheduled')} isActionLoading={cancel.isPending || pin.loading}
      onAction={async () => {
        if (pin.version === undefined) { onClose(); if (pin.changed) toast(POST_CHANGED, 'blocked'); return; }
        try {
          await cancel.mutateAsync([pin.version]);
          onClose();
          toast('Post cancelled', 'done', 'Nothing was sent. The post stays approved.');
        } catch (e) {
          onClose();
          if (isStaleChange(e)) refresh();
          toast(isApiError(e) ? e.message : 'The post could not be cancelled', 'blocked');
        }
      }} />
  );
}

function RescheduleDialog({ pub, onClose }: { pub: Publication; onClose: () => void }) {
  const t = useT();
  const now = useNow();
  const { toast } = useToast();
  const [publishAt, setPublishAt] = useState<ISODateTimeString | undefined>(pub.publish_at as ISODateTimeString | undefined);
  const [timezone, setTimezone] = useState(pub.timezone);
  const [error, setError] = useState('');
  const [refused, setRefused] = useState(false);
  const refresh = useRefreshPublications();
  const pin = usePinnedVersion(pub);
  const stale = pin.changed || refused;
  const move = useWorkspaceMutation((version: number, at: string, tz: string) => workspaceApi.reschedule(pub.publication_id, version, at, tz), ['publications']);

  const submit = async () => {
    if (pin.version === undefined || refused) return;
    if (!publishAt) { setError(t('Choose a date and time.')); return; }
    try {
      const p = await move.mutateAsync([pin.version, publishAt, timezone]);
      toast('Post rescheduled', 'done', wallTime(p, t));
      onClose();
    } catch (e) {
      // Someone moved it after this dialog opened: say so, reload the list, and send nothing more.
      if (isStaleChange(e)) { setRefused(true); refresh(); return; }
      setError((fieldMessagesOf(e).scheduled_local_time ?? fieldMessagesOf(e).publish_at) ?? (isApiError(e) ? e.message : t('The post could not be moved.')));
    }
  };

  return (
    <Modal open onClose={onClose} title="Reschedule" size="md"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={move.isPending || pin.loading} disabled={stale || pin.failed} onClick={() => void submit()}>Move the post</Button>
        </>
      )}>
      <VStack gap={4}>
        {stale && <Alert tone="blocked" title={POST_CHANGED} />}
        {pin.failed && <Alert tone="blocked" title="The post could not be loaded. Close this and try again." />}
        <DateTimeInput label="New date and time" isRequired value={publishAt}
          min={new Date(now + 5 * 60_000).toISOString().slice(0, 16) as ISODateTimeString}
          status={error ? { type: 'error', message: error } : undefined}
          onChange={(v) => { setPublishAt(v); setError(''); }} labelTooltip="The new time to send the post, on the clock of the time zone you choose. Daylight-saving changes are handled by the time zone." />
        <Selector label="Time zone" plain value={timezone} onChange={(v) => v && setTimezone(v)} options={TIMEZONES} width="100%" hasSearch />
        <Text type="supporting" color="secondary">{t('The same approved version is sent to the same accounts. Nothing is sent twice.')}</Text>
      </VStack>
    </Modal>
  );
}

/* ---------- Schedule ---------- */

/** An approved version in the picker; the request itself rides along. */
interface ApprovedItem { id: string; label: string; auxiliaryData: ApprovalRequest }

/**
 * The approved versions, searched on the server as the person types (there can be thousands),
 * 20 at a time. A newer search cancels the one still on its way. Made once per dialog.
 */
function approvedSource(t: Tx): NonNullable<ComponentProps<typeof Typeahead<ApprovedItem>>['searchSource']> {
  let inFlight: AbortController | null = null;
  const find = async (q: string): Promise<ApprovedItem[]> => {
    inFlight?.abort();
    const ctrl = new AbortController();
    inFlight = ctrl;
    const page = await workspaceApi.searchApprovals({ state: ['APPROVED'], ...(q.trim() ? { q: q.trim() } : {}), sort: 'submitted_at', direction: 'desc', page: 1, page_size: DEFAULT_PAGE_SIZE }, ctrl.signal);
    return page.items.map((a) => ({ id: `${a.creative_id}|${a.creative_version}`, label: `${postTitle(a)} · ${t('version {n}', { n: a.creative_version })}`, auxiliaryData: a }));
  };
  return { search: (q: string) => find(q), bootstrap: () => find(''), cancel: () => inFlight?.abort() };
}

/**
 * Schedule a post (agreed 9 Dec 2026): pick the approved post here, then publish it on its
 * Publish page, the one place that sends to the API. The approval names the account(s) it goes
 * to, so they are not chosen here. A calendar day passes its time on (?at=), already filled in.
 */
function ScheduleDialog({ initialAt, onClose }: { initialAt?: string; onClose: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const [chosenItem, setChosenItem] = useState<ApprovedItem | null>(null);
  const [source] = useState(() => approvedSource(t));
  const [problem, setProblem] = useState('');
  const chosen = chosenItem?.auxiliaryData;

  const next = () => {
    if (!chosen) { setProblem(t('Choose an approved post.')); return; }
    const at = initialAt ? `?at=${encodeURIComponent(initialAt)}` : '';
    void navigate(`/marketing/publications/publish/${encodeURIComponent(chosen.creative_id)}${at}`);
  };

  return (
    <Modal open onClose={onClose} title="Schedule a post" size="lg"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={next}>Continue</Button>
        </>
      )}>
      <VStack gap={4}>
        <Typeahead<ApprovedItem> label="Approved post" labelTooltip="The approved post to schedule. Search by its id, caption or study, then pick it." isRequired value={chosenItem} placeholder="Search by id, caption or study"
          searchSource={source} hasEntriesOnFocus hasClear
          emptySearchText="No approved post matches. A reviewer must approve a post first."
          onChange={(v) => { setChosenItem(v); setProblem(''); }}
          status={problem ? { type: 'error', message: problem } : undefined} statusVariant="detached" />
        {chosen && <ChosenPost key={chosenItem?.id} approval={chosen} />}
        <Text type="supporting" color="secondary">{t('Next, choose when it is sent. It goes to the accounts the reviewer approved.')}</Text>
      </VStack>
    </Modal>
  );
}
