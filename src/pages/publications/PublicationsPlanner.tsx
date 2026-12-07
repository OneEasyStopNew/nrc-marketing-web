import { useUrlChoice } from '@/lib/urlState';
import { useMemo, useState, type ReactElement } from 'react';
import { useNow } from '@/lib/useNow';
import { PLATFORM_NAME, PlatformLogo } from '@/components/ui/PlatformLogo';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { CheckboxList, CheckboxListItem } from '@astryxdesign/core/CheckboxList';
import { DateTimeInput, type ISODateTimeString } from '@astryxdesign/core/DateTimeInput';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Selector } from '@/components/ui/Selector';
import { Table, pixel, proportional, useTableSortable, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { useAuth } from '@/auth/AuthProvider';
import { fieldMessagesOf, isApiError } from '@/api/errors';
import { PUBLICATION_SORTS, SocialChannel, workspaceApi, type ApprovalRequest, type Publication, type PublicationRequest, type PublicationSort, type PublicationTarget, type PublicationView, type SocialAccount } from '@/api/workspace';
import { DEFAULT_PAGE_SIZE, useUrlList, type SortEntry } from '@/lib/listState';
import { DATE_PRESETS, ListFilters, rangeOf, useListSearch } from '@/components/ui/ListFilters';
import { Icon } from '@/components/ui/Icon';
import { DateRangeInput } from '@astryxdesign/core/DateRangeInput';
import { Typeahead, type SearchSource } from '@astryxdesign/core/Typeahead';
import { PUB_DATE_KEYS, PUB_FILTER_KEYS, publicationQueryOf, VIEW_STATES } from './pubList';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert, EmptyState, ListPager, PageHeader, Tabs } from '@/components/ui/Misc';
import { Drawer, Modal } from '@/components/ui/Overlay';
import { useToast } from '@/components/ui/Toast';
import { InfoTip } from '@/components/ui/InfoTip';
import { TERMS } from '@/config/help';
import { saveFile } from '@/lib/download';
import { charCount, fmtDateTime } from '@/lib/utils';
import { useAccounts, usePublicationSearch, useSocialSets, useWorkspaceMutation } from '@/pages/shared/queries';
import { AccountBadge, InDevelopment, PublicationBadge, QueryState, publicationWord, relTime, useInDevelopment } from '@/pages/shared/ui';
import { runAsAdHref } from '@/pages/ads/parts';
import { FIELD_LABEL } from '@/pages/accounts/accountRules';
import { PublicationsCalendar } from './PublicationsCalendar';
import { ChosenPost } from './ChosenPost';

const PLANNER_CRUMBS = [{ label: 'Publications', to: '/marketing/publications' }, { label: 'Publishing planner' }];

const VIEWS = ['upcoming', 'calendar', 'attention', 'history'] as const;
type View = (typeof VIEWS)[number];

const TIMEZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Asia/Kolkata', 'UTC'];
const localZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return 'UTC'; } };
const defaultZone = () => (TIMEZONES.includes(localZone()) ? localZone() : 'America/New_York');

/** "2026-11-12T09:00" (wall time in the post's zone) shown as written, with its zone. */
const wallTime = (p: Pick<Publication, 'publish_at' | 'timezone'>) => (p.publish_at ? `${p.publish_at.replace('T', ' ')} (${p.timezone})` : 'As soon as possible');

/**
 * The publishing planner (NRC-24, eight networks NRC-39), the next release: what is scheduled, a
 * calendar of it, what needs attention and what was sent, with each account's own result, on the
 * sample data of the simulation. The live list at /marketing/publications runs on the backend's
 * GET /publications (PublicationsList.tsx). Simulation never marks anything as live, and an account
 * without a publishing API is handed off to post by hand, never shown as published.
 */
export default function PublicationsPlanner(): ReactElement {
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
  const columns = useMemo(() => publicationColumns(setOpened), []);
  const sortPlugin = useTableSortable<Publication>({ sort: [list.sort], onSortChange: (st) => setSort(asPubSort(st[0])), allowUnsortedState: false });
  const plugins = useMemo(() => ({ sort: sortPlugin }), [sortPlugin]);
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
        The calendar and scheduling to several networks come in the next release. This page shows sample data. Posts sent to Facebook Pages are on the Publications page.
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
          search={<TextInput label="Search posts" type="search" placeholder="Post, caption, study or account" value={search} onChange={setSearch} hasClear
            startIcon={<Icon name="search" />} />}>
            <Selector label="Status" width="100%" hasClear placeholder="Any status" value={list.filters.state ?? null}
              options={VIEW_STATES[listView].map((v) => ({ value: v, label: publicationWord(v) }))}
              onChange={(v) => setFilters({ state: v ?? undefined })} />
          <Selector label="Network" width="100%" hasClear placeholder="Every network" value={list.filters.channel ?? null}
            options={SocialChannel.options.map((c) => ({ value: c, label: PLATFORM_NAME[c] }))}
            onChange={(v) => setFilters({ channel: v ?? undefined })} />
            <DateRangeInput label="Publish date" width="100%" placeholder="Any date" presets={DATE_PRESETS}
              value={rangeOf(list.filters.publish_from, list.filters.publish_to)}
              onChange={(r) => setFilters({ publish_from: r?.start, publish_to: r?.end })} />
        </ListFilters>
        )}
        <section aria-label="Publications" data-tour="publication-list">
          {view === 'calendar'
            ? <PublicationsCalendar search={search} setSearch={setSearch} settled={settled} canManage={can('publication:manage')}
                onOpen={setOpened} onReschedule={setMoving} onCancel={setCancelling} onSchedule={(at) => setScheduling(at)} />
            : (
              <QueryState query={pubs} what="publications">
                {() => (rows.length && page
                  ? (
                    <VStack gap={3}>
                      <Table<Publication> data={rows} columns={columns} idKey="publication_id" density="balanced" dividers="rows" hasHover plugins={plugins} />
                      <ListPager page={page.page} pageSize={page.page_size} total={page.total} what="posts" onPage={setPage} onPageSize={list.setPageSize} />
                    </VStack>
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

function publicationColumns(onOpen: (p: Publication) => void): TableColumn<Publication>[] {
  return [
    {
      key: 'caption', header: 'Post', width: proportional(3, { minWidth: 220 }), sortable: { sortKey: 'creative_id' },
      renderCell: (p) => (
        <VStack gap={0.5} hAlign="start">
          <Link onClick={() => onOpen(p)}>{p.creative_id} · version {p.creative_version}</Link>
          <Text type="supporting" color="secondary" maxLines={1}>{p.caption}</Text>
        </VStack>
      ),
    },
    { key: 'channels', header: 'Accounts', width: proportional(2), renderCell: (p) => (
        <VStack gap={1}>
          {p.channels.map((c) => (
            <HStack key={c.account_id} gap={2} vAlign="center">
              <PlatformLogo platform={c.channel} size={16} />
              <Text type="body" maxLines={1}>{c.account_name}</Text>
            </HStack>
          ))}
        </VStack>
      ) },
    { key: 'publish_at', header: 'When', width: pixel(200), sortable: true, renderCell: (p) => (p.publish_at
        ? <VStack gap={0.5}><Text type="body" hasTabularNumbers>{p.publish_at.replace('T', ' ')}</Text><Text type="supporting" color="secondary">{p.timezone}</Text></VStack>
        : <Text type="body">As soon as possible</Text>) },
    { key: 'state', header: 'Status', width: pixel(160), renderCell: (p) => <PublicationBadge value={p.state} /> },
  ];
}

/* ---------- Detail ---------- */

function PublicationDrawer({ pub, onClose }: { pub: Publication; onClose: () => void }) {
  const { can } = useAuth();
  const [confirm, setConfirm] = useState(false);
  const [moving, setMoving] = useState(false);
  const manage = can('publication:manage');
  const cancellable = manage && (pub.state === 'SCHEDULED' || pub.state === 'QUEUED');
  const manual = pub.channels.filter((c) => c.state === 'MANUAL');
  // Meta ads (NRC-55): a post live on a Facebook Page can run as an ad. The ads page checks approval and the rules.
  const adsInDev = useInDevelopment('adCampaigns');
  const canRunAsAd = manage && !adsInDev && pub.channels.some((c) => c.channel === 'facebook' && c.state === 'PUBLISHED');

  /** The hand-off for accounts with no publishing API: the exact caption and what to post where. */
  const downloadHandoff = () => {
    const text = [
      `Post ${pub.creative_id}, approved version ${pub.creative_version}`,
      `When: ${wallTime(pub)}`,
      '',
      ...manual.map((c) => `${PLATFORM_NAME[c.channel]} · ${c.account_name} · ${c.format}`),
      '',
      'Caption, exactly as approved:',
      pub.caption,
      '',
      'Post this by hand. Marketing cannot confirm it was posted, so it never shows as published.',
    ].join('\r\n');
    saveFile(`post-by-hand-${pub.publication_id}.txt`, new Blob([text], { type: 'text/plain' }));
  };

  return (
    <Drawer open onClose={onClose} title={`${pub.creative_id} · version ${pub.creative_version}`} subtitle={pub.study_title} badge={<PublicationBadge value={pub.state} />}
      footer={cancellable || canRunAsAd ? (
        <HStack gap={2} wrap="wrap">
          {canRunAsAd && <Button variant="secondary" icon="mega" href={runAsAdHref(pub.publication_id)} tip="Use this Facebook post as a Meta ad. You set the audience and budget; it starts paused until a second person activates it.">Run as ad</Button>}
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
            {manual.map((c) => c.account_name).join(', ')} {manual.length === 1 ? 'has' : 'have'} no publishing API. Post it yourself; Marketing cannot confirm it, so it is never marked published.
          </Alert>
        )}
        <MetadataList>
          <MetadataListItem label="When">{wallTime(pub)}</MetadataListItem>
          <MetadataListItem label="Scheduled by">{pub.created_by} · {fmtDateTime(pub.created_at)}</MetadataListItem>
          <MetadataListItem label="Draft"><Link href={`/marketing/create/${encodeURIComponent(pub.creative_id)}`}>{pub.creative_id}</Link></MetadataListItem>
        </MetadataList>
        <Divider />
        <VStack gap={2}>
          <HStack gap={1} vAlign="center">
            <Heading level={3}>Result per account</Heading>
            <InfoTip text={TERMS.publications.resultPerAccount.meaning} label={'What "Result per account" means'} />
          </HStack>
          <List hasDividers aria-label="Result per account">
            {pub.channels.map((c) => (
              <ListItem key={c.account_id} label={c.account_name} align="start"
                startContent={<PlatformLogo platform={c.channel} decorative />}
                description={(
                  <VStack gap={0.5}>
                    <Text type="supporting" color="secondary">{PLATFORM_NAME[c.channel]} · {c.format}</Text>
                    {c.error && <Text type="supporting" wordBreak="break-word">{c.error}</Text>}
                    {c.permalink && <Link href={c.permalink} target="_blank">View post</Link>}
                  </VStack>
                )}
                endContent={<PublicationBadge value={c.state} />} />
            ))}
          </List>
          {pub.state === 'PARTIAL' && <Text type="supporting" color="secondary">Only the failed account would be retried. Accounts that posted are never posted to again.</Text>}
        </VStack>
        <Divider />
        <VStack gap={2}>
          <Heading level={3}>Caption</Heading>
          <Text type="body" wordBreak="break-word">{pub.caption}</Text>
        </VStack>
      </VStack>
      {confirm && <CancelPostDialog pub={pub} onClose={() => setConfirm(false)} />}
      {moving && <RescheduleDialog pub={pub} onClose={() => setMoving(false)} />}
    </Drawer>
  );
}

/** "Cancel this post?", from the post's panel and from the calendar's pop-up. */
function CancelPostDialog({ pub, onClose }: { pub: Publication; onClose: () => void }) {
  const { toast } = useToast();
  const cancel = useWorkspaceMutation((id: string) => workspaceApi.cancelPublication(id), ['publications']);
  return (
    <AlertDialog isOpen onOpenChange={(o) => { if (!o) onClose(); }} title="Cancel this post?"
      description="It has not been sent yet. Cancelling stops it; you can schedule the approved version again later."
      actionLabel="Cancel post" cancelLabel="Keep it scheduled" isActionLoading={cancel.isPending}
      onAction={async () => {
        try {
          await cancel.mutateAsync([pub.publication_id]);
          onClose();
          toast('Post cancelled', 'done', 'Nothing was sent. The post stays approved.');
        } catch (e) {
          onClose();
          toast(isApiError(e) ? e.message : 'The post could not be cancelled', 'blocked');
        }
      }} />
  );
}

function RescheduleDialog({ pub, onClose }: { pub: Publication; onClose: () => void }) {
  const now = useNow();
  const { toast } = useToast();
  const [publishAt, setPublishAt] = useState<ISODateTimeString | undefined>(pub.publish_at as ISODateTimeString | undefined);
  const [timezone, setTimezone] = useState(pub.timezone);
  const [error, setError] = useState('');
  const move = useWorkspaceMutation((at: string, tz: string) => workspaceApi.reschedule(pub.publication_id, at, tz), ['publications']);

  const submit = async () => {
    if (!publishAt) { setError('Choose a date and time.'); return; }
    try {
      const p = await move.mutateAsync([publishAt, timezone]);
      toast('Post rescheduled', 'done', wallTime(p));
      onClose();
    } catch (e) {
      setError(fieldMessagesOf(e).publish_at ?? (isApiError(e) ? e.message : 'The post could not be moved.'));
    }
  };

  return (
    <Modal open onClose={onClose} title="Reschedule" size="md"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={move.isPending} onClick={() => void submit()}>Move the post</Button>
        </>
      )}>
      <VStack gap={4}>
        <DateTimeInput label="New date and time" isRequired value={publishAt}
          min={new Date(now + 5 * 60_000).toISOString().slice(0, 16) as ISODateTimeString}
          status={error ? { type: 'error', message: error } : undefined}
          onChange={(v) => { setPublishAt(v); setError(''); }} description="In the time zone you choose. Daylight-saving changes are handled by the time zone." />
        <Selector label="Time zone" value={timezone} onChange={(v) => v && setTimezone(v)} options={TIMEZONES} width="100%" hasSearch />
        <Text type="supporting" color="secondary">The same approved version is sent to the same accounts. Nothing is sent twice.</Text>
      </VStack>
    </Modal>
  );
}

/* ---------- Schedule ---------- */

type Settings = Omit<PublicationTarget, 'account_id'>;

/** Formats that carry the approved post's picture. Approved posts are image posts; video-only formats cannot take one. */
const IMAGE_FORMATS = ['Feed image', 'Carousel', 'Pin', 'Story'];
const formatsFor = (a: SocialAccount): string[] => a.formats.filter((f) => IMAGE_FORMATS.includes(f));

/** Why this account cannot take the post as approved, or null when it can. */
function blockOf(a: SocialAccount, caption: string, s: Settings | undefined): string | null {
  if (a.state !== 'CONNECTED' && a.state !== 'TEST_ONLY') return a.state_reason ?? 'Reconnect it first.';
  if (!a.formats.length) return 'It cannot post anything until it is fixed.';
  if (!formatsFor(a).length) return `${PLATFORM_NAME[a.channel]} here takes ${a.formats.join(', ')} only, and this post is an image. Make a video version of the post for it.`;
  if (a.caption_max != null && charCount(caption) > a.caption_max) {
    return `The caption is ${charCount(caption)} characters; this account takes ${a.caption_max}. Shorten it in the draft and have it approved again.`;
  }
  if (!s) return null;
  if (a.required_fields.includes('title') && !s.title?.trim()) return 'Add a title.';
  if (a.required_fields.includes('privacy') && !s.privacy) return 'Choose who can see it.';
  if (a.required_fields.includes('ai_disclosure') && s.ai_disclosure == null) return 'Say whether it was made with AI.';
  return null;
}

/** An approved version in the picker; the request itself rides along. */
interface ApprovedItem { id: string; label: string; auxiliaryData: ApprovalRequest }

/**
 * The approved versions, searched on the server as the person types (there can be thousands),
 * 20 at a time. A newer search cancels the one still on its way. Made once per dialog.
 */
function approvedSource(): SearchSource<ApprovedItem> {
  let inFlight: AbortController | null = null;
  const find = async (q: string): Promise<ApprovedItem[]> => {
    inFlight?.abort();
    const ctrl = new AbortController();
    inFlight = ctrl;
    const page = await workspaceApi.searchApprovals({ state: ['APPROVED'], ...(q.trim() ? { q: q.trim() } : {}), sort: 'submitted_at', direction: 'desc', page: 1, page_size: DEFAULT_PAGE_SIZE }, ctrl.signal);
    return page.items.map((a) => ({ id: `${a.creative_id}|${a.creative_version}`, label: `${a.creative_id} · version ${a.creative_version}`, auxiliaryData: a }));
  };
  return { search: (q: string) => find(q), bootstrap: () => find(''), cancel: () => inFlight?.abort() };
}

/** `initialAt` is a wall time ("2026-12-08T09:30") from a calendar day or time slot. */
function ScheduleDialog({ initialAt, onClose }: { initialAt?: string; onClose: () => void }) {
  const now = useNow();
  const { toast } = useToast();
  const accounts = useAccounts();
  const sets = useSocialSets();
  const [chosenItem, setChosenItem] = useState<ApprovedItem | null>(null);
  const [source] = useState(approvedSource);
  const [setId, setSetId] = useState('');
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [settings, setSettings] = useState<Record<string, Settings>>({});
  const [when, setWhen] = useState<'now' | 'later'>('later');
  const [publishAt, setPublishAt] = useState<ISODateTimeString | undefined>(initialAt as ISODateTimeString | undefined);
  const [timezone, setTimezone] = useState(defaultZone);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const schedule = useWorkspaceMutation((body: PublicationRequest) => workspaceApi.schedule(body), ['publications']);
  const chosen = chosenItem?.auxiliaryData;
  const caption = chosen?.caption ?? '';
  const inSet = (accounts.data ?? []).filter((a) => a.social_set_id === setId);
  const selected = inSet.filter((a) => accountIds.includes(a.account_id));
  const settingsOf = (a: SocialAccount): Settings => settings[a.account_id] ?? { format: formatsFor(a)[0] ?? '' };
  const patch = (id: string, p: Partial<Settings>, a: SocialAccount) => setSettings((s) => ({ ...s, [id]: { ...settingsOf(a), ...s[id], ...p } }));

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!chosen) e.version = 'Choose an approved version.';
    if (!setId) e.social_set = 'Choose a social set.';
    else if (!selected.length) e.targets = 'Choose at least one account.';
    else if (selected.some((a) => blockOf(a, caption, settingsOf(a)))) e.targets = 'Fix the accounts marked below, or leave them out.';
    if (when === 'later' && !publishAt) e.publish_at = 'Choose a date and time.';
    setErrors(e);
    if (Object.keys(e).length || !chosen) return;
    try {
      const pub = await schedule.mutateAsync([{
        creative_id: chosen.creative_id, creative_version: chosen.creative_version,
        targets: selected.map((a) => ({ account_id: a.account_id, ...settingsOf(a) })),
        publish_at: when === 'later' ? publishAt! : null, timezone,
      }]);
      const manual = pub.channels.filter((c) => c.state === 'MANUAL').length;
      toast(pub.state === 'SCHEDULED' ? 'Post scheduled' : 'Post queued', 'done',
        `${pub.state === 'SCHEDULED' ? `${wallTime(pub)}.` : 'It is sent next; check its result here.'}${manual ? ` ${manual} posted by hand: download it from the post.` : ''}`);
      onClose();
    } catch (err) {
      const f = fieldMessagesOf(err);
      if (Object.keys(f).length) setErrors(f);
      else toast(isApiError(err) ? err.message : 'The post could not be scheduled', 'blocked');
    }
  };

  return (
    <Modal open onClose={onClose} title="Schedule a post" size="xl"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={schedule.isPending} onClick={() => void submit()}>{when === 'now' ? 'Queue post' : 'Schedule post'}</Button>
        </>
      )}>
      <VStack gap={5}>
        <Typeahead<ApprovedItem> label="Approved version" isRequired value={chosenItem} placeholder="Search approved posts by id, caption or study"
          searchSource={source} hasEntriesOnFocus hasClear
          emptySearchText="No approved version matches. A reviewer must approve a post first."
          onChange={(v) => { setChosenItem(v); setErrors((x) => ({ ...x, version: '' })); }}
          status={errors.version ? { type: 'error', message: errors.version } : undefined} statusVariant="detached" />
        {chosen && <ChosenPost key={chosenItem?.id} approval={chosen} />}

        <Selector label="Social set" labelTooltip={TERMS.publications.socialSet.meaning} isRequired width="100%" value={setId || undefined} placeholder="Choose a brand or region"
          isLoading={sets.isPending}
          options={(sets.data ?? []).map((s) => ({ value: s.social_set_id, label: s.name, description: s.region }))}
          onChange={(v) => { setSetId(v ?? ''); setAccountIds([]); setErrors((x) => ({ ...x, social_set: '' })); }}
          status={errors.social_set ? { type: 'error', message: errors.social_set } : undefined} statusVariant="detached" />

        {setId && (
          <QueryState query={accounts} what="connected accounts">
            {() => (
              <CheckboxList label="Accounts" isRequired value={accountIds} onChange={(v) => { setAccountIds(v); setErrors((x) => ({ ...x, targets: '' })); }}
                status={errors.targets ? { type: 'error', message: errors.targets } : undefined}
                description="Accounts that cannot take this post say why." hasDividers>
                {inSet.map((a) => {
                  const usable = (a.state === 'CONNECTED' || a.state === 'TEST_ONLY') && a.formats.length > 0;
                  return (
                    <CheckboxListItem key={a.account_id} value={a.account_id} isDisabled={!usable}
                      label={<HStack gap={2} vAlign="center"><PlatformLogo platform={a.channel} size={16} decorative />{a.name}</HStack>}
                      description={usable
                        ? `${PLATFORM_NAME[a.channel]} · ${a.formats.join(', ')}${a.publish_mode === 'MANUAL' ? ' · posted by hand' : ''}`
                        : a.state_reason ?? 'Cannot publish'}
                      endContent={<AccountBadge value={a.state} />} />
                  );
                })}
              </CheckboxList>
            )}
          </QueryState>
        )}

        {selected.length > 0 && (
          <VStack gap={3}>
            <Heading level={3}>What each account receives</Heading>
            <Text type="supporting" color="secondary">
              Every account gets the approved caption unchanged. Changing the caption or the picture means a new version that must be checked and approved again.
            </Text>
            {selected.map((a) => {
              const s = settingsOf(a);
              const block = chosen ? blockOf(a, caption, s) : null;
              return (
                <AxCard key={a.account_id} padding={4} aria-label={`What ${a.name} receives`}>
                  <VStack gap={3}>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <PlatformLogo platform={a.channel} size={20} decorative />
                      <Text type="body" weight="semibold">{a.name}</Text>
                      <Text type="supporting" color="secondary">{PLATFORM_NAME[a.channel]}</Text>
                      {block ? <Badge variant="blocked">Cannot send</Badge> : <Badge variant="done">Ready</Badge>}
                    </HStack>
                    {block && <Alert tone="blocked" title={block} />}
                    {a.publish_mode === 'MANUAL' && (
                      <Text type="supporting" color="secondary">No publishing API: after scheduling, download the post and post it by hand. It shows as "Post by hand", never as published.</Text>
                    )}
                    <Grid columns={{ minWidth: 200 }} gap={3}>
                      <Selector label="Format" width="100%" value={s.format || undefined} placeholder="No image format" options={formatsFor(a)} onChange={(v) => v && patch(a.account_id, { format: v }, a)} />
                      {a.required_fields.includes('title') && (
                        <TextInput label="Title" isRequired width="100%" value={s.title ?? ''} onChange={(v) => patch(a.account_id, { title: v }, a)} />
                      )}
                      {a.required_fields.includes('privacy') && (
                        <Selector label="Who can see it" isRequired width="100%" value={s.privacy} placeholder="Choose"
                          options={[{ value: 'public', label: 'Everyone' }, { value: 'followers', label: 'Followers only' }, { value: 'private', label: 'Only the account' }]}
                          onChange={(v) => patch(a.account_id, { privacy: v as Settings['privacy'] }, a)} />
                      )}
                    </Grid>
                    {a.required_fields.includes('ai_disclosure') && (
                      <RadioList label="Was the picture or video made with AI?" isRequired orientation="horizontal"
                        value={s.ai_disclosure == null ? '' : s.ai_disclosure ? 'yes' : 'no'}
                        description={`${PLATFORM_NAME[a.channel]} labels AI-made content when you say yes.`}
                        onChange={(v) => patch(a.account_id, { ai_disclosure: v === 'yes' }, a)}>
                        <RadioListItem value="yes" label="Yes" />
                        <RadioListItem value="no" label="No" />
                      </RadioList>
                    )}
                    {chosen && (
                      <Text type="supporting" color="secondary">
                        Caption {charCount(caption)}{a.caption_max != null ? ` of ${a.caption_max}` : ''} characters · {s.format || 'no format'}
                      </Text>
                    )}
                  </VStack>
                </AxCard>
              );
            })}
            <Text type="supporting" color="secondary">Required: {[...new Set(selected.flatMap((a) => a.required_fields))].map((f) => FIELD_LABEL[f]).join(', ') || 'nothing extra'}.</Text>
          </VStack>
        )}

        <RadioList label="When" value={when} onChange={(v) => setWhen(v as 'now' | 'later')} orientation="horizontal">
          <RadioListItem value="later" label="At a set time" />
          <RadioListItem value="now" label="As soon as possible" />
        </RadioList>
        {when === 'later' && (
          <Grid columns={{ minWidth: 220 }} gap={4}>
            <DateTimeInput label="Date and time" isRequired value={publishAt}
              status={errors.publish_at ? { type: 'error', message: errors.publish_at } : undefined} onChange={(v) => { setPublishAt(v); setErrors((x) => ({ ...x, publish_at: '' })); }}
              min={new Date(now + 5 * 60_000).toISOString().slice(0, 16) as ISODateTimeString}
              description="In the time zone you choose. Daylight-saving changes are handled by the time zone." />
            <Selector label="Time zone" value={timezone} onChange={(v) => v && setTimezone(v)} options={TIMEZONES} width="100%" hasSearch />
          </Grid>
        )}
        {chosen && <Text type="supporting" color="secondary">Approved by {chosen.decided_by} {chosen.decided_at ? relTime(chosen.decided_at, now) : ''}. If the draft changes, this schedule stops before sending.</Text>}
      </VStack>
    </Modal>
  );
}
