import { failureWord } from './failureWords';
import { useUrlChoice, useUrlFilters } from '@/lib/urlState';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { Table, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@/components/ui/Text';
import { useSession } from '@/auth/AuthProvider';
import {
  analyticsApi, isUnavailable, type AnalyticsQuery, type AnalyticsSourceRead, type GenerationAnalytics, type PostEngagement,
  type SocialAnalytics, type SocialEngagement, type Unavailable, type ValidationAnalytics,
} from '@/api/analytics';
import type * as S from '@/api/schemas.gen';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Select } from '@/components/ui/Form';
import { DateInput, TextInput } from '@/components/ui/fields';
import { PagedRows } from '@/components/ui/PagedRows';
import { EmptyState, ListArea, ListPager, PageHeader, ProgressBar } from '@/components/ui/Misc';
import { InfoTip } from '@/components/ui/InfoTip';
import { CATEGORY_TONES, ChartCard, StateChart, type Row, type Series } from '@/components/charts/Charts';
import { ChannelLabel, PLATFORM_NAME, PlatformLogo, type Platform } from '@/components/ui/PlatformLogo';
import { saveFile } from '@/lib/download';
import { fmtDateTime } from '@/lib/utils';
import { QueryState, StatCard, useInDevelopment } from '@/pages/shared/ui';
import { csvCell } from '@/pages/usage/parts';
import { AnalyticsExport } from './AnalyticsExport';
import { fmtUsd } from '@/api/usage';
import { defaultWindow, durationText, postFigure, rateText, sourceText, spendParts, totalText, viewerTimeZone } from './analyticsRules';

const VIEWS = ['generation', 'validation', 'social'] as const;
/** Each view's page title: the name of its item in the side menu. */
const VIEW_TITLE = { generation: 'Content generation', validation: 'Compliance checks', social: 'Social posts' } as const;
const VIEW_ABOUT = {
  generation: 'Image jobs, what they made and what they cost',
  validation: 'Check results and the rules with the most problems',
  social: 'Published posts and how people reacted',
} as const;
type View = (typeof VIEWS)[number];
const FILTER_KEYS = ['from', 'to', 'study_id'] as const;
/** A YYYY-MM-DD date, as the Astryx DateInput reads and writes it. */
type ISODate = `${number}${number}${number}${number}-${number}${number}-${number}${number}`;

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
  // The tab and the filters are in the address, so Back and a refresh keep them.
  // The side menu picks the view (Analytics > Content generation, Compliance checks, Social posts), so the page has no tabs of its own (15 Dec 2026).
  const [view] = useUrlChoice<View>('view', 'generation', VIEWS);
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
  const exportHidden = useInDevelopment('analyticsExport');
  const engagementHidden = useInDevelopment('engagement');

  return (
    <VStack gap={8}>
      <PageHeader title={VIEW_TITLE[view]} description={`${VIEW_ABOUT[view]}, for the dates you choose. Days are in your time zone (${timeZone}).`}
        actions={(shown || !exportHidden) ? (
          <HStack gap={2} wrap="wrap">
            {shown && <Button variant="secondary" icon="dl" data-tour="download-csv" tip="Save the figures on this page, for the dates and study you chose, as a CSV file." onClick={() => exportCsv(view, shown, query, engagementHidden)}>Download CSV</Button>}
            {!exportHidden && <AnalyticsExport query={query} />}
          </HStack>
        ) : undefined} />

      <Grid columns={{ minWidth: 180 }} gap={3} data-tour="dashboard-filters">
        <DateInput label="From" labelTooltip="The first day to count. Pick a day on or before the last day." value={query.from_date as ISODate} max={query.to_date as ISODate} onChange={(v) => set({ from: v })} width="100%" />
        <DateInput label="To" labelTooltip="The last day to count. Pick a day on or after the first day." value={query.to_date as ISODate} min={query.from_date as ISODate} onChange={(v) => set({ to: v })} width="100%" />
        <Select label="Study" plain value={query.study_id ?? 'all'} onChange={(e) => set({ study_id: e.target.value === 'all' ? undefined : e.target.value })}>
          <option value="all">All studies</option>
          {context.studies.map((s) => <option key={s.study_id} value={s.study_id}>{s.study_title}</option>)}
        </Select>
      </Grid>

      <VStack gap={4}>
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
const dayLabel = (day: string): string => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const pct = (part: number, whole: number): number => (whole ? Math.round((part / whole) * 100) : 0);

/** How current the figures are, in one short line; the detail per source is behind the (i). */
function Freshness({ sources }: { sources: AnalyticsSourceRead[] }): ReactElement {
  const live = sources.filter((s): s is S.LiveSource => !('reason' in s));
  const latest = live.map((s) => s.as_of).sort().at(-1);
  const changing = live.some((s) => !s.complete);
  return (
    <HStack gap={2} vAlign="center" wrap="wrap" data-tour="dashboard-sources">
      <Text type="supporting" color="secondary">{latest ? `Updated ${when(latest)}` : 'Not read yet'}</Text>
      {changing && <Badge variant="waiting">Can still change</Badge>}
      <InfoTip label="How current these figures are" text={sources.map((s) => sourceText(s, when)).join(' ')} />
    </HStack>
  );
}

/** Figures the API cannot give yet: one quiet card that says why, never a zero. */
function Unavailable({ items }: { items: [string, Unavailable][] }): ReactElement | null {
  if (!items.length) return null;
  return (
    <Card aria-label="Not available yet">
      <CardHead title="Not available yet" icon="clock" />
      <CardBody>
        <List hasDividers density="compact">
          {items.map(([title, u]) => (
            <ListItem key={title} label={title}
              description={u.message} />
          ))}
        </List>
      </CardBody>
    </Card>
  );
}

// Cards stretch to fill the row (repeat: 'fit'): with the side menu folded the page is wider, and 'fill' left
// empty columns on the right while the cards stayed narrow (15 Dec 2026).
const Figures = ({ children, tour }: { children: ReactNode; tour?: string }): ReactElement => <Grid columns={{ minWidth: 200, repeat: 'fit' }} gap={4} data-tour={tour}>{children}</Grid>;
const Charts = ({ children }: { children: ReactNode }): ReactElement => <Grid columns={{ minWidth: 420, repeat: 'fit' }} gap={4}>{children}</Grid>;

/* ---------- Views ---------- */

function GenerationView({ d }: { d: GenerationAnalytics }): ReactElement {
  const hidden = useInDevelopment('engagement');
  const t = d.totals;
  const spend = isUnavailable(d.spend) ? null : d.spend;
  const parts = spend ? spendParts(spend) : null;
  const days: Row[] = d.daily.map((x) => ({ name: dayLabel(x.day), day: x.day, made: x.succeeded, failed: x.failed, other: Math.max(0, x.jobs - x.succeeded - x.failed) }));
  const models: Row[] = d.by_model.map((m) => ({ name: m.model ?? 'Model not recorded', made: m.succeeded, failed: m.failed, other: Math.max(0, m.jobs - m.succeeded - m.failed) }));
  const outcome: Series[] = [{ key: 'made', label: 'Made', tone: 'good' }, { key: 'failed', label: 'Failed', tone: 'bad' }, { key: 'other', label: 'Running or unknown', tone: 'waiting' }];
  return (
    <VStack gap={6}>
      <Freshness sources={d.sources} />
      <Figures tour="dashboard-figures">
        <StatCard label="Image jobs" value={n(t.jobs)} note={`${n(t.in_progress)} running · ${n(t.unknown)} outcome unknown`} info="Every request to make an image in these dates." />
        <StatCard label="Success rate" value={rateText(t.success_rate)} note={`${n(t.succeeded)} made, ${n(t.failed)} failed`} info="Images made out of the jobs that finished. Jobs still running or with an unknown outcome are left out." />
        <StatCard label="Images made" value={n(t.assets_generated)} info="Pictures the provider returned and saved to the library." />
        <StatCard label="Typical time" value={durationText(d.durations.p50_ms)} note={d.durations.p95_ms != null ? `Slowest 1 in 20: over ${durationText(d.durations.p95_ms)}` : 'Shown once a job finishes'} info="How long half of the images took, from request to picture." />
      </Figures>
      {parts && spend && (
        <Figures>
          <StatCard label="Cost from the provider" value={parts.stated} note={`${n(spend.provider_reported_jobs)} jobs`} info="What the provider said each job cost. An estimate is never counted here." />
          <StatCard label="Estimated cost" value={parts.estimate} note={`${n(spend.estimate_only_jobs)} jobs without a stated cost`} info="Jobs whose provider gave no cost: our estimate, kept apart from real cost." />
          {parts.reserved && <StatCard label="Held for running jobs" value={parts.reserved} note={`${n(spend.reserved_jobs)} jobs running or unknown`} info="Credits held until the provider says how the job ended." />}
          {!hidden && !isUnavailable(spend.cost_per_usable_output) && (
            <StatCard label="Cost per usable image" value={spend.cost_per_usable_output.cost_usd == null ? 'Not available' : fmtUsd(spend.cost_per_usable_output.cost_usd)}
              note={`${n(spend.cost_per_usable_output.usable_outputs)} images passed their check`} info="Spend divided by the images that passed their image check. Includes estimates, so it is not a bill." />
          )}
        </Figures>
      )}
      <Unavailable items={isUnavailable(d.spend) ? [['Provider spend', d.spend]] : []} />
      <Charts>
        <ChartCard title="Jobs per day" info="Image jobs started each day, by how they ended." rows={days} series={outcome} nameHeader="Day" />
        <ChartCard title="Jobs by model" info="Image jobs per model, by how they ended." rows={models} series={outcome} horizontal nameHeader="Model" tour="dashboard-chart" />
      </Charts>
      {d.top_failure_codes.length > 0 && (
        <ChartCard title="Why jobs failed" info="The reasons providers gave for failed jobs, most common first." horizontal nameHeader="Reason"
          rows={d.top_failure_codes.map((f) => ({ name: failureWord(f.failure_code), jobs: f.jobs }))} series={[{ key: 'jobs', label: 'Jobs', tone: 'bad' }]} />
      )}
      <Link href="/marketing/usage">Every attempt, with its bill, on Billing and usage</Link>
    </VStack>
  );
}

const PART_WORD: Record<string, string> = { brief: 'Brief', text: 'Caption', image: 'Image', image_text: 'Text on the image', video: 'Video' };

/** One card per part that was checked: its pass rate, and what did not pass. */
function PartCard({ title, rate, runs, failed, review, note }: { title: string; rate: number | null; runs: number; failed: number; review: number; note?: string }): ReactElement {
  return (
    <AxCard padding={5} elevation="low">
      <VStack gap={2}>
        <Text type="label" color="secondary">{title}</Text>
        <Heading level={2} accessibilityLevel={4}>{rate == null ? 'Not available' : `${rateText(rate)} passed`}</Heading>
        <Text type="supporting" color="secondary">{`${n(runs)} ${runs === 1 ? 'check' : 'checks'}`}</Text>
        <HStack gap={2} wrap="wrap">
          <Badge variant={failed ? 'blocked' : 'neutral'}>{`${n(failed)} failed`}</Badge>
          <Badge variant={review ? 'waiting' : 'neutral'}>{`${n(review)} need review`}</Badge>
        </HStack>
        {note && <Text type="supporting" color="secondary" wordBreak="break-word">{note}</Text>}
      </VStack>
    </AxCard>
  );
}

function ValidationView({ d }: { d: ValidationAnalytics }): ReactElement {
  const hidden = useInDevelopment('engagement');
  const t = d.totals;
  const c = d.corrections;
  // Image checks come with API #101 (NRC-45); an older API says they are not counted yet.
  const image = !hidden && !isUnavailable(d.image) && 'assets_checked' in d.image ? d.image : null;
  const days: Row[] = d.daily.map((x) => ({ name: dayLabel(x.day), day: x.day, passed: x.passed, failed: x.failed, review: x.needs_review }));
  return (
    <VStack gap={6}>
      <Freshness sources={d.sources} />
      <Figures tour="dashboard-figures">
        <StatCard label="Checks run" value={n(t.runs)} note={`${n(t.finished)} finished`} info="Every check of a brief, caption or image in these dates." />
        <StatCard label="Passed" value={rateText(t.pass_rate)} note={`${n(t.passed)} of ${n(t.finished)} finished`} info="No rule failed on that version. A pass is not an approval: a reviewer still decides." />
        <StatCard label="Failed" value={rateText(t.fail_rate)} note={`${n(t.failed)} of ${n(t.finished)} finished`} info="At least one rule failed. The writer fixes it and checks again." />
        <StatCard label="Needs review" value={rateText(t.needs_review_rate)} note={`${n(t.needs_review)} need a person`} info="The check could not decide alone, so a person must look." />
        <StatCard label="Passed first time" value={n(c.passed_first_run)} note={`${n(c.passed_after_correction)} more after a fix; ${n(c.not_passed)} not yet`} info="A brief or caption that passed on its very first check." />
      </Figures>
      <ChartCard title="Checks per day" info="Checks finished each day, by result." rows={days} nameHeader="Day"
        series={[{ key: 'passed', label: 'Passed', tone: 'good' }, { key: 'failed', label: 'Failed', tone: 'bad' }, { key: 'review', label: 'Needs review', tone: 'waiting' }]} />
      <VStack gap={3} data-tour="dashboard-chart">
        <HStack gap={2} vAlign="center"><Heading level={3}>{image ? 'Results by part' : 'Results by text'}</Heading><InfoTip label="About results by part" text="How each part of a post did: the brief, the caption and the image are checked on their own." /></HStack>
        <Grid columns={{ minWidth: 220, repeat: 'fit' }} gap={4}>
          {d.by_input_kind.map((k) => <PartCard key={k.input_kind} title={PART_WORD[k.input_kind] ?? k.input_kind} rate={k.pass_rate} runs={k.runs} failed={k.failed} review={k.needs_review} />)}
          {image && <PartCard title="Image" rate={image.pass_rate} runs={image.runs} failed={image.runs - Math.round((image.pass_rate ?? 0) * image.runs)} review={0}
            note={`${n(image.assets_passed)} of ${n(image.assets_checked)} images passed${image.reused_runs ? `; ${n(image.reused_runs)} reused an earlier result` : ''}`} />}
        </Grid>
      </VStack>
      <Unavailable items={isUnavailable(d.image) ? [['Image checks', d.image]] : []} />
      <VStack gap={3}>
        <HStack gap={2} vAlign="center"><Heading level={3}>Rules with the most problems</Heading><InfoTip label="About rules with the most problems" text="The rules that stopped posts most often. Fix these first to pass more checks." /></HStack>
        {!d.rule_issues.length ? <AxCard padding={5} elevation="low"><EmptyState kind="none" icon="check" title="No rule caused a problem in these dates" /></AxCard> : (
          // A list of any length: 'fill' keeps one card at its normal width instead of stretching it across the page (review of #65).
          <PagedRows rows={d.rule_issues} what="rules" size={8}>{(shown) => <Grid columns={{ minWidth: 260, repeat: 'fill' }} gap={4}>
            {shown.map((r) => {
              const total = r.failed + r.needs_review + r.unable_to_assess;
              return (
                <AxCard key={r.rule_id} padding={5} elevation="low">
                  <VStack gap={2}>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Text type="body" weight="semibold" wordBreak="break-word">{r.rule_id}</Text>
                      {r.mandatory && <Badge variant="regulatory">Mandatory</Badge>}
                    </HStack>
                    <Heading level={2} accessibilityLevel={4}>{`${n(r.failed)} failed`}</Heading>
                    <ProgressBar value={r.failed} max={Math.max(1, total)} label={`${pct(r.failed, total)}% of its problems are fails`} ariaLabel={`${r.rule_id}: ${n(r.failed)} of ${n(total)} problems failed`} />
                    <Text type="supporting" color="secondary">{`${n(r.needs_review)} need review · ${n(r.unable_to_assess)} could not be checked`}</Text>
                  </VStack>
                </AxCard>
              );
            })}
          </Grid>}</PagedRows>
        )}
        {d.rules_with_issues > d.rule_issues.length && <Text type="supporting" color="secondary">{`${d.rules_with_issues} rules had problems. Only the ${d.rule_issues.length} with the most are listed.`}</Text>}
      </VStack>
      {d.coverage.runs_with_gaps > 0 && (
        <AxCard padding={5} elevation="low">
          <VStack gap={1}>
            <HStack gap={2} vAlign="center"><Badge variant="waiting">Gaps</Badge><Text type="body" weight="semibold">Some checks could not cover every rule</Text></HStack>
            <Text type="supporting" color="secondary">{`${n(d.coverage.runs_with_gaps)} checks had ${n(d.coverage.gaps_total)} gaps${d.coverage.runs_without_policy_context ? `; ${n(d.coverage.runs_without_policy_context)} ran without the rule details` : ''}. A gap is not a pass.`}</Text>
          </VStack>
        </AxCard>
      )}
      <Link href="/marketing/validation">Open the checks and their evidence</Link>
    </VStack>
  );
}

function SocialView({ d }: { d: SocialAnalytics }): ReactElement {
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
      <Freshness sources={d.sources} />
      {(approvals ?? pubs) && (
        <Figures tour="dashboard-figures">
          {approvals && <StatCard label="Approved" value={n(approvals.approved)} note={`${n(approvals.approved_creatives)} posts · ${n(approvals.fresh)} still current`} info="Approvals given in these dates. An approval ends when its post changes." />}
          {approvals && <StatCard label="Rejected" value={n(approvals.rejected)} note={`${n(approvals.changes_requested)} sent back for changes`} info="Posts a reviewer turned down or sent back." />}
          {pubs && <StatCard label="Published" value={n(pubs.published)} note="Confirmed by the network" info="Posts the network confirmed are live." />}
          {pubs && <StatCard label="Outcome unknown" value={n(pubs.unknown)} note="May be live. Open it to check" info="The network did not answer. The post may be live; open it to check." />}
          {pubs && <StatCard label="Failed" value={n(pubs.failed)} note={pubs.simulated ? `${n(pubs.simulated)} sent to the simulator, not counted` : 'The network refused them'} info="Posts the network did not publish." />}
        </Figures>
      )}
      {pubs && (
        <Charts>
          <StateChart title="Posts by result" info="Every post planned in these dates, by where it stands." items={[
            { label: 'Published', value: pubs.published, tone: 'good' },
            { label: 'Scheduled or sending', value: pubs.in_progress, tone: 'main' },
            { label: 'Outcome unknown', value: pubs.unknown, tone: 'waiting' },
            { label: 'Failed', value: pubs.failed, tone: 'bad' },
          ]} />
          <ChartCard title="Published by network" info="Confirmed posts on each network. Networks are never added together." horizontal nameHeader="Network"
            rows={pubs.published_by_network.map((x) => ({ name: networkName(x.network), posts: x.published }))} series={[{ key: 'posts', label: 'Posts', tone: 'main' }]} empty="No post was published in these dates." />
        </Charts>
      )}
      <Unavailable items={missing} />
      {engagement && <EngagementView e={engagement} />}
      <NetworkReports d={d} />
      <Link href="/marketing/publications">Open the publications</Link>
    </VStack>
  );
}

/** What each network gives, as one table: a row per figure, a column per network. */
function NetworkReports({ d }: { d: SocialAnalytics }): ReactElement {
  const nets = d.channel_capabilities;
  const metrics = [...new Set(nets.flatMap((c) => c.metrics.map((m) => m.metric)))];
  type R = { metric: S.CanonicalMetric } & Record<string, unknown>;
  const columns: TableColumn<R>[] = [
    { key: 'metric', header: 'Figure', width: proportional(1, { minWidth: 120 }), renderCell: (r) => <Text type="body">{METRIC_WORD[r.metric]}</Text> },
    ...nets.map((c): TableColumn<R> => ({
      key: c.network, width: proportional(1, { minWidth: 130 }),
      header: <HStack gap={1.5} vAlign="center"><PlatformLogo platform={c.network as Platform} size={16} decorative />{networkName(c.network)}</HStack>,
      renderCell: (r) => {
        const m = c.metrics.find((x) => x.metric === r.metric);
        if (!m) return <Text type="supporting" color="secondary">—</Text>;
        const badge = <Badge variant={SUPPORT[m.support].variant}>{SUPPORT[m.support].word}</Badge>;
        return m.note ? <HStack gap={1} vAlign="center">{badge}<InfoTip label={`${networkName(c.network)} ${METRIC_WORD[r.metric]}`} text={m.note} /></HStack> : badge;
      },
    })),
  ];
  return (
    <Card aria-label="What each network reports" data-tour="dashboard-networks">
      <CardHead title="What each network reports" icon="chart" info="Each network counts its figures its own way, so they are never added up across networks." />
      <CardBody>
        <HStack gap={3} wrap="wrap">
          {nets.map((c) => (
            <HStack key={c.network} gap={1} vAlign="center">
              <PlatformLogo platform={c.network as Platform} size={16} />
              <Text type="supporting">{networkName(c.network)}</Text>
              <Badge variant={c.collecting ? 'done' : 'waiting'}>{c.collecting ? 'Collecting' : 'Not collected yet'}</Badge>
              <InfoTip label={`${networkName(c.network)} source`} text={`${c.api} ${c.api_version}, checked ${c.checked_on}.`} />
            </HStack>
          ))}
        </HStack>
        <Table<R> data={metrics.map((metric) => ({ metric }))} columns={columns} idKey="metric" density="balanced" dividers="rows" />
      </CardBody>
    </Card>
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
  const [figure, setFigure] = useState<DayFigure>('views');
  const nets = [...new Set(e.by_day.map((x) => x.network))];
  const dayKeys = [...new Set(e.by_day.map((x) => x.day))].sort();
  // One bar per network each day, side by side: the networks are never added together.
  const days: Row[] = dayKeys.map((day) => {
    const row: Row = { name: dayLabel(day), day };
    for (const net of nets) {
      const t = e.by_day.find((x) => x.day === day && x.network === net)?.metrics.find((m) => m.metric === figure);
      row[net] = t?.total ?? 0;
    }
    return row;
  });
  return (
    <VStack gap={4} data-tour="dashboard-engagement">
      <HStack gap={2} vAlign="center">
        <Heading level={2}>Engagement</Heading>
        <InfoTip label="About engagement" text={`Lifetime figures from Meta for the ${n(e.posts_total)} posts published in these dates, as last read. Each network counts its own way, so nothing is added up across networks.`} />
      </HStack>
      {!e.posts_total ? <Text type="body" color="secondary">No confirmed post was published in these dates.</Text> : (
        <>
          {/* A list of any length: 'fill' keeps one card at its normal width instead of stretching it across the page (review of #65). */}
          <Grid columns={{ minWidth: 300, repeat: 'fill' }} gap={4}>
            {e.by_network.map((g) => {
              const reported = g.metrics.filter((m) => m.posts_reporting > 0);
              const none = g.metrics.filter((m) => m.posts_reporting === 0).map((m) => METRIC_WORD[m.metric]);
              return (
                <Card key={g.network} aria-label={`${networkName(g.network)} engagement`}>
                  <CardHead title={networkName(g.network)} lead={<PlatformLogo platform={g.network} size={24} />}>
                    <Badge variant="neutral">{`${n(g.posts)} ${g.posts === 1 ? 'post' : 'posts'}`}</Badge>
                  </CardHead>
                  <Grid columns={{ minWidth: 110 }} gap={4}>
                    {reported.map((m) => {
                      const t = totalText(m);
                      return (
                        <VStack key={m.metric} gap={0}>
                          <HStack gap={1} vAlign="center"><Text type="supporting" color="secondary">{METRIC_WORD[m.metric]}</Text><InfoTip label={`About ${METRIC_WORD[m.metric]}`} text={t.note} /></HStack>
                          <Heading level={3} accessibilityLevel={4}>{t.text}</Heading>
                        </VStack>
                      );
                    })}
                  </Grid>
                  {none.length > 0 && <Text type="supporting" color="secondary" wordBreak="break-word">{`No post reported: ${none.join(', ')}.`}</Text>}
                </Card>
              );
            })}
          </Grid>
          <ChartCard title={`${METRIC_WORD[figure]} by publish day`} info="Each day's posts, one bar per network. Networks are never added together." rows={days} nameHeader="Day" tour="dashboard-engagement-days"
            series={nets.map((net, i) => ({ key: net, label: networkName(net), tone: CATEGORY_TONES[i % CATEGORY_TONES.length] }))}
            actions={(
              <VStack width={180}>
                <Select label="Figure" plain value={figure} onChange={(ev) => setFigure(ev.target.value as DayFigure)}>
                  {DAY_FIGURES.map((f) => <option key={f} value={f}>{METRIC_WORD[f]}</option>)}
                </Select>
              </VStack>
            )} />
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
    { key: 'account_name', header: 'Post', width: proportional(2, { minWidth: 180 }), renderCell: (p) => (
      <VStack gap={0}>
        <Text type="body" weight="semibold" wordBreak="break-word">{p.account_name}</Text>
        <ChannelLabel supporting text={`${networkName(p.network)} · ${fmtDateTime(p.published_at)}`} />
        {p.permalink_url && <Link href={p.permalink_url} target="_blank">{`Open on ${networkName(p.network)}`}</Link>}
      </VStack>
    ) },
    ...POST_FIGURES.map((f): TableColumn<PostRow> => ({
      key: f, header: METRIC_WORD[f], width: proportional(1, { minWidth: 88 }), renderCell: (p) => {
        const x = postFigure(p.metrics.find((m) => m.metric === f));
        return <VStack gap={0}><Text type="body" hasTabularNumbers>{x.text}</Text>{x.note && <Text type="supporting" color="secondary" wordBreak="break-word">{x.note}</Text>}</VStack>;
      },
    })),
    { key: 'freshness', header: 'Read', width: proportional(1.5, { minWidth: 130 }), renderCell: (p) => {
      const f = p.freshness;
      const state = f.last_error ? postFigure({ value: null, unit: 'count', reason: f.last_error }).note : f.complete ? null : 'Some figures still to come';
      return (
        <VStack gap={0}>
          <Text type="supporting">{f.collected_at ? fmtDateTime(f.collected_at) : 'Not read yet'}</Text>
          {state && <Text type="supporting" color="secondary" wordBreak="break-word">{state}</Text>}
        </VStack>
      );
    } },
  ];
  return (
    <Card data-tour="dashboard-posts">
      <CardHead title="Posts" icon="chart" />
      <CardBody>
        <VStack gap={4}>
          <Grid columns={{ minWidth: 180 }} gap={3}>
            <TextInput label="Search posts" labelTooltip="Search the posts by the name of the account that published them." type="search" placeholder="Account name" value={search} onChange={(v) => { setSearch(v); reset(); }} hasClear width="100%" />
            <Select label="Network" plain value={network} onChange={(ev) => { setNetwork(ev.target.value); reset(); }}>
              <option value="all">All networks</option>
              {networks.map((x) => <option key={x} value={x}>{networkName(x)}</option>)}
            </Select>
            <Select label="Order" plain value={sort} onChange={(ev) => { setSort(ev.target.value as PostSort); reset(); }}>
              {(Object.keys(POST_SORTS) as PostSort[]).map((k) => <option key={k} value={k}>{POST_SORTS[k]}</option>)}
            </Select>
          </Grid>
          <ListArea
            pager={<ListPager page={page} pageSize={pageSize} total={rows.length} what="posts" onPage={setPage} onPageSize={(v) => { setPageSize(v); reset(); }} />}>
            {!rows.length ? <Text type="body" color="secondary">No post matches. Clear the search or choose All networks.</Text>
              : <Table<PostRow> data={shown.map((p) => ({ ...p }))} columns={columns} idKey="publication_id" density="balanced" dividers="rows" />}
          </ListArea>
          {e.posts_total > e.posts.length && <Text type="supporting" color="secondary">{`The list holds the newest ${n(e.posts.length)} of ${n(e.posts_total)} posts; the totals above count them all.`}</Text>}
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
