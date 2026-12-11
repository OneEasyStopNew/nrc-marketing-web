import { useUrlChoice, useUrlFilters } from '@/lib/urlState';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { Table, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@astryxdesign/core/Text';
import { useSession } from '@/auth/AuthProvider';
import {
  analyticsApi, isUnavailable, type AnalyticsQuery, type AnalyticsSourceRead, type GenerationAnalytics, type MetricTotal, type PostEngagement,
  type SocialAnalytics, type SocialEngagement, type Unavailable, type ValidationAnalytics,
} from '@/api/analytics';
import type * as S from '@/api/schemas.gen';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Select } from '@/components/ui/Form';
import { Alert, ListPager, PageHeader, ProgressBar, Seg, Tabs } from '@/components/ui/Misc';
import { TextInput } from '@astryxdesign/core/TextInput';
import { PLATFORM_NAME, type Platform } from '@/components/ui/PlatformLogo';
import { saveFile } from '@/lib/download';
import { fmtDateTime } from '@/lib/utils';
import { useT } from '@/context/LanguageContext';
import { QueryState, StatCard, useInDevelopment } from '@/pages/shared/ui';
import { csvCell } from '@/pages/usage/parts';
import { fmtUsd } from '@/api/usage';
import { defaultWindow, durationText, postFigure, rateText, sourceText, spendParts, totalText, viewerTimeZone } from './analyticsRules';
import { AnalyticsExport } from './AnalyticsExport';

const VIEWS = ['generation', 'validation', 'social'] as const;
type View = (typeof VIEWS)[number];
const FILTER_KEYS = ['from', 'to', 'study_id'] as const;
/** A YYYY-MM-DD date, as the Astryx DateInput reads and writes it. */
type ISODate = `${number}${number}${number}${number}-${number}${number}-${number}${number}`;

/** One row of a bar chart: a value the API has, or null with the reason it has not. */
interface Bar { label: string; value: number | null; text: string; note?: string }

const count = new Intl.NumberFormat('en-US');
const n = (v: number): string => count.format(v);

const SUPPORT: Record<S.MetricSupport, { word: string; variant: 'done' | 'waiting' | 'neutral' }> = {
  supported: { word: 'Available', variant: 'done' },
  restricted: { word: 'Some posts only', variant: 'waiting' },
  unsupported: { word: 'Not offered', variant: 'neutral' },
  unverified: { word: 'Not checked yet', variant: 'neutral' },
};
const METRIC_WORD: Record<S.CanonicalMetric, string> = {
  views: 'Views', impressions: 'Impressions', reach: 'Reach', reactions: 'Reactions', comments: 'Comments',
  shares: 'Shares', saves: 'Saves', clicks: 'Clicks', watch_time: 'Watch time',
};

/**
 * Dashboards (NRC-46) on the analytics API (NRC-45): image generation, validation and social
 * posts, for local days in the viewer's time zone. Every source says how current it is; a figure
 * the API cannot give shows its reason, never 0.
 */
export default function DashboardsPage(): ReactElement {
  const { context } = useSession();
  const t = useT();
  // The tab and the filters are in the address, so Back and a refresh keep them.
  const [view, setView] = useUrlChoice<View>('view', 'generation', VIEWS);
  const [raw, set] = useUrlFilters(FILTER_KEYS, ['from', 'to']);
  const timeZone = useMemo(() => viewerTimeZone(), []);
  const fallback = useMemo(() => defaultWindow(new Date(), timeZone), [timeZone]);
  const query: AnalyticsQuery = {
    from_date: raw.from ?? fallback.from_date,
    to_date: raw.to ?? fallback.to_date,
    time_zone: timeZone,
    study_id: raw.study_id,
  };
  const key = ['analytics', context.tenant.tenant_id, view, query] as const;
  const q = useQuery({
    queryKey: key,
    queryFn: ({ signal }): Promise<GenerationAnalytics | ValidationAnalytics | SocialAnalytics> => analyticsApi[view](query, signal),
    // While new dates load, keep this tab's last figures; another tab's answer has another shape.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[2] === view ? prev : undefined),
  });
  const shown = q.data;
  const engagementHidden = useInDevelopment('engagement');
  const exportHidden = useInDevelopment('analyticsExport');

  return (
    <VStack gap={8}>
      <PageHeader title="Dashboards" description={t('Image generation, validation and social posts, for the dates you choose. Days are in your time zone ({timeZone}).', { timeZone })}
        actions={(shown || !exportHidden) ? (
          <HStack gap={2} wrap="wrap">
            {shown && <Button variant="secondary" icon="dl" data-tour="download-csv" tip="Save the figures on this tab, for the dates and study you chose, as a CSV file." onClick={() => exportCsv(view, shown, query, engagementHidden)}>Download CSV</Button>}
            {!exportHidden && <AnalyticsExport query={query} />}
          </HStack>
        ) : undefined} />

      <Grid columns={{ minWidth: 180 }} gap={3} data-tour="dashboard-filters">
        <DateInput label={t('From')} value={query.from_date as ISODate} max={query.to_date as ISODate} onChange={(v) => set({ from: v })} width="100%" />
        <DateInput label={t('To')} value={query.to_date as ISODate} min={query.from_date as ISODate} onChange={(v) => set({ to: v })} width="100%" />
        <Select label={t('Study')} value={query.study_id ?? 'all'} onChange={(e) => set({ study_id: e.target.value === 'all' ? undefined : e.target.value })}>
          <option value="all">{t('All studies')}</option>
          {context.studies.map((s) => <option key={s.study_id} value={s.study_id}>{s.study_title}</option>)}
        </Select>
      </Grid>

      <VStack gap={4}>
        <Tabs<View> data-tour="dashboard-tabs" value={view} onChange={setView} tabs={[
          { id: 'generation', label: 'Image generation' },
          { id: 'validation', label: 'Validation' },
          { id: 'social', label: 'Social posts' },
        ]} />
        <QueryState query={q} what="the dashboards">
          {(d) => (view === 'generation' ? <GenerationView d={d as GenerationAnalytics} />
            : view === 'validation' ? <ValidationView d={d as ValidationAnalytics} /> : <SocialView d={d as SocialAnalytics} />)}
        </QueryState>
      </VStack>
    </VStack>
  );
}

/* ---------- Shared pieces ---------- */

const when = (iso: string): string => fmtDateTime(iso);

/** How current each source is, and whether these figures can still change. */
function Sources({ sources }: { sources: AnalyticsSourceRead[] }): ReactElement {
  const t = useT();
  return (
    <VStack gap={1} data-tour="dashboard-sources">
      {sources.map((s) => <Text key={s.source} type="supporting" color="secondary" wordBreak="break-word">{sourceText(s, when, t)}</Text>)}
    </VStack>
  );
}

/** A figure the API cannot give: its reason and the tickets it waits on, never a zero. */
function NotAvailable({ title, u }: { title: string; u: Unavailable }): ReactElement {
  const t = useT();
  const text = u.depends_on.length ? t('{message} Waits on {tickets}.', { message: u.message, tickets: u.depends_on.join(', ') }) : u.message;
  return <Alert tone="waiting" title={t('{title}: not available', { title: t(title) })}>{text}</Alert>;
}

/**
 * A horizontal bar per row, in one colour, each with its value written out;
 * or the same rows as a table. A missing value gets no bar and says why.
 */
function BarChart({ title, rows, valueHeader, tour, children }: { title: string; rows: Bar[]; valueHeader: string; tour?: string; children?: ReactNode }): ReactElement {
  const t = useT();
  const [as, setAs] = useState<'bars' | 'table'>('bars');
  const max = Math.max(1, ...rows.map((r) => r.value ?? 0));
  const columns: TableColumn<Bar & Record<string, unknown>>[] = [
    { key: 'label', header: t('Item'), width: proportional(2, { minWidth: 160 }), renderCell: (r) => <Text type="body" wordBreak="break-word">{r.label}</Text> },
    { key: 'text', header: t(valueHeader), width: proportional(1, { minWidth: 140 }), renderCell: (r) => <Text type="body" hasTabularNumbers>{r.text}</Text> },
    { key: 'note', header: t('Note'), width: proportional(2, { minWidth: 160 }), renderCell: (r) => <Text type="supporting" color="secondary" wordBreak="break-word">{r.note ?? ''}</Text> },
  ];
  return (
    <Card data-tour={tour}>
      <CardHead title={t(title)} icon="chart">
        <Seg label={t('Show {title} as', { title: t(title) })} value={as} onChange={setAs} options={[{ id: 'bars', label: 'Bars' }, { id: 'table', label: 'Table' }]} />
      </CardHead>
      <CardBody>
        {!rows.length ? <Text type="body" color="secondary">{t('Nothing for these dates.')}</Text>
          : as === 'table'
            ? <Table<Bar & Record<string, unknown>> data={rows.map((r) => ({ ...r }))} columns={columns} idKey="label" density="balanced" dividers="rows" />
            : (
              <VStack gap={4}>
                {rows.map((r) => (r.value == null
                  ? (
                    <VStack key={r.label} gap={1}>
                      <HStack hAlign="between" gap={3} wrap="wrap"><Text type="supporting">{r.label}</Text><Text type="supporting" color="secondary">{t('Not available')}</Text></HStack>
                      {r.note && <Text type="supporting" color="secondary" wordBreak="break-word">{r.note}</Text>}
                    </VStack>
                  )
                  : <ProgressBar key={r.label} value={r.value} max={max} label={r.label} valueLabel={r.text} ariaLabel={`${r.label}: ${r.text}`} />))}
              </VStack>
            )}
        {children}
      </CardBody>
    </Card>
  );
}

function Definitions({ items }: { items: [string, string][] }): ReactElement {
  const t = useT();
  return (
    <VStack gap={1} data-tour="dashboard-meanings">
      <Heading level={3}>{t('What these mean')}</Heading>
      <List listStyle="disc" density="compact">
        {items.map(([term, def]) => <ListItem key={term} label={<Text type="body" wordBreak="break-word"><Text type="body" weight="semibold">{t(term)}:</Text> {t(def)}</Text>} />)}
      </List>
    </VStack>
  );
}

/* ---------- Views ---------- */

function GenerationView({ d }: { d: GenerationAnalytics }): ReactElement {
  const t = useT();
  const hidden = useInDevelopment('engagement');
  const tot = d.totals;
  const spend = isUnavailable(d.spend) ? null : d.spend;
  const parts = spend ? spendParts(spend) : null;
  return (
    <VStack gap={6}>
      <Sources sources={d.sources} />
      <Grid columns={{ minWidth: 190 }} gap={4} data-tour="dashboard-figures">
        <StatCard label="Image jobs" value={n(tot.jobs)} note={t('{n} still running', { n: n(tot.in_progress) })} />
        <StatCard label="Success rate" value={rateText(tot.success_rate, t)} note={t('{made} made, {failed} failed', { made: n(tot.succeeded), failed: n(tot.failed) })} />
        <StatCard label="Outcome unknown" value={n(tot.unknown)} note="The provider has not said; credits stay held" />
        <StatCard label="Images made" value={n(tot.assets_generated)} />
        <StatCard label="Typical time to an image" value={durationText(d.durations.p50_ms, t)} note={d.durations.p95_ms != null ? t('Slowest 1 in 20 took over {time}', { time: durationText(d.durations.p95_ms, t) }) : undefined} />
      </Grid>
      {parts && spend ? (
        <Grid columns={{ minWidth: 190 }} gap={4}>
          <StatCard label="Cost stated by the provider" value={parts.stated} note={t('{n} jobs', { n: n(spend.provider_reported_jobs) })} />
          <StatCard label="Estimated, cost not stated" value={parts.estimate} note={t('{n} jobs. An estimate, kept apart from stated cost', { n: n(spend.estimate_only_jobs) })} />
          {parts.reserved && <StatCard label="Still reserved" value={parts.reserved} note={t('{n} jobs running or unknown', { n: n(spend.reserved_jobs) })} />}
          {!hidden && !isUnavailable(spend.cost_per_usable_output) && (
            <StatCard label="Cost per usable image" value={spend.cost_per_usable_output.cost_usd == null ? t('Not available') : fmtUsd(spend.cost_per_usable_output.cost_usd)}
              note={t('{n} images passed their image check. Includes estimates, so it is not a bill', { n: n(spend.cost_per_usable_output.usable_outputs) })} />
          )}
        </Grid>
      ) : isUnavailable(d.spend) && <NotAvailable title="Provider spend" u={d.spend} />}
      <BarChart title="Jobs by model" valueHeader="Jobs" tour="dashboard-chart"
        rows={d.by_model.map((m) => ({ label: m.model ?? t('Model not recorded'), value: m.jobs, text: t('{jobs} ({made} made)', { jobs: n(m.jobs), made: n(m.succeeded) }), note: m.failed || m.unknown ? t('{failed} failed, {unknown} unknown', { failed: n(m.failed), unknown: n(m.unknown) }) : undefined }))} />
      {d.top_failure_codes.length > 0 && (
        <BarChart title="Why jobs failed" valueHeader="Jobs" rows={d.top_failure_codes.map((f) => ({ label: f.failure_code, value: f.jobs, text: n(f.jobs) }))} />
      )}
      <Definitions items={[
        ['Success rate', 'images made out of jobs that finished, made or failed. Jobs still running or with an unknown outcome are left out.'],
        ['Cost stated by the provider', 'what the provider said each job cost. An estimate is never shown as a cost.'],
        ['Outcome unknown', 'the provider has not said whether it made the image. Its credits stay held until it does.'],
      ]} />
      <Link href="/marketing/usage">{t('Every attempt, with its bill, on Usage and balance')}</Link>
    </VStack>
  );
}

function ValidationView({ d }: { d: ValidationAnalytics }): ReactElement {
  const t = useT();
  const hidden = useInDevelopment('engagement');
  const tot = d.totals;
  const c = d.corrections;
  const coverage = d.coverage;
  // Image checks come with API #101 (NRC-45); an older API says they are not counted yet.
  const image = !hidden && !isUnavailable(d.image) && 'assets_checked' in d.image ? d.image : null;
  const passedText = (runs: number, rate: number | null): string => (rate == null ? t('{runs} · pass rate not available', { runs: n(runs) }) : t('{runs} · {rate} passed', { runs: n(runs), rate: rateText(rate, t) }));
  const kindRows: Bar[] = d.by_input_kind.map((k) => ({ label: k.input_kind === 'brief' ? t('Brief') : t('Caption'), value: k.runs, text: passedText(k.runs, k.pass_rate), note: t('{failed} failed, {review} need review', { failed: n(k.failed), review: n(k.needs_review) }) }));
  if (image) {
    kindRows.push({ label: t('Image'), value: image.runs, text: passedText(image.runs, image.pass_rate),
      note: image.reused_runs
        ? t('{passed} of {checked} images passed; {reused} results reused from an earlier check', { passed: n(image.assets_passed), checked: n(image.assets_checked), reused: n(image.reused_runs) })
        : t('{passed} of {checked} images passed', { passed: n(image.assets_passed), checked: n(image.assets_checked) }) });
  }
  return (
    <VStack gap={6}>
      <Sources sources={d.sources} />
      <Grid columns={{ minWidth: 190 }} gap={4} data-tour="dashboard-figures">
        <StatCard label="Checks run" value={n(tot.runs)} note={t('{n} finished', { n: n(tot.finished) })} />
        <StatCard label="Passed" value={rateText(tot.pass_rate, t)} note={t('{n} of {total} finished checks', { n: n(tot.passed), total: n(tot.finished) })} />
        <StatCard label="Failed" value={rateText(tot.fail_rate, t)} note={t('{n} of {total} finished checks', { n: n(tot.failed), total: n(tot.finished) })} />
        <StatCard label="Needs review" value={rateText(tot.needs_review_rate, t)} note={t('{n} need a person to decide', { n: n(tot.needs_review) })} />
        <StatCard label="Passed first time" value={n(c.passed_first_run)} note={t('{more} more passed after a fix; {not} not yet', { more: n(c.passed_after_correction), not: n(c.not_passed) })} />
      </Grid>
      <BarChart title={image ? 'Results by part' : 'Results by text'} valueHeader="Checks" tour="dashboard-chart" rows={kindRows} />
      {isUnavailable(d.image) && <NotAvailable title="Image checks" u={d.image} />}
      <BarChart title="Rules with the most problems" valueHeader="Failed"
        rows={d.rule_issues.map((r) => ({ label: r.mandatory ? t('{rule} (mandatory)', { rule: r.rule_id }) : r.rule_id, value: r.failed, text: n(r.failed), note: t('{review} need review, {unable} could not be checked', { review: n(r.needs_review), unable: n(r.unable_to_assess) }) }))}>
        {d.rules_with_issues > d.rule_issues.length && <Text type="supporting" color="secondary">{t('Showing {shown} of {total} rules with problems.', { shown: d.rule_issues.length, total: d.rules_with_issues })}</Text>}
      </BarChart>
      {coverage.runs_with_gaps > 0 && (
        <Alert tone="waiting" title="Some checks could not cover every rule">
          {coverage.runs_without_policy_context
            ? t('{runs} checks had {gaps} gaps; {without} ran without the rule details. A gap is not a pass.', { runs: n(coverage.runs_with_gaps), gaps: n(coverage.gaps_total), without: n(coverage.runs_without_policy_context) })
            : t('{runs} checks had {gaps} gaps. A gap is not a pass.', { runs: n(coverage.runs_with_gaps), gaps: n(coverage.gaps_total) })}
        </Alert>
      )}
      <Definitions items={[
        ['Passed', 'no rule failed on that version. It is not an approval.'],
        ['Needs review', 'a person must decide, including when a required check could not be assessed.'],
        ['Passed first time', 'a brief or caption that passed on its first check, before any fix.'],
      ]} />
      <Link href="/marketing/validation">{t('Open the checks and their evidence')}</Link>
    </VStack>
  );
}

function SocialView({ d }: { d: SocialAnalytics }): ReactElement {
  const t = useT();
  // While hidden, real builds show only what an API without #101 sends: every section unavailable.
  const hidden = useInDevelopment('engagement');
  const sections: [string, SocialAnalytics['approvals' | 'publications' | 'engagement' | 'per_post_usage' | 'cost_per_published_post']][] = [
    ['Approved posts', d.approvals], ['Publications', d.publications], ['Engagement', d.engagement],
    ['Usage per post', d.per_post_usage], ['Cost per published post', d.cost_per_published_post],
  ];
  const missing = sections.filter((x): x is [string, Unavailable] => isUnavailable(x[1]));
  const approvals = !hidden && !isUnavailable(d.approvals) ? d.approvals : null;
  const pubs = !hidden && !isUnavailable(d.publications) ? d.publications : null;
  const engagement = !hidden && !isUnavailable(d.engagement) ? d.engagement : null;
  return (
    <VStack gap={6}>
      <Sources sources={d.sources} />
      {(approvals ?? pubs) && (
        <Grid columns={{ minWidth: 190 }} gap={4} data-tour="dashboard-figures">
          {approvals && <StatCard label="Approved" value={n(approvals.approved)} note={t('{posts} posts; {fresh} approvals still current', { posts: n(approvals.approved_creatives), fresh: n(approvals.fresh) })} />}
          {approvals && <StatCard label="Rejected" value={n(approvals.rejected)} note={t('{n} sent back for changes', { n: n(approvals.changes_requested) })} />}
          {pubs && <StatCard label="Published" value={n(pubs.published)} note={pubs.published_by_network.map((x) => `${networkName(x.network)} ${n(x.published)}`).join(', ') || t('Confirmed by the network')} />}
          {pubs && <StatCard label="Outcome unknown" value={n(pubs.unknown)} note="May be live. Open the publication to check" />}
          {pubs && <StatCard label="Failed" value={n(pubs.failed)} note={pubs.simulated
            ? t('{n} scheduled or still sending; {sim} sent to the simulator, not counted', { n: n(pubs.in_progress), sim: n(pubs.simulated) })
            : t('{n} scheduled or still sending', { n: n(pubs.in_progress) })} />}
        </Grid>
      )}
      {missing.length > 0 && <VStack gap={3}>{missing.map(([title, u]) => <NotAvailable key={title} title={title} u={u} />)}</VStack>}
      {engagement && <EngagementView e={engagement} />}
      <VStack gap={4} data-tour="dashboard-chart">
        <Heading level={2}>{t('What each network reports')}</Heading>
        <Text type="body" color="secondary">{t('Each network counts its figures its own way, so they are never added up across networks.')}</Text>
        {d.channel_capabilities.map((c) => (
          <Card key={c.network} aria-label={networkName(c.network)}>
            <CardHead title={networkName(c.network)} icon="chart">
              <Badge variant={c.collecting ? 'done' : 'waiting'}>{c.collecting ? 'Collecting' : t('Not collected yet ({ticket})', { ticket: c.connector_ticket })}</Badge>
            </CardHead>
            <CardBody>
              <Table<S.MetricCapability & Record<string, unknown>> data={c.metrics.map((m) => ({ ...m }))} idKey="metric" density="balanced" dividers="rows"
                columns={[
                  { key: 'metric', header: t('Figure'), width: proportional(1, { minWidth: 120 }), renderCell: (m) => <Text type="body">{t(METRIC_WORD[m.metric])}</Text> },
                  { key: 'support', header: t('From the network'), width: proportional(1, { minWidth: 140 }), renderCell: (m) => <Badge variant={SUPPORT[m.support].variant}>{SUPPORT[m.support].word}</Badge> },
                  { key: 'note', header: t('Note'), width: proportional(2, { minWidth: 180 }), renderCell: (m) => <Text type="supporting" color="secondary" wordBreak="break-word">{m.note ?? ''}</Text> },
                ]} />
              <Text type="supporting" color="secondary">{t('{api} {version}, checked {date}.', { api: c.api, version: c.api_version, date: c.checked_on })}</Text>
            </CardBody>
          </Card>
        ))}
      </VStack>
      <Link href="/marketing/publications">{t('Open the publications')}</Link>
    </VStack>
  );
}

const networkName = (c: string): string => PLATFORM_NAME[c as Platform] ?? c;

/** The figures a day chart can show: the ones a network adds up (reach is not). */
const DAY_FIGURES = ['views', 'reactions', 'comments', 'shares', 'saves', 'clicks'] as const;
type DayFigure = (typeof DAY_FIGURES)[number];

/**
 * Meta engagement (API PR #101): lifetime figures of the confirmed posts published in these dates,
 * per network, per publish day and per post. Nothing is added up across networks, reach is never
 * added up, and a figure Meta did not give says why instead of showing 0.
 */
function EngagementView({ e }: { e: SocialEngagement }): ReactElement {
  const t = useT();
  const [figure, setFigure] = useState<DayFigure>('views');
  const postsWord = (k: number): string => (k === 1 ? t('{n} post', { n: n(k) }) : t('{n} posts', { n: n(k) }));
  const days: Bar[] = [...e.by_day].sort((a, b) => a.day.localeCompare(b.day) || a.network.localeCompare(b.network)).map((x) => {
    const value = x.metrics.find((m) => m.metric === figure)?.total ?? null;
    return {
      label: `${x.day} · ${networkName(x.network)}`,
      value,
      text: value == null ? t('Not available') : n(value),
      note: value == null ? t('No post that day reported it') : postsWord(x.posts),
    };
  });
  return (
    <VStack gap={4} data-tour="dashboard-engagement">
      <VStack gap={1}>
        <Heading level={2}>{t('Engagement')}</Heading>
        <Text type="body" color="secondary">{t('Lifetime figures from Meta for the {n} posts published in these dates, as last read. Each network counts its own way, so nothing is added up across networks.', { n: n(e.posts_total) })}</Text>
      </VStack>
      {!e.posts_total ? <Text type="body" color="secondary">{t('No confirmed post was published in these dates.')}</Text> : (
        <>
          <Grid columns={{ minWidth: 300 }} gap={4}>
            {e.by_network.map((g) => {
              const reported = g.metrics.filter((m) => m.posts_reporting > 0);
              const none = g.metrics.filter((m) => m.posts_reporting === 0).map((m) => t(METRIC_WORD[m.metric]));
              return (
                <Card key={g.network} aria-label={t('{network} engagement', { network: networkName(g.network) })}>
                  <CardHead title={networkName(g.network)} icon="chart"><Badge variant="neutral">{postsWord(g.posts)}</Badge></CardHead>
                  <CardBody>
                    <Table<MetricTotal & Record<string, unknown>> data={reported.map((m) => ({ ...m }))} idKey="metric" density="balanced" dividers="rows"
                      columns={[
                        { key: 'metric', header: t('Figure'), width: proportional(1, { minWidth: 100 }), renderCell: (m) => <Text type="body">{t(METRIC_WORD[m.metric])}</Text> },
                        { key: 'total', header: t('Total'), width: proportional(1, { minWidth: 110 }), renderCell: (m) => {
                          const x = totalText(m, t);
                          return <VStack gap={0}><Text type="body" hasTabularNumbers>{x.text}</Text><Text type="supporting" color="secondary" wordBreak="break-word">{x.note}</Text></VStack>;
                        } },
                      ]} />
                    {none.length > 0 && <Text type="supporting" color="secondary" wordBreak="break-word">{t('No post reported: {figures}.', { figures: none.join(', ') })}</Text>}
                  </CardBody>
                </Card>
              );
            })}
          </Grid>
          <VStack gap={3}>
            <Grid columns={{ minWidth: 180 }} gap={3}>
              <Select label={t('Figure by publish day')} value={figure} onChange={(ev) => setFigure(ev.target.value as DayFigure)}>
                {DAY_FIGURES.map((f) => <option key={f} value={f}>{t(METRIC_WORD[f])}</option>)}
              </Select>
            </Grid>
            <BarChart title={t('{figure} by publish day', { figure: t(METRIC_WORD[figure]) })} valueHeader={METRIC_WORD[figure]} rows={days} tour="dashboard-engagement-days" />
          </VStack>
          <PostsTable e={e} />
        </>
      )}
    </VStack>
  );
}

/** The columns of the posts table; reach is shown per post, where it is a real number. */
const POST_FIGURES = ['views', 'reach', 'reactions', 'comments', 'shares', 'saves', 'clicks'] as const;
const POST_SORTS = { newest: 'Newest first', oldest: 'Oldest first', views: 'Most views', reactions: 'Most reactions' } as const;
type PostSort = keyof typeof POST_SORTS;
type PostRow = PostEngagement & Record<string, unknown>;

const valueOf = (p: PostEngagement, metric: string): number => p.metrics.find((m) => m.metric === metric)?.value ?? -1;

/** One row per post: search, a network filter, an order and pages, as every list has. */
function PostsTable({ e }: { e: SocialEngagement }): ReactElement {
  const t = useT();
  const [search, setSearch] = useState('');
  const [network, setNetwork] = useState('all');
  const [sort, setSort] = useState<PostSort>('newest');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const networks = [...new Set(e.posts.map((p) => p.network))];
  const term = search.trim().toLowerCase();
  const rows = e.posts
    .filter((p) => (network === 'all' || p.network === network) && (!term || p.account_name.toLowerCase().includes(term)))
    .sort((a, b) => (sort === 'newest' ? b.published_at.localeCompare(a.published_at)
      : sort === 'oldest' ? a.published_at.localeCompare(b.published_at)
        : valueOf(b, sort) - valueOf(a, sort)));
  const shown = rows.slice((page - 1) * pageSize, page * pageSize);
  const reset = (): void => setPage(1);
  const columns: TableColumn<PostRow>[] = [
    { key: 'account_name', header: t('Post'), width: proportional(2, { minWidth: 180 }), renderCell: (p) => (
      <VStack gap={0}>
        <Text type="body" weight="semibold" wordBreak="break-word">{p.account_name}</Text>
        <Text type="supporting" color="secondary">{`${networkName(p.network)} · ${fmtDateTime(p.published_at)}`}</Text>
        {p.permalink_url && <Link href={p.permalink_url} target="_blank">{t('Open on {network}', { network: networkName(p.network) })}</Link>}
      </VStack>
    ) },
    ...POST_FIGURES.map((f): TableColumn<PostRow> => ({
      key: f, header: t(METRIC_WORD[f]), width: proportional(1, { minWidth: 88 }), renderCell: (p) => {
        const x = postFigure(p.metrics.find((m) => m.metric === f), t);
        return <VStack gap={0}><Text type="body" hasTabularNumbers>{x.text}</Text>{x.note && <Text type="supporting" color="secondary" wordBreak="break-word">{x.note}</Text>}</VStack>;
      },
    })),
    { key: 'freshness', header: t('Read'), width: proportional(1.5, { minWidth: 130 }), renderCell: (p) => {
      const f = p.freshness;
      const state = f.last_error ? postFigure({ value: null, unit: 'count', reason: f.last_error }, t).note : f.complete ? null : t('Some figures still to come');
      return (
        <VStack gap={0}>
          <Text type="supporting">{f.collected_at ? fmtDateTime(f.collected_at) : t('Not read yet')}</Text>
          {state && <Text type="supporting" color="secondary" wordBreak="break-word">{state}</Text>}
        </VStack>
      );
    } },
  ];
  return (
    <Card data-tour="dashboard-posts">
      <CardHead title={t('Posts')} icon="chart" />
      <CardBody>
        <VStack gap={4}>
          <Grid columns={{ minWidth: 180 }} gap={3}>
            <TextInput label={t('Search posts')} type="search" placeholder={t('Account name')} value={search} onChange={(v) => { setSearch(v); reset(); }} hasClear width="100%" />
            <Select label={t('Network')} value={network} onChange={(ev) => { setNetwork(ev.target.value); reset(); }}>
              <option value="all">{t('All networks')}</option>
              {networks.map((x) => <option key={x} value={x}>{networkName(x)}</option>)}
            </Select>
            <Select label={t('Order')} value={sort} onChange={(ev) => { setSort(ev.target.value as PostSort); reset(); }}>
              {(Object.keys(POST_SORTS) as PostSort[]).map((k) => <option key={k} value={k}>{t(POST_SORTS[k])}</option>)}
            </Select>
          </Grid>
          {!rows.length ? <Text type="body" color="secondary">{t('No post matches. Clear the search or choose All networks.')}</Text>
            : <Table<PostRow> data={shown.map((p) => ({ ...p }))} columns={columns} idKey="publication_id" density="balanced" dividers="rows" />}
          <ListPager page={page} pageSize={pageSize} total={rows.length} what="posts" onPage={setPage} onPageSize={(v) => { setPageSize(v); reset(); }} />
          {e.posts_total > e.posts.length && <Text type="supporting" color="secondary">{t('The list holds the newest {shown} of {total} posts; the totals above count them all.', { shown: n(e.posts.length), total: n(e.posts_total) })}</Text>}
        </VStack>
      </CardBody>
    </Card>
  );
}

/* ---------- CSV ---------- */

function exportCsv(view: View, d: GenerationAnalytics | ValidationAnalytics | SocialAnalytics, q: AnalyticsQuery, engagementHidden: boolean): void {
  const scope = [`Dates: ${q.from_date} to ${q.to_date} (${q.time_zone}); study ${q.study_id ?? 'all'}`, `Read ${d.window.as_of} (UTC)`];
  let rows: (string | number | null)[][];
  if (view === 'generation') {
    const g = d as GenerationAnalytics;
    rows = [['Day', 'Jobs', 'Made', 'Failed'], ...g.daily.map((x) => [x.day, x.jobs, x.succeeded, x.failed]),
      [], ['Model', 'Jobs', 'Made', 'Failed', 'Unknown'], ...g.by_model.map((m) => [m.model ?? 'Not recorded', m.jobs, m.succeeded, m.failed, m.unknown])];
    if (!isUnavailable(g.spend)) {
      const s = g.spend;
      rows.push([], ['Cost stated by the provider USD', s.provider_reported_usd], ['Estimated, cost not stated USD', s.estimate_only_usd], ['Still reserved USD', s.reserved_usd]);
    }
  } else if (view === 'validation') {
    const v = d as ValidationAnalytics;
    rows = [['Day', 'Checks', 'Passed', 'Failed', 'Needs review'], ...v.daily.map((x) => [x.day, x.runs, x.passed, x.failed, x.needs_review]),
      [], ['Rule', 'Mandatory', 'Failed', 'Needs review', 'Could not be checked'], ...v.rule_issues.map((r) => [r.rule_id, r.mandatory ? 'yes' : 'no', r.failed, r.needs_review, r.unable_to_assess])];
  } else {
    const s = d as SocialAnalytics;
    rows = [['Network', 'Figure', 'From the network', 'Note'], ...s.channel_capabilities.flatMap((c) => c.metrics.map((m) => [c.network, m.metric, m.support, m.note ?? null]))];
    // API codes, like the rows above; an empty value is a figure Meta did not give, never 0.
    if (!engagementHidden && !isUnavailable(s.engagement)) {
      rows.push([], ['Published at', 'Network', 'Account', 'Publication', 'Figure', 'Unit', 'Value', 'Why not available', 'Read at'],
        ...s.engagement.posts.flatMap((p) => p.metrics.map((m) => [p.published_at, p.network, p.account_name, p.publication_id, m.metric, m.unit, m.value, m.reason, m.collected_at])));
    }
  }
  const csv = [...scope.map((s) => csvCell(s)), '', ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n');
  saveFile(`dashboard-${view}-${q.from_date}-to-${q.to_date}.csv`, new Blob([csv], { type: 'text/csv' }));
}
