import { z } from 'zod';
import { useNow } from '@/lib/useNow';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { ImageFrame } from '@/components/media/ImageFrame';
import { VStack } from '@astryxdesign/core/Layout';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Route, Routes, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { isPlaceholderImage, useAsset } from '@/api/assets';
import { creativesApi, type BriefText, type Creative } from '@/api/creatives';
import { ruleLookup, useActivePolicy } from '@/api/policy';
import { isApiError } from '@/api/errors';
import { http } from '@/api/http';
import { isInProgress, type RunKind, type ValidationInputKind, type ValidationRun } from '@/api/validations';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Alert, EmptyState, PageHeader, SkeletonRows, TwoColumn } from '@/components/ui/Misc';
import { useToast } from '@/components/ui/Toast';
import { Grid } from '@astryxdesign/core/Grid';
import { List, ListItem } from '@astryxdesign/core/List';
import { Table, pixel, proportional, useTableSortable, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@/components/ui/Text';
import { DRAFT_SORTS, DraftValidation, ReviewState, type DraftSort, type DraftSummary } from '@/api/workspace';
import { DateRangeInput, TextInput } from '@/components/ui/fields';
import { Selector } from '@/components/ui/Selector';
import { useUrlList, type SortEntry } from '@/lib/listState';
import { ListArea, ListPager, Tabs } from '@/components/ui/Misc';
import { DATE_PRESETS, ListFilters, rangeOf, useListSearch } from '@/components/ui/ListFilters';
import { BriefPreview } from '@/pages/shared/BriefPreview';
import { useDraftSearch } from '@/pages/shared/queries';
import { InDevelopment, QueryState, ReviewBadge, StatCard, ValidationBadge, relTime, reviewWord, useInDevelopment, useSimTools, validationWord } from '@/pages/shared/ui';
import { FixedRows } from '@/components/ui/FixedRows';
import { Icon } from '@/components/ui/Icon';
import { Drawer } from '@/components/ui/Overlay';
import { EvidenceText, FindingsList, KIND_THE, RunChecks, RunSummary, useSelectedFinding, VerdictWarnings } from './parts';
import { RegionImage, RegionList, regionMarks } from './RegionImage';
import { VideoResult } from './VideoResult';
import { VerdictLine } from './ResultParts';
import { DraftCheckBody, type DraftCheck } from './DraftCheck';
import { DRAFT_DATE_KEYS, DRAFT_FILTER_KEYS, draftQueryOf, latestRunId, tabCount, TAB_STATES, VALIDATION_FILTER_IDS, VALIDATION_FILTERS, type ValidationFilter } from './draftList';
import { knownRuns } from './knownRuns';
import { rowOpens } from '@/components/ui/rowOpens';
import { evidencePanel } from './evidence';
import { PolicyEvidence } from './PolicyEvidence';
import { ChecksWorkspace } from './ChecksPage';
import { IrbNotice } from '@/pages/shared/IrbNotice';
import { irbReasons, needsIrb } from '@/pages/shared/irb';
import { TERMS } from '@/config/help';
import { useStartValidation, useValidationContext, useValidationRun } from './useValidation';
import { Person } from '@/lib/people';
import type { Tx } from '@/pages/create/tx';
import { useLang, useT } from '@/context/LanguageContext';
import type { Language } from '@/i18n/translate';

/** The way back to the draft names what was checked. */
/** The text a run checked, out of that version's texts. */
export const checkedTextOf = (t: BriefText, kind: ValidationInputKind): string =>
  kind === 'text' ? t.caption : kind === 'image_text' ? t.imageText : t.prompt;

/** The title of the card that shows what a run checked. */
const CHECKED_TITLE: Record<RunKind, string> = { brief: 'Checked brief', image_text: 'Checked text on the image', text: 'Checked caption', image: 'Checked image', video: 'Checked video' };
const REVISE_LABEL: Record<RunKind, string> = { brief: 'Revise the brief', image_text: 'Revise the text on the image', text: 'Revise the caption', image: 'Back to the draft', video: 'Back to the draft' };
/** The text a run checked, or null for a picture or a video (they have none). */
const textKindOf = (kind: RunKind): ValidationInputKind | null => (kind === 'image' || kind === 'video' ? null : kind);

/** /marketing/validation (how to start) and /marketing/validation/:creativeId/:runId (one run's results). */
export default function ValidationPage(): ReactElement {
  return (
    <Routes>
      <Route index element={<Start />} />
      <Route path=":creativeId/checks/:textId/:imageId?" element={<ChecksWorkspace />} />
      <Route path=":creativeId/:runId" element={<Workspace />} />
    </Routes>
  );
}

function Start() {
  const t = useT();
  const language = useLang();
  const draftListInDev = useInDevelopment('draftList');
  const { context } = useSession();
  const list = useUrlList({ filters: DRAFT_FILTER_KEYS, dates: DRAFT_DATE_KEYS, sorts: DRAFT_SORTS, defaultSort: DEFAULT_SORT });
  const tab: ValidationFilter = (VALIDATION_FILTER_IDS as readonly string[]).includes(list.filters.show ?? '') ? list.filters.show as ValidationFilter : 'attention';
  const { setPage, setSort, setFilters } = list;
  const { search, setSearch, settled } = useListSearch(setPage);
  const query = draftQueryOf({ tab, filters: list.filters, search: settled, page: list.page, pageSize: list.pageSize, sort: list.sort });
  // Called only while the draft list is not marked in development (config/inDevelopment.ts).
  const drafts = useDraftSearch(query, !draftListInDev);
  /** The draft whose check is open in the side panel. */
  const [openId, setOpenId] = useState<string | null>(null);
  const page = drafts.data;
  const rows = page?.items ?? [];
  const open = rows.find((d) => d.id === openId);
  const n = (...v: DraftSummary['validation'][]) => v.reduce((sum, st) => sum + (page?.counts[st] ?? 0), 0);
  const now = useNow();
  const columns = useMemo(() => validationColumns(now, t, language), [now, t, language]);
  const datePresets = useMemo(() => DATE_PRESETS.map((p) => ({ ...p, label: t(p.label) })), [t]);
  const sortPlugin = useTableSortable<DraftSummary>({ sort: [list.sort], onSortChange: (st) => setSort(asDraftSort(st[0])), allowUnsortedState: false });
  // The whole row opens the side panel: a click anywhere on it, or Enter or Space with the keyboard.
  const openPlugin = useMemo(() => rowOpens<DraftSummary>((d) => setOpenId(d.id)), []);
  const plugins = useMemo(() => ({ open: openPlugin, sort: sortPlugin }), [openPlugin, sortPlugin]);
  // Each date range counts once, however many of its two ends are set.
  const active = (['check', 'review', 'study'] as const).filter((k) => list.filters[k]).length
    + (list.filters.updated_from ? 1 : 0) + (list.filters.created_from ? 1 : 0);
  const filtered = !!settled.trim() || active > 0;
  const clearFilters = () => {
    setSearch('');
    setFilters(Object.fromEntries(DRAFT_FILTER_KEYS.filter((k) => k !== 'show').map((k) => [k, undefined])));
  };

  if (draftListInDev) {
    return (
      <VStack gap={6}>
        <section aria-label={t('Validation')} data-tour="validation-header"><PageHeader title="Posts" description="Every draft and its check against the study facts and the policy rules. Open one to carry on where you left it." /></section>
        <InDevelopment feature="Drafts overview" description="A list of every draft with its latest check is being built and will be available soon. To validate, open a draft in Create post and choose Validate; its results open here." />
      </VStack>
    );
  }

  const checkOptions = TAB_STATES[tab].length ? TAB_STATES[tab] : DraftValidation.options;
  return (
    <VStack gap={6}>
      <section aria-label={t('Validation')} data-tour="validation-header"><PageHeader title="Posts" description="Every draft and its check against the study facts and the policy rules. Open one to carry on where you left it." /></section>
      <Grid columns={{ minWidth: 200, repeat: 'fit' }} gap={4} data-tour="validation-summary">
        <StatCard label="Passed" art="check" value={n('PASS')} />
        <StatCard label="Failed" art="failed" value={n('FAIL')} />
        <StatCard label="Needs a person" art="people" value={n('NEEDS_REVIEW')} />
        <StatCard label="Not checked yet" art="clock" value={n('NOT_RUN', 'STALE')} />
      </Grid>
      <Card>
        <Tabs<ValidationFilter> data-tour="validation-tabs" value={tab}
          onChange={(v) => setFilters({ show: v === 'attention' ? undefined : v, check: undefined })}
          tabs={VALIDATION_FILTERS.map((f) => ({ id: f.id, label: f.label, count: tabCount(page?.counts, f.id) }))} />
        <VStack gap={6}>
        <ListFilters data-tour="validation-filters" active={active} onClear={filtered ? clearFilters : undefined}
          search={<TextInput label="Search briefs" labelTooltip="Find a brief by its name, study or person. Type a few letters." type="search" placeholder="Brief, study or person" value={search} onChange={setSearch} hasClear
            startIcon={<Icon name="search" />} />}>
          {checkOptions.length > 1 && (
            <Selector label="Check result" plain width="100%" hasClear placeholder="Any result" value={list.filters.check ?? null}
              options={checkOptions.map((v) => ({ value: v, label: t(validationWord(v)) }))}
              onChange={(v) => setFilters({ check: v ?? undefined })} />
          )}
          <Selector label="Review" plain width="100%" hasClear placeholder="Any review" value={list.filters.review ?? null}
            options={ReviewState.options.map((v) => ({ value: v, label: t(reviewWord(v)) }))}
            onChange={(v) => setFilters({ review: v ?? undefined })} />
          {context.studies.length > 1 && (
            <Selector label="Study" plain width="100%" hasClear placeholder="Every study" value={list.filters.study ?? null}
              options={context.studies.map((st) => ({ value: st.study_id, label: st.study_title }))}
              onChange={(v) => setFilters({ study: v ?? undefined })} />
          )}
          <DateRangeInput label="Updated" plain width="100%" placeholder="Any date" presets={datePresets}
            value={rangeOf(list.filters.updated_from, list.filters.updated_to)}
            onChange={(r) => setFilters({ updated_from: r?.start, updated_to: r?.end })} />
          <DateRangeInput label="Created" plain width="100%" placeholder="Any date" presets={datePresets}
            value={rangeOf(list.filters.created_from, list.filters.created_to)}
            onChange={(r) => setFilters({ created_from: r?.start, created_to: r?.end })} />
        </ListFilters>
        <QueryState query={drafts} what="your drafts">
          {() => rows.length && page
            ? (
              <ListArea pager={<ListPager page={page.page} pageSize={page.page_size} total={page.total} what="drafts"
                onPage={setPage} onPageSize={list.setPageSize} />}>
                <FixedRows>
                  <Table<DraftSummary> data-tour="validation-table" data={rows} columns={columns} idKey="id" hasHover plugins={plugins} />
                </FixedRows>
              </ListArea>
            )
            : filtered
              ? <EmptyState icon="search" title="No drafts match" description="Change or clear the filters, or look in another tab."
                  action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>} />
              : <EmptyState icon="shield" title={tab === 'attention' ? 'Nothing needs attention' : 'No drafts here'} description="Open a saved draft in Create and choose Validate. Its results open here." />}
        </QueryState>
        </VStack>
      </Card>
      {open && <DraftCheckDrawer draft={open} now={now} onClose={() => setOpenId(null)} />}
    </VStack>
  );
}

const DEFAULT_SORT: SortEntry<DraftSort> = { sortKey: 'updated_at', direction: 'descending' };
/** A header click's sort, if it is a column the server can sort by. */
const asDraftSort = (e: { sortKey: string; direction: SortEntry['direction'] } | undefined): SortEntry<DraftSort> | undefined =>
  e && (DRAFT_SORTS as readonly string[]).includes(e.sortKey) ? { sortKey: e.sortKey as DraftSort, direction: e.direction } : undefined;


/**
 * The side panel of the list: one draft's latest check, read without leaving
 * the list. It reads the draft for its runs, then the newest run.
 */
function DraftCheckDrawer({ draft, now, onClose }: { draft: DraftSummary; now: number; onClose: () => void }) {
  const t = useT();
  const { context } = useSession();
  const { can } = useAuth();
  const tenantId = context.tenant.tenant_id;
  const creativeQuery = useQuery({
    queryKey: ['creative-for-validation', tenantId, draft.id],
    queryFn: ({ signal }) => creativesApi.get(draft.id, signal),
    staleTime: 0,
  });
  const creative = creativeQuery.data?.creative;
  const runId = creative ? latestRunId(creative, knownRuns(tenantId, creative.id)) : undefined;
  const runQuery = useValidationRun(runId);
  const r = runQuery.data;

  // The exact text the run checked. A version's text never changes, so the version number identifies it.
  // eslint-disable-next-line @tanstack/query/exhaustive-deps -- `creative` is only the way to read that version
  const textQuery = useQuery({
    queryKey: ['creative-version-text', tenantId, draft.id, r?.creative_version],
    queryFn: ({ signal }) => creativesApi.versionText(creative!, r!.creative_version, signal),
    enabled: !!creative && !!r && r.input_kind !== 'image',
    staleTime: Infinity,
  });
  const policy = useActivePolicy();
  const { start, starting } = useStartValidation();

  const failure = creativeQuery.error ?? runQuery.error;
  const check: DraftCheck = failure
    ? { kind: 'failed', message: isApiError(failure) ? failure.message : 'Try again in a moment.' }
    : !creative ? { kind: 'loading' }
      : !runId ? { kind: 'none' }
        : !r || (r.input_kind !== 'image' && textQuery.isPending) ? { kind: 'loading' }
          : {
              kind: 'ready', run: r, stale: !r.is_current || r.creative_version !== creative.version,
              text: textKindOf(r.input_kind) == null || !textQuery.data ? null : checkedTextOf(textQuery.data, textKindOf(r.input_kind)!),
            };

  const study = creative && context.studies.find((s) => s.study_id === creative.study_id);
  const canValidate = can('validation:run') && study?.recruitment_status === 'recruiting';
  const running = !!r && isInProgress(r.state);
  const draftId = encodeURIComponent(draft.id);

  return (
    <Drawer open onClose={onClose} title={t('Compliance check')} badge={<ValidationBadge value={draft.validation} />} width={480}
      footer={(
        <>
          {runId && <Button variant="ghost" href={`/marketing/validation/${draftId}/${encodeURIComponent(runId)}`}>Open full results</Button>}
          <Button variant="secondary" href={`/marketing/create/${draftId}`}>Edit brief</Button>
          {canValidate && creative && !running && (
            <Button variant="primary" loading={starting} onClick={() => void start(creative, r?.input_kind ?? 'brief', r?.asset_id)}>
              {runId ? 'Check again' : 'Check now'}
            </Button>
          )}
        </>
      )}>
      <DraftCheckBody draft={draft} check={check} now={now} ruleOf={ruleLookup(policy.data)}
        onRetry={() => { void creativeQuery.refetch(); void runQuery.refetch(); }} />
    </Drawer>
  );
}

const validationColumns = (now: number, t: Tx, lang: Language): TableColumn<DraftSummary>[] => [
  {
    key: 'prompt_preview', header: t('Brief'), width: proportional(3, { minWidth: 240 }), sortable: true,
    renderCell: (d) => (
      <VStack gap={0.5}>
        {/* Plain text, not a link: the row itself opens the side panel (rowOpens). */}
        <Text type="body"><BriefPreview id={d.id} preview={d.prompt_preview} /></Text>
        <Text type="supporting" display="block">{d.study_title} · {t('version {n}', { n: d.version })} · <Person id={d.created_by} /></Text>
      </VStack>
    ),
  },
  { key: 'validation', header: t('Validation'), width: pixel(160), renderCell: (d) => <ValidationBadge value={d.validation} /> },
  { key: 'review', header: t('Review'), width: pixel(170), renderCell: (d) => <ReviewBadge value={d.review} /> },
  { key: 'created_at', header: t('Created'), width: pixel(120), sortable: true, renderCell: (d) => <Text type="supporting">{d.created_at ? relTime(d.created_at, now, lang) : t('Not given')}</Text> },
  { key: 'updated_at', header: t('Updated'), width: pixel(120), sortable: true, renderCell: (d) => <Text type="supporting">{relTime(d.updated_at, now, lang)}</Text> },
];

function Workspace() {
  const t = useT();
  const { creativeId = '', runId = '' } = useParams();
  const { context } = useSession();
  const { can } = useAuth();
  const run = useValidationRun(runId);
  const irbOn = !useInDevelopment('needsIrb');
  // Its own cache entry: the draft page must never open its editor from a copy
  // taken while this run was still in progress.
  const draft = useQuery({
    queryKey: ['creative-for-validation', context.tenant.tenant_id, creativeId],
    queryFn: ({ signal }) => creativesApi.get(creativeId, signal),
    staleTime: 0,
  });
  const creative = draft.data?.creative;
  const r = run.data;

  // A run that finished changes the draft's readiness: refresh it.
  const finished = r ? !isInProgress(r.state) : false;
  useEffect(() => { if (finished) void draft.refetch(); }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps

  const { start, starting } = useStartValidation();
  const stale = !!r && !!creative && (!r.is_current || r.creative_version !== creative.version);
  const study = creative && context.studies.find((s) => s.study_id === creative.study_id);
  const canValidate = can('validation:run') && study?.recruitment_status === 'recruiting';

  const crumbs = [{ label: t('Posts'), to: '/marketing/validation' }, { label: t('Results') }];
  const draftLink = `/marketing/create/${encodeURIComponent(creativeId)}`;

  if (run.isError || draft.isError) {
    const e = run.error ?? draft.error;
    const notFound = isApiError(e) && (e.kind === 'not_found' || e.kind === 'forbidden');
    return (
      <VStack gap={6}>
        <PageHeader title="Validation results" crumbs={crumbs} />
        <Card>
          {notFound ? (
            <EmptyState icon="search" title="Validation run not found" description="It does not exist, or it is not available to you in this organisation." />
          ) : (
            <>
              <Alert tone="blocked" title={t('The results could not be loaded')}
                action={<Button variant="secondary" size="sm" icon="refresh" onClick={() => { void run.refetch(); void draft.refetch(); }}>Try again</Button>}>
                {isApiError(e) ? e.message : t('Try again in a moment.')}
              </Alert>
            </>
          )}
        </Card>
      </VStack>
    );
  }

  if (!r || !creative) {
    return (
      <VStack gap={6}>
        <PageHeader title="Validation results" crumbs={crumbs} />
        <Card><SkeletonRows rows={5} /><VisuallyHidden><span role="status">{t('Loading the results')}</span></VisuallyHidden></Card>
      </VStack>
    );
  }

  return (
    <VStack gap={6}>
      <PageHeader title="Validation results" crumbs={crumbs} status={<VerdictLine run={r} stale={stale} irb={irbOn && needsIrb(r.irb_flag)} />}
        actions={(
          <>
            <Button variant="secondary" href={draftLink}>{REVISE_LABEL[r.input_kind]}</Button>
            {canValidate && (stale || r.state === 'FAILED' || r.state === 'CANCELLED') && (
              <Button variant="primary" data-tour="revalidate" loading={starting} onClick={() => void start(creative, r.input_kind, r.asset_id)}>
                {t('Validate version {n}', { n: creative.version })}
              </Button>
            )}
          </>
        )} />
      <RunBody run={r} creative={creative} canValidate={canValidate} />
    </VStack>
  );
}

/**
 * The results of one validation run: the verdict, the checked text or image
 * with its findings, what was not assessed, and the policy evidence. Shown on
 * its own page and in each tab of a one-click check (NRC-7).
 */
export function RunBody({ run: r, creative, canValidate, oneScroll = false }: {
  run: ValidationRun; creative: Creative; canValidate: boolean;
  /**
   * Under the suggestion card (the one-click results): the two columns move with the page in one
   * scroll, instead of each scrolling on its own (the "Validation results" prototype, 3 Dec 2026).
   */
  oneScroll?: boolean;
}): ReactElement {
  const t = useT();
  const { context } = useSession();
  const simTools = useSimTools();
  const { toast } = useToast();
  const runId = r.validation_run_id;
  const creativeId = creative.id;
  const stale = !r.is_current || r.creative_version !== creative.version;
  const finished = !isInProgress(r.state);
  // The exact text this run checked: the current version, or that version from the history.
  // A version's text never changes, so the version number identifies it; `creative` is only the way to read it.
  // eslint-disable-next-line @tanstack/query/exhaustive-deps -- see the line above
  const checked = useQuery({
    queryKey: ['creative-version-text', context.tenant.tenant_id, creativeId, r.creative_version],
    queryFn: ({ signal }) => creativesApi.versionText(creative, r.creative_version, signal),
    enabled: textKindOf(r.input_kind) != null,
    staleTime: Infinity,
  });
  const textKind = textKindOf(r.input_kind);
  const checkedText = checked.data && textKind ? checkedTextOf(checked.data, textKind) : null;
  // The exact picture an image run checked, and the rules its findings cite.
  const image = useAsset(r.input_kind === 'image' ? r.asset_id : null);
  // The areas the findings point to, drawn as numbered boxes over the checked image and listed under it.
  const marks = regionMarks(r.findings);
  const policy = useActivePolicy();
  const active = context.active_policy;
  const imageAlt = t(image.data && isPlaceholderImage(image.data) ? 'The visual that was checked (a placeholder, not generated)' : 'The visual that was checked');
  const policyName = active?.version === r.policy_bundle_version ? active.name : undefined;

  // The rules and source text a finished brief or caption run was checked against (an image run stores none).
  const hasEvidence = finished && textKind != null;
  const evidenceQuery = useValidationContext(runId, hasEvidence);
  const evidence = evidencePanel(evidenceQuery);

  const [selected, setSelected] = useSelectedFinding();
  // "Needs IRB" (NRC-66, API #121): a notice under the result, never part of it.
  const irbOn = !useInDevelopment('needsIrb');
  const irb = irbOn && finished && needsIrb(r.irb_flag) ? irbReasons(r.irb_flag, t) : null;

  // A finished run with no findings has nothing for the side column: the summary takes the full width.
  const noFindings = finished && r.findings.length === 0;
  // Every check passed on the current version: the summary and checks sit side by side.
  const passed = noFindings && !stale && r.outcome === 'PASS';

  const simulate = async (mode: 'timeout' | 'extraction') => {
    await http.post('/__sim/fail-next-validation', z.unknown(), { mode });
    toast(t(mode === 'timeout' ? 'The next validation will time out' : 'The next validation cannot read the text'), 'waiting');
  };

  return (
    <>

      <VisuallyHidden><span role="status" aria-live="polite">
        {isInProgress(r.state) ? t('Checking {what}', { what: t(KIND_THE[r.input_kind]) }) : t('Validation finished')}
      </span></VisuallyHidden>
      {(() => {
      const main = (
        <VStack gap={6}>
          {/* The result itself is the line under the page title; only what needs explaining (could not finish, out of date,
              a required check not assessed) comes up as a toast, so nothing repeats the header or covers Findings. */}
          {finished && <VerdictWarnings run={r} stale={stale} />}
          {irb && <IrbNotice lines={irb} />}
          <Card data-tour="checked-item">
            <CardHead title={t(CHECKED_TITLE[r.input_kind])} />
            <CardBody>
              {r.input_kind === 'video'
                ? <VideoResult run={r} />
                : r.input_kind === 'image'
                ? (
                  <VStack gap={3}>
                    {image.isPending && <SkeletonRows rows={4} />}
                    {image.isError && <Alert tone="waiting" title={t('The image could not be loaded')}>{t('Findings are listed with the area they point to.')}</Alert>}
                    {image.data?.download_url && (
                      <ImageFrame ratio={image.data.width_px / image.data.height_px} fit="contain"
                        preview={{ src: image.data.download_url, alt: imageAlt }}>
                        {marks.length
                          ? <RegionImage src={image.data.download_url} widthPx={image.data.width_px} heightPx={image.data.height_px} marks={marks}
                              alt={imageAlt} />
                          : <img src={image.data.download_url}
                              alt={imageAlt} />}
                      </ImageFrame>
                    )}
                    {image.data && (
                      <Text type="supporting" color="secondary">
                        {image.data.width_px}×{image.data.height_px}
                        {isPlaceholderImage(image.data) && ` · ${t('placeholder picture from the staging service, not a generated image')}`}
                      </Text>
                    )}
                    <RegionList marks={marks} />
                  </VStack>
                )
                : checked.isError
                  ? <Alert tone="waiting" title={t('The checked text could not be loaded')}>{t('Findings are listed without highlights.')}</Alert>
                  : checkedText == null
                    ? <SkeletonRows rows={2} />
                    : <EvidenceText text={checkedText} findings={r.findings} selected={selected} />}
            </CardBody>
          </Card>
          {/* Passed: the summary and the checks side by side; otherwise one under the other, as the
              findings take the side column (14 Dec 2026). */}
          {passed ? (
            <Grid columns={{ minWidth: 320, repeat: 'fit' }} gap={6}>
              <Card data-tour="result-summary">
                <CardHead title="Summary" icon="shield" regulatory info={t(TERMS.validation.summary.meaning)} />
                <CardBody>
                  <RunSummary run={r} currentVersion={creative.version} stale={stale} policyName={policyName} withChecks={false} />
                  <FindingsList findings={r.findings} selected={selected} onSelect={setSelected} canShowInText={checkedText != null} ruleOf={ruleLookup(policy.data)} />
                </CardBody>
              </Card>
              <Card>
                <CardHead title="Checks" icon="check" info={t(TERMS.validation.areas.meaning)} />
                <CardBody><RunChecks run={r} stale={stale} /></CardBody>
              </Card>
            </Grid>
          ) : (
            <Card data-tour="result-summary">
              <CardHead title="Summary" icon="shield" regulatory info={t(TERMS.validation.summary.meaning)} />
              {/* While the run is going, placeholders stand where its summary will be. */}
              <CardBody>
                {finished ? <RunSummary run={r} currentVersion={creative.version} stale={stale} policyName={policyName} /> : <SkeletonRows rows={5} />}
                {noFindings && <FindingsList findings={r.findings} selected={selected} onSelect={setSelected} canShowInText={checkedText != null} ruleOf={ruleLookup(policy.data)} />}
              </CardBody>
            </Card>
          )}
          {r.coverage_gaps.length > 0 && r.state !== 'FAILED' && (
            <Card>
              <CardHead title="Not assessed" icon="info" info={t(TERMS.validation.notAssessed.meaning)} />
              <CardBody>
                <List listStyle="disc" density="compact">
                  {r.coverage_gaps.map((g, i) => <ListItem key={i} label={g.reason} description={g.rule_id ?? undefined} />)}
                </List>
              </CardBody>
            </Card>
          )}
          {/* While the run is going the card is already there, with placeholders where its rules will be. */}
          {!finished && textKind != null && (
            <Card data-tour="policy-evidence">
              <CardHead title="Policy evidence" icon="doc" regulatory info={t(TERMS.validation.policyEvidence.meaning)} />
              <CardBody><SkeletonRows rows={5} /></CardBody>
            </Card>
          )}
          {hasEvidence && (
            <Card data-tour="policy-evidence">
              <CardHead title="Policy evidence" icon="doc" regulatory info={t(TERMS.validation.policyEvidence.meaning)} />
              <CardBody>
                {evidence.kind === 'loading' && <SkeletonRows rows={3} />}
                {evidence.kind === 'none' && <Text type="body" color="secondary">{t('No policy evidence was stored for this run.')}</Text>}
                {evidence.kind === 'failed' && (
                  <Alert tone="waiting" title={t('The policy evidence could not be loaded')}
                    action={<Button variant="secondary" size="sm" icon="refresh" onClick={() => void evidenceQuery.refetch()}>Try again</Button>}>
                    {t(evidence.message)} {t('The result above is not affected.')}
                  </Alert>
                )}
                {evidence.kind === 'ready' && (
                  <PolicyEvidence context={evidence.context} ruleTitle={(id, version) => ruleLookup(policy.data)(id, version)?.title} />
                )}
              </CardBody>
            </Card>
          )}
        </VStack>
      );
      const simCard = simTools && canValidate && (
        <Card>
          <CardHead title="Simulation tools" icon="warn" />
          <CardBody>
            <Button variant="ghost" size="sm" onClick={() => void simulate('timeout')}>{t('Make the next validation time out')}</Button>
            <Button variant="ghost" size="sm" onClick={() => void simulate('extraction')}>{t('Make the next validation unreadable')}</Button>
          </CardBody>
        </Card>
      );
      if (noFindings) return <VStack gap={6}>{main}{simCard}</VStack>;
      return (
      <TwoColumn mainLabel={t('Validation summary')} sideLabel={t('Findings')} scrollSeparately={!oneScroll}>
        {main}
        <VStack gap={6}>
          <Card data-tour="findings">
            <CardHead title="Findings" icon="flag" info={t(TERMS.validation.findings.meaning)} />
            {isInProgress(r.state)
              ? <CardBody><SkeletonRows rows={2} /></CardBody>
              : <FindingsList findings={r.findings} selected={selected} onSelect={setSelected} canShowInText={checkedText != null} ruleOf={ruleLookup(policy.data)} />}
          </Card>
          {isInProgress(r.state) && <Text type="body" color="secondary">{t('You can leave this page. The run keeps going.')}</Text>}
          {simCard}
        </VStack>
      </TwoColumn>
      );
      })()}
    </>
  );
}
