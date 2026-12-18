import { useCallback, useState, type ReactElement } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { DateRangeInput, TextInput } from '@/components/ui/fields';
import { VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@/components/ui/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { StudyAvailability } from '@/api/schemas.gen';
import { studiesApi, type StudyRead, type StudySearchQuery, type StudySnapshotRead } from '@/api/studies';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { DATE_PRESETS, ListFilters, rangeOf, useListSearch } from '@/components/ui/ListFilters';
import { Alert, EmptyState, ListArea, ListPager, PageHeader } from '@/components/ui/Misc';
import { Drawer } from '@/components/ui/Overlay';
import { rowOpens } from '@/components/ui/rowOpens';
import { Selector } from '@/components/ui/Selector';
import { PAGE_SIZES as SEARCH_SIZES, readPage, readPageSize } from '@/lib/listState';
import { useUrlFilters } from '@/lib/urlState';
import { useCursorList } from '@/lib/useCursorList';
import { StudyFacts } from '@/pages/create/parts';
import { stagingLabel } from '@/lib/utils';
import { Person, SYSTEM_NAME, systemName, useNames } from '@/lib/people';
import { QueryState, useInDevelopment } from '@/pages/shared/ui';
import { STUDY_ORDERS, studiesQuery, type StudyOrder } from './studyList';
import { AVAILABILITY, changedBy, missingWordingText, publishState, recruitmentWindow, sitesText } from './studyRules';
import { ImportDrawer, StudyFormDrawer } from './StudyAdmin';
import { useT } from '@/context/LanguageContext';

/**
 * Studies (API main): the studies posts are written for, whether each takes new drafts, and the
 * approved facts. Facts come from the study team's approved snapshot and are read-only here; a
 * draft keeps the snapshot it was made with, so a newer snapshot does not change it.
 *
 * The list has a search, an availability filter, a date range for the approved facts, an order
 * and numbered pages with a total (8 Dec 2026), answered by POST /studies/search. That endpoint is
 * a proposal the API does not have yet (config/inDevelopment.ts studySearch): until it does, a
 * real build keeps the plain list GET /studies gives, paged with a cursor.
 */

const PAGE_SIZES = [10, 25, 50, 100] as const;
const SNAPSHOT_SIZES = [10, 20, 50] as const;
const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const day = (iso: string): string => DAY.format(new Date(iso));
const FILTER_KEYS = ['availability', 'from', 'to', 'order', 'page', 'size'] as const;

export default function StudiesPage(): ReactElement {
  const searchInDev = useInDevelopment('studySearch');
  const [params, setParams] = useSearchParams();
  const openId = params.get('study');
  const open = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('study', id); else n.delete('study'); return n; });
  // Adding, editing and importing (NRC-73): admins only, behind the studyAdmin flag.
  const { can } = useAuth();
  const admin = !useInDevelopment('studyAdmin') && can('membership:manage');
  const [editing, setEditing] = useState<{ studyId: string | null } | null>(null);
  const [importing, setImporting] = useState(false);

  return (
    <VStack gap={6}>
      <PageHeader title="Studies"
        description={admin
          ? 'The studies posts are written for, and their approved facts. Each save is a new version; drafts keep the version they were made with.'
          : "The studies posts are written for, and their approved facts. The facts come from the study team's approved version and cannot be changed here."}
        actions={admin ? (
          <>
            <Button variant="secondary" icon="up" onClick={() => setImporting(true)}>Import CSV</Button>
            <Button variant="primary" icon="plus" onClick={() => setEditing({ studyId: null })}>Add study</Button>
          </>
        ) : undefined} />
      {searchInDev ? <PlainStudies open={open} /> : <SearchedStudies open={open} />}
      {openId && !editing && <StudyDrawer studyId={openId} onClose={() => open(null)} onEdit={admin ? () => setEditing({ studyId: openId }) : undefined} />}
      {editing && <StudyFormDrawer studyId={editing.studyId} onClose={() => setEditing(null)} onSaved={(s) => open(s.study_id)} />}
      {importing && <ImportDrawer onClose={() => setImporting(false)} />}
    </VStack>
  );
}

/**
 * "Last changed by" in words (API #94's recorded_by is a user id): the person's name from
 * POST /members/lookup, "System" for an import script, "Imported" for a
 * version saved before the API kept it (studyRules changedBy).
 */
function ChangedBy({ id }: { id: string | null | undefined }): ReactElement {
  const t = useT();
  const { me } = useSession();
  const names = useNames([id]);
  return <>{id && systemName(id) ? t(SYSTEM_NAME) : changedBy(id, names, me, t)}</>;
}
function useChangedBy(): (recordedBy: string | null | undefined) => ReactElement {
  return (recordedBy) => <ChangedBy id={recordedBy} />;
}

/** The whole row opens the study (rowOpens), so there is no Open button. */
function studyColumns(who: (recordedBy: string | null | undefined) => ReactElement, t: ReturnType<typeof useT>): TableColumn<StudyRead>[] {
return [
  {
    key: 'title', header: t('Study'), width: proportional(3, { minWidth: 220 }),
    renderCell: (s) => (
      <VStack gap={0.5}>
        <Text type="body" weight="semibold">{stagingLabel(s.title)}</Text>
        {s.external_ref && <Text type="supporting" color="secondary">{s.external_ref}</Text>}
      </VStack>
    ),
  },
  {
    key: 'availability', header: t('Availability'), width: pixel(190),
    renderCell: (s) => (
      <VStack gap={1}>
        <Badge variant={AVAILABILITY[s.availability].variant}>{AVAILABILITY[s.availability].word}</Badge>
        {s.internal_draft && <Badge variant="blocked">Internal draft</Badge>}
        {s.internal_draft && <Text type="supporting" color="secondary">{s.missing_wording?.length ? t('Missing: {what}', { what: missingWordingText(s.missing_wording, t) }) : t('Approved wording missing')}</Text>}
      </VStack>
    ),
  },
  {
    key: 'sites', header: t('Sites'), width: proportional(2, { minWidth: 150 }),
    renderCell: (s) => <Text type="body">{s.latest_snapshot ? sitesText(s.latest_snapshot.facts.sites, t) : t('None given')}</Text>,
  },
  { key: 'version', header: t('Facts version'), width: pixel(110), renderCell: (s) => <Text type="body">{s.latest_snapshot ? t('Version {n}', { n: s.latest_snapshot.version }) : t('None')}</Text> },
  {
    key: 'changed', header: t('Last changed by'), width: proportional(2, { minWidth: 170 }),
    renderCell: (s) => s.latest_snapshot
      ? (
        <VStack gap={0.5}>
          <Text type="body">{who(s.latest_snapshot.recorded_by)}</Text>
          <Text type="supporting" color="secondary">
            {t('Approved by')} <Person id={s.latest_snapshot.approved_by} />,{' '}
            <Timestamp value={s.latest_snapshot.approved_at} format="relative" type="supporting" color="secondary" />
          </Text>
        </VStack>
      )
      : <Text type="supporting" color="secondary">{t('Not yet')}</Text>,
  },
];
}

/** The list as GET /studies gives it: by title, paged with a cursor, no search or total. */
function PlainStudies({ open }: { open: (id: string) => void }): ReactElement {
  const t = useT();
  const { context } = useSession();
  const who = useChangedBy();
  const studies = useCursorList(['studies', context.tenant.tenant_id, 'list'], (q, s) => studiesApi.list(q, s), PAGE_SIZES[0]);
  return (
    <VStack gap={4} data-tour="studies-list">
      <QueryState query={studies.query} what="the studies">
        {() => studies.items.length
          ? <Table<StudyRead> data={studies.items} columns={studyColumns(who, t)} idKey="study_id" density="balanced" dividers="rows" hasHover plugins={{ open: rowOpens<StudyRead>((s) => open(s.study_id)) }} />
          : <EmptyState kind="none" icon="study" title="No studies yet" description="Studies appear here once the study team's approved facts are imported." />}
      </QueryState>
      {studies.query.isSuccess && (
        <ListPager page={studies.page} pageSize={studies.limit} shown={studies.items.length} hasMore={studies.hasMore} sizes={PAGE_SIZES} what="studies" onPage={studies.toPage} onPageSize={studies.setLimit} />
      )}
    </VStack>
  );
}

/**
 * The searched list: filters, order, page and page size in the address so a shared link or a
 * reload keeps them; the typed search stays on the page only (useListSearch).
 */
function SearchedStudies({ open }: { open: (id: string) => void }): ReactElement {
  const t = useT();
  const { context } = useSession();
  const [f, setF] = useUrlFilters(FILTER_KEYS, ['from', 'to']);
  const page = readPage(f.page ?? null);
  const pageSize = (f.size ? readPageSize(f.size) : SEARCH_SIZES[0]) as StudySearchQuery['page_size'];
  const setPage = useCallback((p: number) => setF({ page: p > 1 ? String(p) : undefined }), [setF]);
  const { search, setSearch, settled } = useListSearch(setPage);
  const who = useChangedBy();
  const availability = StudyAvailability.safeParse(f.availability).data;
  const order: StudyOrder = STUDY_ORDERS.find((o) => o.value === f.order)?.value ?? 'title-asc';
  const query = studiesQuery({ search: settled, availability, approvedFrom: f.from, approvedTo: f.to, order, page, pageSize });
  const studies = useQuery({
    queryKey: ['studies', context.tenant.tenant_id, 'search', query],
    queryFn: ({ signal }) => studiesApi.search(query, signal),
    placeholderData: keepPreviousData,
  });
  // A choice other than the page starts again at page 1.
  const choose = (patch: Partial<Record<(typeof FILTER_KEYS)[number], string | undefined>>) => setF({ ...patch, page: undefined });
  const active = [availability, f.from].filter(Boolean).length;
  const filtered = !!settled.trim() || active > 0;
  const clear = () => { setSearch(''); choose({ availability: undefined, from: undefined, to: undefined }); };

  return (
    <VStack gap={4}>
      <ListFilters data-tour="study-filters" active={active} onClear={filtered ? clear : undefined}
        search={<TextInput label="Search studies" plain type="search" placeholder="Study name or reference" value={search} onChange={setSearch} hasClear
          startIcon={<Icon name="search" />} />}>
        <Selector label="Availability" plain width="100%" hasClear placeholder="Any availability" value={availability ?? null}
          options={StudyAvailability.options.map((a) => ({ value: a, label: AVAILABILITY[a].word }))}
          onChange={(v) => choose({ availability: StudyAvailability.safeParse(v).data })} />
        <DateRangeInput label="Facts approved" labelTooltip="The day the study's latest facts were approved, in UTC. Both days are included." width="100%" placeholder="Any date" presets={DATE_PRESETS}
          value={rangeOf(f.from, f.to)}
          onChange={(r) => choose({ from: r?.start, to: r?.end })} />
        <Selector label="Order" plain width="100%" value={order}
          options={STUDY_ORDERS.map((o) => ({ value: o.value, label: o.label }))}
          onChange={(v) => choose({ order: v && v !== 'title-asc' ? STUDY_ORDERS.find((o) => o.value === v)?.value : undefined })} />
      </ListFilters>
      <section aria-label={t('Studies')} data-tour="studies-list">
        <ListArea pager={studies.data && studies.data.total > 0 ? (
          <ListPager page={studies.data.page} pageSize={pageSize} total={studies.data.total} sizes={SEARCH_SIZES} what="studies"
            onPage={setPage} onPageSize={(s) => setF({ size: s === SEARCH_SIZES[0] ? undefined : String(s), page: undefined })} />
        ) : null}>
        <QueryState query={studies} what="the studies">
          {(data) => data.items.length
            ? <Table<StudyRead> data={data.items} columns={studyColumns(who, t)} idKey="study_id" density="balanced" dividers="rows" hasHover plugins={{ open: rowOpens<StudyRead>((s) => open(s.study_id)) }} />
            : filtered
              ? <EmptyState icon="search" title="No studies match" description="Change or clear the search and filters."
                  action={<Button variant="secondary" onClick={clear}>Clear filters</Button>} />
              : <EmptyState kind="none" icon="study" title="No studies yet" description="Studies appear here once the study team's approved facts are imported." />}
        </QueryState>
        </ListArea>
      </section>
    </VStack>
  );
}

function StudyDrawer({ studyId, onClose, onEdit }: { studyId: string; onClose: () => void; onEdit?: () => void }): ReactElement {
  const t = useT();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const study = useQuery({ queryKey: ['studies', tenant, 'one', studyId], queryFn: ({ signal }) => studiesApi.get(studyId, signal) });
  const title = study.data?.title ?? 'Study';
  const a = study.data ? AVAILABILITY[study.data.availability] : null;
  return (
    <Drawer open onClose={onClose} title={title} width={640}
      badge={a ? <Badge variant={a.variant}>{a.word}</Badge> : undefined}
      footer={(
        <>
          {onEdit && <Button variant="ghost" icon="edit" onClick={onEdit}>Edit</Button>}
          <Button variant="secondary" onClick={onClose}>Close</Button>
        </>
      )}>
      <QueryState query={study} what="this study">
        {(s) => (
          <VStack gap={6}>
            {!publishState(s).canPublish && (
              <Alert tone="blocked" title="Internal draft: restricted">{publishState(s, t).reason}</Alert>
            )}
            {!AVAILABILITY[s.availability].takesDrafts && (
              <Alert tone="waiting" title="Takes no new drafts">
                {s.availability === 'no_approved_snapshot'
                  ? 'Posts can be written once the study team approves its facts.'
                  : 'Drafts already made for it stay readable, with the facts they were made with.'}
              </Alert>
            )}
            {s.latest_snapshot && (
              <>
                <MetadataList columns={2}>
                  <MetadataListItem label={t('Recruitment dates')}>{recruitmentWindow(s.latest_snapshot.recruitment_starts_at, s.latest_snapshot.recruitment_ends_at, day, t)}</MetadataListItem>
                  <MetadataListItem label={t('Facts version')}>{t('Version {n}', { n: s.latest_snapshot.version })}</MetadataListItem>
                  <MetadataListItem label={t('Approved by')}><Person id={s.latest_snapshot.approved_by} /></MetadataListItem>
                  <MetadataListItem label={t('Approved')}>{day(s.latest_snapshot.approved_at)}</MetadataListItem>
                </MetadataList>
                <StudyFacts study={s.latest_snapshot} />
              </>
            )}
            <SnapshotHistory studyId={s.study_id} />
          </VStack>
        )}
      </QueryState>
    </Drawer>
  );
}

function SnapshotHistory({ studyId }: { studyId: string }): ReactElement {
  const t = useT();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const snapshots = useCursorList<StudySnapshotRead, number>(['studies', tenant, 'snapshots', studyId], (q, s) => studiesApi.snapshots(studyId, q, s), SNAPSHOT_SIZES[0]);
  const columns: TableColumn<StudySnapshotRead>[] = [
    { key: 'version', header: t('Version'), width: pixel(90), renderCell: (x) => <Text type="body">{x.version}</Text> },
    {
      key: 'study_title', header: t('Title approved'), width: proportional(2, { minWidth: 160 }),
      renderCell: (x) => (
        <VStack gap={0.5}>
          <Text type="body">{stagingLabel(x.study_title)}</Text>
          {x.study_title_source === 'inferred' && <Text type="supporting" color="secondary">{t('Title at that time; titles were not kept per version then')}</Text>}
        </VStack>
      ),
    },
    { key: 'recruitment_status', header: t('Status'), width: pixel(110), renderCell: (x) => <Text type="body">{x.recruitment_status === 'closed' ? t('Closed') : t('Recruiting')}</Text> },
    { key: 'approved_at', header: t('Approved'), width: pixel(130), renderCell: (x) => <Text type="supporting" color="secondary">{day(x.approved_at)}</Text> },
  ];
  return (
    <VStack gap={3} data-tour="study-snapshots">
      <VStack gap={1}>
        <Heading level={3}>{t('Versions of the facts')}</Heading>
        <Text type="supporting" color="secondary">{t('Newest first. A draft keeps the version it was made with, so a newer version does not change it.')}</Text>
      </VStack>
      <QueryState query={snapshots.query} what="the versions">
        {() => <Table<StudySnapshotRead> data={snapshots.items} columns={columns} idKey="snapshot_id" density="compact" dividers="rows" />}
      </QueryState>
      {snapshots.query.isSuccess && (snapshots.page > 1 || snapshots.hasMore) && (
        <ListPager page={snapshots.page} pageSize={snapshots.limit} shown={snapshots.items.length} hasMore={snapshots.hasMore} sizes={SNAPSHOT_SIZES} what="versions" onPage={snapshots.toPage} onPageSize={snapshots.setLimit} />
      )}
    </VStack>
  );
}
