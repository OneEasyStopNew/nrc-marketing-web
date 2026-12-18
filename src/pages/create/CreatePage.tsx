import { useState, type ReactElement } from 'react';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DateRangeInput, TextInput } from '@/components/ui/fields';
import { Selector } from '@/components/ui/Selector';
import { useSession } from '@/auth/AuthProvider';
import { creativesApi, type Versioned } from '@/api/creatives';
import { DraftValidation } from '@/api/workspace';
import { Icon } from '@/components/ui/Icon';
import { DATE_PRESETS, ListFilters, rangeOf, useListSearch } from '@/components/ui/ListFilters';
import { isApiError } from '@/api/errors';
import { Button } from '@/components/ui/Button';
import { Card, CardHead } from '@/components/ui/Card';
import { Select } from '@/components/ui/Form';
import { Alert, EmptyState, List, ListArea, ListItem, ListPager, PageHeader, SkeletonRows } from '@/components/ui/Misc';
import { DEFAULT_PAGE_SIZE } from '@/lib/listState';
import { fmtDateTime } from '@/lib/utils';
import { InDevelopment, QueryState, useInDevelopment, ValidationBadge, validationWord } from '@/pages/shared/ui';
import { BriefPreview } from '@/pages/shared/BriefPreview';
import { useDraftSearch } from '@/pages/shared/queries';
import { useT } from '@/context/LanguageContext';
import { DRAFT_ORDERS, draftsQuery, type DraftsChoice } from './draftsList';
import { Composer } from './Composer';
import FinalPreview from './FinalPreview';
import { VersionView } from './VersionView';
import { ClientPostPage } from './clientPost/ClientPostPage';
import { NewClientPost } from './clientPost/NewClientPost';

/**
 * /marketing/create (new brief), /marketing/create/:creativeId (existing draft), .../preview (final
 * preview) and .../versions/:version (one saved version, read only, opened from the media library).
 */
export default function CreatePage(): ReactElement {
  return (
    <Routes>
      <Route index element={<NewBrief />} />
      <Route path="check" element={<NewCheck />} />
      <Route path="check/:postId" element={<CheckedPost />} />
      <Route path=":creativeId" element={<ExistingDraft />} />
      <Route path=":creativeId/preview" element={<FinalPreview />} />
      <Route path=":creativeId/versions/:version" element={<VersionView />} />
    </Routes>
  );
}

/* ---------- New brief ---------- */

function NewBrief() {
  const t = useT();
  const { context } = useSession();
  const recruiting = context.studies.filter((s) => s.recruitment_status === 'recruiting');
  const [studyId, setStudyId] = useState(recruiting[0]?.study_id ?? '');
  const study = recruiting.find((s) => s.study_id === studyId) ?? null;

  if (context.studies.length === 0) {
    return (
      <Page>
        <Card>
          <EmptyState icon="doc" title="No study set up for Marketing"
            description="Posts are written for an approved study. Studies appear here once one is shared with your organisation." />
        </Card>
      </Page>
    );
  }

  if (recruiting.length === 0) {
    return (
      <Page>
        <Card>
          <EmptyState icon="clock" title="No study is recruiting right now"
            description="New posts need a recruiting study. Drafts for closed studies stay readable below." />
        </Card>
        <DraftList />
      </Page>
    );
  }

  // Always a chooser, so it is clear the study is a choice. The first recruiting
  // study is selected to start with and can be changed until the draft is created.
  const picker = (error: string | undefined) => (
    <Select label={t('Study')} info={t('The approved study this post is written for. Only studies that are recruiting are listed.')} required value={studyId} error={error} onChange={(e) => setStudyId(e.target.value)}>
      <option value="" disabled>{t('Choose a study')}</option>
      {recruiting.map((s) => <option key={s.study_id} value={s.study_id}>{s.study_title}</option>)}
    </Select>
  );

  return (
    <Page>
      <Composer study={study} initial={null} studyId={studyId} studyPicker={picker} />
      <DraftList />
    </Page>
  );
}

/* ---------- Check an existing post (NRC-41) ---------- */

function NewCheck() {
  return (
    <Page>
      {/* Same centred column as Create with AI before its draft is saved (Composer.tsx), so both modes line up. */}
      <HStack hAlign="center">
        <VStack width="100%" maxWidth={880}>
          <NewClientPost />
        </VStack>
      </HStack>
    </Page>
  );
}

function CheckedPost() {
  return <ClientPostPage />;
}

/* ---------- Existing draft ---------- */

function ExistingDraft() {
  const t = useT();
  const { creativeId = '' } = useParams();
  const location = useLocation();
  const { context } = useSession();
  const handed = (location.state as { versioned?: Versioned } | null)?.versioned;
  const fromCreate = handed?.creative.id === creativeId ? handed : undefined;

  const q = useQuery({
    queryKey: ['creative', context.tenant.tenant_id, creativeId],
    queryFn: ({ signal }) => creativesApi.get(creativeId, signal),
    enabled: !fromCreate,
    staleTime: 0,
    gcTime: 0,
  });
  const loaded = fromCreate ?? q.data;

  if (!loaded) {
    if (q.isError) {
      const e = q.error;
      const notFound = isApiError(e) && (e.kind === 'not_found' || e.kind === 'forbidden');
      return (
        <Page>
          <Card>
            {notFound ? (
              <EmptyState icon="search" title="Draft not found"
                description="It does not exist, or it is not available to you in this organisation."
                action={<Button variant="secondary" size="sm" href="/marketing/create">Back to Create post</Button>} />
            ) : (
              <>
                <Alert tone="blocked" title="The draft could not be loaded"
                  action={<Button variant="secondary" size="sm" icon="refresh" onClick={() => void q.refetch()}>Try again</Button>}>
                  {isApiError(e) ? e.message : t('Try again in a moment.')}
                </Alert>
              </>
            )}
          </Card>
        </Page>
      );
    }
    return <Page><Card><SkeletonRows rows={5} /><VisuallyHidden><span role="status">{t('Loading the draft')}</span></VisuallyHidden></Card></Page>;
  }

  const study = context.studies.find((s) => s.study_id === loaded.creative.study_id) ?? null;
  const readOnly = study?.recruitment_status !== 'recruiting';
  const reason = !study
    ? t('The study for this draft is no longer available to you. The draft is shown as read-only history.')
    : t('{study} is closed. This draft is read-only history and cannot be used for new posts.', { study: study.study_title });

  return (
    <Page crumbs>
      <Composer key={loaded.creative.id} study={study} initial={loaded} readOnly={readOnly} readOnlyReason={reason} />
    </Page>
  );
}

/* ---------- Shared ---------- */

function Page({ children, crumbs }: { children: React.ReactNode; crumbs?: boolean }) {
  return (
    <VStack gap={6}>
      <PageHeader title="Create post" crumbs={crumbs ? [{ label: 'Create post', to: '/marketing/create' }, { label: 'Draft' }] : undefined} />
      {children}
    </VStack>
  );
}

/**
 * "Your drafts": 10 a page to start, with page numbers, a search, filters (check result, study, last
 * changed) and an order (3 Dec 2026), all answered by the drafts search, so the list stays
 * short however many drafts there are.
 */
function DraftList() {
  const t = useT();
  const draftListInDev = useInDevelopment('draftList');
  const { context } = useSession();
  const [choice, setChoice] = useState<Omit<DraftsChoice, 'search' | 'page' | 'size'>>({
    check: undefined, study: undefined, updatedFrom: undefined, updatedTo: undefined, order: 'updated-desc',
  });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const { search, setSearch, settled } = useListSearch(setPage);
  const choose = (patch: Partial<typeof choice>) => { setChoice((c) => ({ ...c, ...patch })); setPage(1); };
  // Called only while the draft list is not marked in development (config/inDevelopment.ts).
  const drafts = useDraftSearch(draftsQuery({ ...choice, search: settled, page, size }), !draftListInDev);
  const active = [choice.check, choice.study, choice.updatedFrom].filter(Boolean).length;
  const filtered = !!settled.trim() || active > 0;
  const clearFilters = () => { setSearch(''); choose({ check: undefined, study: undefined, updatedFrom: undefined, updatedTo: undefined }); };

  if (draftListInDev) {
    return (
      <Card>
        <CardHead title="Your drafts" />
        <InDevelopment feature="Your drafts" description="The list of your drafts is being built and will be available soon. Open a draft from its link or from a validation result." />
      </Card>
    );
  }

  return (
    <Card>
      <CardHead title="Your drafts" />
      <VStack gap={4}>
        <ListFilters data-tour="draft-filters" active={active} onClear={filtered ? clearFilters : undefined}
          search={<TextInput label="Search drafts" labelTooltip="Find a draft by its brief, study or person. Type a few letters." type="search" placeholder="Brief, study or person" value={search} onChange={setSearch} hasClear
            startIcon={<Icon name="search" />} />}>
          <Selector label={t('Check result')} plain width="100%" hasClear placeholder={t('Any result')} value={choice.check ?? null}
            options={DraftValidation.options.map((v) => ({ value: v, label: t(validationWord(v)) }))}
            onChange={(v) => choose({ check: DraftValidation.safeParse(v).data })} />
          {context.studies.length > 1 && (
            <Selector label={t('Study')} plain width="100%" hasClear placeholder={t('Every study')} value={choice.study ?? null}
              options={context.studies.map((st) => ({ value: st.study_id, label: st.study_title }))}
              onChange={(v) => choose({ study: v ?? undefined })} />
          )}
          <DateRangeInput label="Last changed" plain width="100%" placeholder="Any date" presets={DATE_PRESETS}
            value={rangeOf(choice.updatedFrom, choice.updatedTo)}
            onChange={(r) => choose({ updatedFrom: r?.start, updatedTo: r?.end })} />
          <Selector label={t('Order')} plain width="100%" value={choice.order}
            options={DRAFT_ORDERS.map((o) => ({ value: o.value, label: t(o.label) }))}
            onChange={(v) => choose({ order: (DRAFT_ORDERS.find((o) => o.value === v)?.value ?? 'updated-desc') })} />
        </ListFilters>
        <QueryState query={drafts} what="your drafts">
          {(data) => {
            const rows = data.items;
            if (!rows.length) {
              return filtered
                ? <EmptyState icon="search" title="No drafts match" description="Change or clear the search and filters."
                    action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>} />
                : <EmptyState icon="edit" title="No drafts yet" description="Drafts you create appear here." />;
            }
            return (
              <ListArea pager={<ListPager page={page} pageSize={size} total={data.total} what="drafts"
                onPage={setPage} onPageSize={(n) => { setSize(n); setPage(1); }} />}>
                <List>
                  {rows.map((d) => (
                    <ListItem key={d.id} chevron href={`/marketing/create/${encodeURIComponent(d.id)}`}
                      title={d.prompt_preview ? <BriefPreview id={d.id} preview={d.prompt_preview} /> : t('Empty brief')}
                      sub={t('{study} · version {n} · {date}', { study: d.study_title, n: d.version, date: fmtDateTime(d.updated_at) })}
                      right={<ValidationBadge value={d.validation} />} />
                  ))}
                </List>
              </ListArea>
            );
          }}
        </QueryState>
      </VStack>
    </Card>
  );
}
