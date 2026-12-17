import { useMemo, useRef, useState, type ReactElement } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DateInput } from '@/components/ui/fields';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { InfoTip } from '@/components/ui/InfoTip';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@/components/ui/Text';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { useT } from '@/context/LanguageContext';
import { adRunsApi, newAdRunKey, type AdRunCreate } from '@/api/adRuns';
import { isApiError } from '@/api/errors';
import { publicationsApi, type PublicationSummary } from '@/api/publications';
import { creativesApi } from '@/api/creatives';
import { postTitle } from '@/lib/postTitle';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardFoot, CardHead } from '@/components/ui/Card';
import { Input } from '@/components/ui/Form';
import { Alert, EmptyState, ListArea, ListPager, PageHeader, Seg } from '@/components/ui/Misc';
import { useToast } from '@/components/ui/Toast';
import { DEFAULT_PAGE_SIZE } from '@/lib/listState';
import { fmtDateTime } from '@/lib/utils';
import NoPermission from '@/pages/NoPermission';
import { firstPage, newerPage, olderPage, type KeysetPage } from '@/pages/publications/listQuery';
import { QueryState } from '@/pages/shared/ui';
import { budgetWords, runWindow, toCents, type Tr } from './adRunRules';
import { ADS_PATH, AdProblem, runHref } from './parts';
import { publicationName } from '@/pages/publications/publishRules';
import { useAdControls, useAdsMutation } from './useAdRuns';

/** A YYYY-MM-DD date, as the Astryx DateInput reads and writes it. */
type ISODateString = `${number}${number}${number}${number}-${number}${number}-${number}${number}`;
const dayOf = (d: Date): ISODateString =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` as ISODateString;
const SITE_KEY = /^[a-z0-9][a-z0-9-]{0,63}$/;
const whole = (v: string, min: number, max: number): number | null => (/^\d{1,3}$/.test(v.trim()) && +v >= min && +v <= max ? +v : null);
/** Meta reads its top age, 65, as "65 and over", so an ad never sends it (API PR #109, NRC-53). */
const OLDEST = 64;

/** The ages the study allows, when the API refused the ad for ages outside the study's range (API PR #109). */
function studyAges(e: unknown): { min: number; max: number } | null {
  if (!isApiError(e) || e.code !== 'AD_NOT_ALLOWED') return null;
  const d = e.details as { rule?: string; evidence?: { allowed_min?: unknown; allowed_max?: unknown } } | undefined;
  const min = d?.evidence?.allowed_min;
  const max = d?.evidence?.allowed_max;
  return d?.rule === 'AGE_OUTSIDE_STUDY' && Number.isInteger(min) && Number.isInteger(max) && (min as number) <= (max as number)
    ? { min: min as number, max: max as number }
    : null;
}

/**
 * Only a post published on a Facebook Page can run as an ad. With live ads it must really be on
 * Facebook; a post sent to the publishing simulator only runs in the ads simulator.
 */
const whyNot = (p: Pick<PublicationSummary, 'state' | 'channel' | 'simulated'>, live: boolean, t: Tr): string | null =>
  p.channel !== 'facebook' ? t('Only Facebook posts can run as an ad.')
    : p.state !== 'PUBLISHED' ? t('Only a published post can run as an ad.')
      : p.simulated && live ? t('This post went to the publishing simulator, not to Facebook.')
        : null;

/**
 * "Run a post as an ad" (NRC-55 on POST /ad-runs): pick a published Facebook post, then the audience,
 * budget and dates. The ad is created PAUSED on Meta; a second person activates it on its page.
 */
export default function RunAsAdPage(): ReactElement {
  const { can } = useAuth();
  const t = useT();
  const { context } = useSession();
  const [params, setParams] = useSearchParams();
  const linked = params.get('post');
  const [chosen, setChosen] = useState<string | null>(linked);
  const controls = useAdControls();
  const post = useQuery({
    queryKey: ['ads', context.tenant.tenant_id, 'post', chosen],
    queryFn: ({ signal }) => publicationsApi.get(chosen!, signal),
    enabled: !!chosen, retry: false,
  });
  if (!can('publication:manage')) return <NoPermission section="Run a post as an ad" />;
  const back = () => { setChosen(null); if (linked) setParams({}, { replace: true }); };
  const off = controls.data?.ads_mode === 'off';
  const live = controls.data?.ads_mode === 'live';
  const stopped = controls.data?.stopped;

  return (
    <VStack gap={8}>
      <PageHeader crumbs={[{ label: 'Ads', to: ADS_PATH }, { label: 'Run a post as an ad' }]} title="Run a post as an ad"
        description="Only Facebook posts that were approved and published can run as an ad. It is created paused; a second person activates it." />
      {off && <Alert tone="blocked" title={t('Ads are switched off here')}>{t('No ad can be created in this environment.')}</Alert>}
      {stopped && <Alert tone="blocked" title={t('The emergency stop is on')}>{t('An ad can be created, but nothing can be activated until the stop is lifted.')}</Alert>}
      {chosen
        ? (
          <QueryState query={post} what="the post">
            {(p) => {
              const reason = whyNot(p, live, t);
              return reason
                ? (
                  <Alert tone="waiting" title={t('This post cannot run as an ad')} action={<Button size="sm" variant="secondary" onClick={back}>Choose another post</Button>}>
                    {reason}
                  </Alert>
                )
                : <AdForm key={p.publication_id} post={p} disabled={off} onBack={back} />;
            }}
          </QueryState>
        )
        : <ChoosePost live={live} onChoose={setChosen} />}
    </VStack>
  );
}

/* ---------- Step 1: the post ---------- */

function ChoosePost({ live, onChoose }: { live: boolean; onChoose: (id: string) => void }): ReactElement {
  const { context } = useSession();
  const t = useT();
  const [size, setSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [at, setAt] = useState<KeysetPage>(firstPage);
  const q = useQuery({
    queryKey: ['ads', context.tenant.tenant_id, 'published', size, at.before ?? null],
    queryFn: ({ signal }) => publicationsApi.list({ state: 'PUBLISHED', before: at.before, limit: size }, signal),
    placeholderData: (prev) => prev,
  });
  // The next page is read ahead, with the key it gets when opened: Next turns on only if it has rows.
  const nextBefore = q.data?.next_before ?? undefined;
  const ahead = useQuery({
    queryKey: ['ads', context.tenant.tenant_id, 'published', size, nextBefore ?? null],
    queryFn: ({ signal }) => publicationsApi.list({ state: 'PUBLISHED', before: nextBefore, limit: size }, signal),
    enabled: !!nextBefore,
  });
  const hasMore = !!nextBefore && (ahead.data?.items.length ?? 0) > 0;
  const columns = useMemo(() => postColumns(live, onChoose, t), [live, onChoose, t]);
  return (
    <Card data-tour="ads-choose-post">
      <CardHead title="1. Choose the post" icon="send" />
      <CardBody>
        <QueryState query={q} what="published posts">
          {(page) => (page.items.length
            ? (
              <ListArea pager={(
                <ListPager page={at.page} pageSize={size} shown={page.items.length} hasMore={hasMore} what="posts"
                  onPage={(n) => setAt((cur) => (n > cur.page ? (hasMore ? olderPage(cur, page.next_before) : cur) : newerPage(cur)))}
                  onPageSize={(s) => { setSize(s); setAt(firstPage()); }} />
              )}>
                <Table<PublicationSummary> data={page.items} columns={columns} idKey="publication_id" density="balanced" dividers="rows" hasHover />
              </ListArea>
            )
            : <EmptyState icon="send" title="No published post yet" description="A post must be approved and published on the Facebook Page first." />)}
        </QueryState>
      </CardBody>
    </Card>
  );
}

/**
 * A post's draft, for its study and caption: GET /publications sends only the ids (Praneeth,
 * 15 Dec 2026: nobody remembers a post id). The same cache entry as the Create post page.
 */
function useDraftOf(post: PublicationSummary) {
  const { context } = useSession();
  const draft = useQuery({
    queryKey: ['creative', context.tenant.tenant_id, post.creative_id],
    queryFn: ({ signal }) => creativesApi.get(post.creative_id, signal),
    // A validation-only post (NRC-40) is not a draft, so it has no record here.
    enabled: post.creative_kind !== 'client_creative',
    staleTime: 5 * 60_000,
  });
  const creative = draft.data?.creative;
  const study = creative && context.studies.find((s) => s.study_id === creative.study_id);
  return { creative, study, loading: draft.isPending && post.creative_kind !== 'client_creative' };
}

/** The post by its study's name and version, as the Publishing planner names it; never its id. */
function PostName({ post }: { post: PublicationSummary }): ReactElement {
  const t = useT();
  const { creative, study, loading } = useDraftOf(post);
  // Main's short name ("Image post 30acc8b8 · version 1") when the draft cannot be read.
  if (!creative) return <>{loading ? t('Loading the post') : publicationName(post, t)}</>;
  return <>{t('{title} · version {n}', { title: postTitle({ study_title: study?.study_title, caption: creative.caption }), n: post.creative_version })}</>;
}

/** The first line of the post's caption, under its name. */
function PostCaption({ post }: { post: PublicationSummary }): ReactElement | null {
  const { creative } = useDraftOf(post);
  return creative?.caption ? <Text type="supporting" color="secondary" maxLines={1}>{creative.caption}</Text> : null;
}

function postColumns(live: boolean, onChoose: (id: string) => void, t: Tr): TableColumn<PublicationSummary>[] {
  return [
    {
      key: 'creative_id', header: t('Post'), width: proportional(3, { minWidth: 240 }),
      renderCell: (p) => (
        <VStack gap={0.5}>
          <Link href={`/marketing/publications/item/${encodeURIComponent(p.publication_id)}`}><PostName post={p} /></Link>
          <PostCaption post={p} />
          <Text type="supporting" color="secondary">{whyNot(p, live, t) ?? t('Can run as an ad')}</Text>
        </VStack>
      ),
    },
    {
      key: 'published_at', header: t('Published'), width: pixel(170),
      renderCell: (p) => <Text type="body" hasTabularNumbers>{p.published_at ? fmtDateTime(p.published_at) : '–'}</Text>,
    },
    {
      key: 'choose', header: '', width: pixel(110),
      renderCell: (p) => <Button size="sm" variant="secondary" disabled={!!whyNot(p, live, t)} onClick={() => onChoose(p.publication_id)}>Choose</Button>,
    },
  ];
}

/* ---------- Step 2: audience, budget, dates ---------- */

function AdForm({ post, disabled, onBack }: { post: PublicationSummary; disabled: boolean; onBack: () => void }): ReactElement {
  const navigate = useNavigate();
  const { toast } = useToast();
  const t = useT();
  const [site, setSite] = useState('');
  const [radius, setRadius] = useState('15');
  const [ageMin, setAgeMin] = useState('18');
  const [ageMax, setAgeMax] = useState(String(OLDEST));
  const [budgetType, setBudgetType] = useState<'DAILY' | 'LIFETIME'>('DAILY');
  const [amount, setAmount] = useState('');
  const [start, setStart] = useState<ISODateString | undefined>(() => dayOf(new Date()));
  const [end, setEnd] = useState<ISODateString | undefined>(() => dayOf(new Date(Date.now() + 7 * 86_400_000)));
  const [error, setError] = useState<unknown>(null);
  // One key per intended ad: a retried click never creates a second one. Any change starts a new one.
  const key = useRef(newAdRunKey());
  const changed = <T,>(set: (v: T) => void) => (v: T) => { set(v); key.current = newAdRunKey(); setError(null); };
  const create = useAdsMutation(adRunsApi.create);

  const cents = toCents(amount);
  const r = whole(radius, 1, 50);
  const lo = whole(ageMin, 18, OLDEST);
  const hi = whole(ageMax, 18, OLDEST);
  const allowed = studyAges(error);
  const fillAllowed = () => { if (allowed) { changed(setAgeMin)(String(allowed.min)); setAgeMax(String(allowed.max)); } };
  const window = start && end ? runWindow(start, end, new Date(), t) : t('Choose the start and end dates.');
  const field = isApiError(error) && error.code === 'AD_INPUT_INVALID' ? (error.details as { field?: string } | undefined)?.field : undefined;
  const fieldError = (name: string) => (field && field.endsWith(name) && isApiError(error) ? error.message : undefined);
  const body: AdRunCreate | null = SITE_KEY.test(site.trim()) && r != null && lo != null && hi != null && lo <= hi && cents != null && typeof window === 'object'
    ? { publication_id: post.publication_id, audience: { site_key: site.trim(), radius_miles: r, age_min: lo, age_max: hi }, budget_type: budgetType, budget_amount: cents, ...window, campaign_code: null }
    : null;
  const existing = isApiError(error) && error.code === 'AD_RUN_EXISTS' ? (error.details as { ad_run_id?: string } | undefined)?.ad_run_id : undefined;

  const submit = () => body && create.mutate([body, key.current], {
    onSuccess: (run) => {
      if (run.state === 'PAUSED') toast(t('Ad created, paused'), 'done', t('A second person activates it before it spends anything.'));
      else toast(t('The ad was not finished on Meta'), 'waiting', run.state_message ?? t('Open it to retry or check with Meta.'));
      void navigate(runHref(run.ad_run_id));
    },
    onError: setError,
  });

  return (
    <VStack gap={6}>
      <Card>
        <CardHead title="1. The post" icon="send" />
        <CardBody>
          <VStack gap={3}>
            <MetadataList aria-label={t('Chosen post')}>
              <MetadataListItem label={t('Post')}><PostName post={post} /></MetadataListItem>
              <MetadataListItem label={t('Published')}>{post.published_at ? fmtDateTime(post.published_at) : '–'}</MetadataListItem>
            </MetadataList>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <Button size="sm" variant="secondary" icon="chev-left" onClick={onBack}>Choose another post</Button>
              {post.permalink_url && <Link href={post.permalink_url} target="_blank">{t('Open the post on Facebook')}</Link>}
            </HStack>
          </VStack>
        </CardBody>
      </Card>

      <Card data-tour="ads-form">
        <CardHead title="2. Audience, budget and dates" icon="sliders" />
        <CardBody>
          <VStack gap={5}>
            <Text type="supporting" color="secondary">
              {t('Ads reach people by place and age only: a radius around a study site. Targeting by health condition, or by interests that suggest one, is never allowed.')}
            </Text>
            <Grid columns={{ minWidth: 200 }} gap={4}>
              <Input label="Study site" required value={site} onChange={(e) => changed(setSite)(e.target.value)} placeholder="e.g. doral"
                info="The study site's key: its name in small letters, with - between words (Miami (Bird Road) is miami-bird-road). An administrator sets up each site."
                error={fieldError('site_key') ?? (site.trim() && !SITE_KEY.test(site.trim()) ? t('Use small letters, digits and - only.') : undefined)} />
              <Input label="Radius (miles)" required value={radius} onChange={(e) => changed(setRadius)(e.target.value)}
                info="How far around the study site the ad can reach, in miles. Enter 1 to 50."
                error={fieldError('radius_miles') ?? (r == null ? t('Enter 1 to 50.') : undefined)} />
              <Input label="Youngest age" required value={ageMin} onChange={(e) => changed(setAgeMin)(e.target.value)}
                info={t('The youngest age the ad is shown to. Enter 18 to {max}.', { max: OLDEST })}
                error={fieldError('age_min') ?? (lo == null ? t('Enter 18 to {max}.', { max: OLDEST }) : undefined)} />
              <Input label="Oldest age" required value={ageMax} onChange={(e) => changed(setAgeMax)(e.target.value)}
                info={t('The oldest age the ad is shown to, up to {max}. Meta reads 65 as 65 and over, so an ad never sends it.', { max: OLDEST })}
                error={fieldError('age_max') ?? (hi == null ? t('Enter 18 to {max}.', { max: OLDEST }) : lo != null && hi < lo ? t('Not below the youngest age.') : undefined)} />
            </Grid>
            <Grid columns={{ minWidth: 200 }} gap={4}>
              <VStack gap={1}>
                <HStack gap={1} vAlign="center"><Text type="label">{t('Budget type')}</Text><InfoTip text="Daily caps what the ad spends each day. Total caps what it spends in all." label="About budget type" /></HStack>
                <Seg label="Budget type" value={budgetType} onChange={changed(setBudgetType)}
                  options={[{ id: 'DAILY', label: 'Daily' }, { id: 'LIFETIME', label: 'Total' }]} />
              </VStack>
              <Input label={budgetType === 'DAILY' ? 'Budget a day (USD)' : 'Total budget (USD)'} required value={amount} placeholder="0.00"
                onChange={(e) => changed(setAmount)(e.target.value)}
                info={budgetType === 'DAILY' ? "The most the ad spends each day, in US dollars. It is checked against the study's monthly ad cap." : "The most the ad spends in all, in US dollars. It is checked against the study's monthly ad cap."}
                error={fieldError('budget_amount') ?? (amount.trim() && cents == null ? t('Enter an amount like 25 or 25.50.') : undefined)} />
              <DateInput label="Start date" labelTooltip="The day the ad can start to run. It cannot be in the past." value={start} min={dayOf(new Date())} onChange={(v) => changed(setStart)(v ?? undefined)} width="100%" />
              <DateInput label="End date" labelTooltip="The day the ad stops running. It cannot be before the start date." value={end} min={start} onChange={(v) => changed(setEnd)(v ?? undefined)} width="100%" />
            </Grid>
            {typeof window === 'string' && start && end && <Text type="supporting" color="secondary">{window}</Text>}
            {body && <Text type="supporting" color="secondary">{t('{budget}, from {start} to {end}.', { budget: budgetWords(budgetType, body.budget_amount, 'USD', t), start: fmtDateTime(body.start_at), end: fmtDateTime(body.end_at) })}</Text>}
            {!!error && !field && (
              <AdProblem error={error}
                action={allowed && <Button size="sm" variant="secondary" onClick={fillAllowed}>{t('Use ages {min} to {max}', { min: allowed.min, max: allowed.max })}</Button>} />
            )}
            {existing && <Link href={runHref(existing)}>{t('Open the ad this post already runs as')}</Link>}
          </VStack>
        </CardBody>
        <CardFoot>
          <HStack gap={2} hAlign="end" wrap="wrap">
            <Button variant="primary" icon="mega" disabled={!body || disabled} loading={create.isPending} onClick={submit}
              tip="Creates the ad paused on Meta. It runs only after a second person activates it.">Create paused ad</Button>
          </HStack>
        </CardFoot>
      </Card>
    </VStack>
  );
}
