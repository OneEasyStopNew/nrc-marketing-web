import { BriefPreview } from '@/pages/shared/BriefPreview';
import { PostTitleLink } from '@/pages/shared/PostTitleLink';
import { Person } from '@/lib/people';
import { SIMULATION_BUILD } from '@/config/env';
import { menuItems } from '@/config/nav';
import { reviewHref } from '@/pages/approvals/queueList';
import { useMemo, useState, type ReactNode, type ReactElement } from 'react';
import { countOf } from '@/lib/utils';
import { useLang, useT } from '@/context/LanguageContext';
import type { Language, Vars } from '@/i18n/translate';

import { useRowLink } from '@/components/ui/rowOpens';
import { PagedRows } from '@/components/ui/PagedRows';
import { PlatformLogo } from '@/components/ui/PlatformLogo';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@/components/ui/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { Selector } from '@/components/ui/Selector';
import { DateRangeInput, TextInput } from '@/components/ui/fields';
import { Icon } from '@/components/ui/Icon';
import { DATE_PRESETS, ListFilters, rangeOf, useListSearch } from '@/components/ui/ListFilters';
import { ListArea, ListPager } from '@/components/ui/Misc';
import { ACTIVITY_SIZES, activityOnPage, activityQuery, type ActivityChoice } from './activityList';
import { useAuth, useSession } from '@/auth/AuthProvider';
import type { ActivityItem, ApprovalQuery, ApprovalRequest, DraftSummary, SocialAccount } from '@/api/workspace';
import { Button } from '@/components/ui/Button';
import { TERMS } from '@/config/help';
import { EmptyState, PageHeader } from '@/components/ui/Misc';
import { RolesLine, roleNames } from '@/components/layout/AppLayout';
import { ColumnsCard, CurvesCard, RingsCard, StateChart, StripCard } from '@/components/charts/Charts';
import type { BundleState } from '@/api/policyAdmin';
import { RULEBOOKS_PATH, rulebookHref } from '@/pages/rules/admin/paths';
import { useCanReadRulebooks, useRulebookPage } from '@/pages/rules/admin/useRulebooks';
import { MetaPolicyAlerts } from '@/pages/policyAlerts/MetaPolicyAlerts';
import { PublicationPages } from './HomePublications';
import { PeriodSelect, periodText, pointsOf, spanOf, usePeriod } from './homePeriod';
import {
  useAccounts, useActivitySearch, useApprovalSearch, useDraftSpans, useDraftSearch, useMembers, usePublicationSearch,
} from './shared/queries';
import {
  AccountBadge, QueryState, ReviewBadge, SectionTitle, StatCard, ValidationBadge, useInDevelopment,
} from './shared/ui';

type T = (text: string, vars?: Vars) => string;
/** The date format of each language: en-GB for English (8 Dec), es-US for Spanish (8 dic). */
const DATE_LOCALE: Record<Language, string> = { en: 'en-GB', es: 'es-US' };

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
/** A day as YYYY-MM-DD in the person's time zone. */
const dayOf = (ms: number): string => new Date(ms).toLocaleDateString('en-CA');
/**
 * The moment the dashboard opened, and the day a week before it. Fixed for the
 * visit so the questions sent to the server stay the same while it is open.
 */
function useOpenedAt(): { now: string; today: string; weekAgo: string } {
  const [at] = useState(() => Date.now());
  return { now: new Date(at).toISOString(), today: dayOf(at), weekAgo: dayOf(at - WEEK_MS) };
}
/** The first page of a list, newest or soonest first: enough for a short preview and its total. */
const FIRST = { page: 1, page_size: 20 } as const;
/** The last `n` weeks up to today, oldest first: each week's first and last day (YYYY-MM-DD) and a label such as "From 8 Dec". */
function lastWeeks(n: number, lang: Language): { from: string; to: string; label: string }[] {
  const pad = (v: number): string => String(v).padStart(2, '0');
  const iso = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return Array.from({ length: n }, (_, i) => {
    const to = new Date();
    to.setDate(to.getDate() - (n - 1 - i) * 7);
    const from = new Date(to);
    from.setDate(from.getDate() - 6);
    return { from: iso(from), to: iso(to), label: from.toLocaleDateString(DATE_LOCALE[lang], { day: 'numeric', month: 'short' }) };
  });
}
/** A number once it has loaded; a dash until then (never a made-up zero). */
const loaded = (n: number | undefined): number | string => n ?? '—';
/** A whole-list answer for QueryState, from a search that sends a page. */
const asList = <T,>(q: { isPending: boolean; isError: boolean; error: Error | null; data?: { items: T[] }; refetch: () => Promise<unknown> }) =>
  ({ isPending: q.isPending, isError: q.isError, error: q.error, data: q.data?.items, refetch: q.refetch });

/**
 * Home: a dashboard per role the user holds in this organisation, composed
 * like the Astryx dashboard templates: a section heading, a row of scorecard
 * tiles, then cards holding a table or a list. Counts come from the same
 * lists the sections show; nothing is invented.
 */
export default function Home(): ReactElement {
  const dashboardsInDev = useInDevelopment('dashboards');
  const { can } = useAuth();
  const rulebooks = useCanReadRulebooks();
  const { me, context } = useSession();
  const roles = context.roles;
  const has = (r: (typeof roles)[number]) => roles.includes(r) || roles.includes('admin');
  const first = me.display_name.split(' ')[0];
  const t = useT();

  return (
    <VStack gap={10} data-rise="">
      <section aria-label={t('Welcome')} data-tour="welcome">
        <PageHeader title={t('Welcome, {name}', { name: first })}
          description={<RolesLine roles={roleNames(roles)} after={t('in {organisation}', { organisation: context.tenant.name })} />} />
      </section>

      {/* Meta's rejections and the weekly rules review, for the logins that manage rules (NRC-70). */}
      <MetaPolicyAlerts />

      {/* The role dashboards and the activity feed are in no ticket yet (config/inDevelopment.ts),
          so Home opens on the sections this login may use instead of a placeholder (NRC-57). */}
      {dashboardsInDev && roles.length > 0 && <StartHere />}

      {roles.length === 0 && (
        <EmptyState kind="locked" title="Nothing to open yet"
          description={t('{name}, your role here does not include any Marketing section. Ask an administrator for the role you need.', { name: me.display_name })} />
      )}

      {!dashboardsInDev && (
        <>
          {roles.includes('admin') && can('membership:manage') && <AdminOverview />}
          {has('creator') && can('creative:write') && <CreatorDashboard />}
          {has('reviewer') && can('approval:decide') && <ReviewerDashboard />}
          {(has('policy_admin') || has('policy_approver')) && rulebooks && <PolicyDashboard />}
          {has('publisher') && can('publication:manage') && <PublisherDashboard />}
          {can('creative:read') && <RecentActivity />}
        </>
      )}
    </VStack>
  );
}

/**
 * The sections this login may open, with what each is for (NRC-57). The same list as the side
 * menu, so a role never sees a link it cannot use.
 */
function StartHere(): ReactElement {
  const { can, mode } = useAuth();
  const items = menuItems(can, SIMULATION_BUILD && mode === 'simulation');
  const t = useT();
  return (
    <section aria-label={t('Start here')} data-tour="start-here">
      <VStack gap={4}>
        <SectionTitle title="Start here" description="Open a section to begin. Each one shows only what your role may do." />
        <Tiles>
          {items.map((i) => (
            <Card key={i.href} padding={5}>
              <VStack gap={1}>
                <Link href={i.href}>{t(i.name)}</Link>
                <Text type="supporting" color="secondary">{t(i.hint)}</Text>
              </VStack>
            </Card>
          ))}
        </Tiles>
      </VStack>
    </section>
  );
}

/** A card with a heading row and its content, as in the Astryx dashboard templates. */
function Panel({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const t = useT();
  return (
    <Card padding={6}>
      {/* Full height, so an empty state sits in the middle of a card that is as tall as its neighbour. */}
      <VStack gap={4} height="100%">
        <VStack gap={1}>
          <Heading level={3}>{t(title)}</Heading>
          {hint && <Text type="supporting" color="secondary">{t(hint)}</Text>}
        </VStack>
        {children}
      </VStack>
    </Card>
  );
}

/** `min`: the narrowest a tile may get; smaller for a row of five, so they stay on one row on a laptop. */
const Tiles = ({ children, min = 220 }: { children: ReactNode; min?: number }) => <Grid columns={{ minWidth: min, repeat: 'fit' }} gap={3}>{children}</Grid>;

/* ---------- Creator ---------- */

function CreatorDashboard() {
  const openDraft = useRowLink(draftHref);
  const { me } = useSession();
  // Three small questions to the server instead of the whole draft list: the newest page with its counts,
  // the drafts with changes requested (to add to the failed ones), and the drafts waiting for review.
  const mine = { created_by: me.user_id, sort: 'updated_at', direction: 'desc', ...FIRST } as const;
  const drafts = useDraftSearch(mine);
  const changes = useDraftSearch({ ...mine, review: ['CHANGES_REQUESTED'] });
  const waiting = useDraftSearch({ ...mine, review: ['PENDING'] });
  const c = drafts.data?.counts;
  // The last 8 weeks, oldest first, for the curves: the drafts last changed in each week, by check result.
  const t = useT();
  const lang = useLang();
  const weeks = useMemo(() => lastWeeks(8, lang), [lang]);
  // The period picked on the chart (15 Dec 2026): Overall keeps the 8 weeks; a day, week or month
  // counts only the drafts last changed in it, with one point per day (week) or per week (month).
  const [period, setPeriod] = usePeriod();
  const span = spanOf(period);
  const inPeriod = useDraftSearch({ ...mine, updated_from: span?.from, updated_to: span?.to });
  const pc = span ? inPeriod.data?.counts : c;
  const points = span ? pointsOf(period, lang) : weeks;
  const perWeek = useDraftSpans(mine, points);
  const weekRows = perWeek.every((q) => q.data) ? points.map((w, i) => {
    const n = perWeek[i].data!.counts;
    return { name: w.label, PASS: n.PASS ?? 0, FAIL: n.FAIL ?? 0, NEEDS_REVIEW: n.NEEDS_REVIEW ?? 0, RUNNING: n.RUNNING ?? 0, OPEN: (n.NOT_RUN ?? 0) + (n.STALE ?? 0) };
  }) : undefined;
  // Failed checks, plus changes requested on a draft whose check did not fail (so none is counted twice).
  const needFixes = c && changes.data ? (c.FAIL ?? 0) + changes.data.total - (changes.data.counts.FAIL ?? 0) : undefined;
  return (
    <VStack gap={6}>
      <SectionTitle data-tour="your-drafts" title="Your drafts" description="Briefs you are writing, and where each one stands."
        actions={<Button variant="primary" icon="plus" href="/marketing/create">Create post</Button>} />
      <QueryState query={asList(drafts)} what="your drafts">
        {(rows) => (
          <>
            <Tiles>
              <StatCard label="Drafts in progress" art="draft" value={loaded(drafts.data?.total)} note="Saved briefs you created" />
              <StatCard label="Need fixes" art="failed" value={loaded(needFixes)} note="Failed checks or changes requested" />
              <StatCard label="Not validated or out of date" art="clock" value={loaded(c && (c.NOT_RUN ?? 0) + (c.STALE ?? 0))} note="Validate the current version"
                info={TERMS.home.notValidated.meaning} />
              <StatCard label="Waiting for review" art="review" value={loaded(waiting.data?.total)} note="Submitted to a reviewer" />
            </Tiles>
            <CurvesCard title="Your drafts by check result"
              info={span
                ? t('Your drafts last changed in {period}, split by the result of its last check. Each point is {point}. The number beside each result counts the drafts in this period.', {
                  period: periodText(period, lang), point: t(period.kind === 'week' ? 'one day' : period.kind === 'month' ? 'the week starting on that date' : 'that day'),
                })
                : 'Your drafts by the week each was last changed, over the last 8 weeks, split by the result of its last check. Each point is the week starting on that date. The number beside each result counts all your drafts.'}
              period={<PeriodSelect value={period} onChange={setPeriod} />}
              empty={span ? 'None of your drafts changed in this period.' : 'No drafts yet.'}
              days={weekRows} curves={[
                { key: 'PASS', label: 'Passed', total: pc && (pc.PASS ?? 0) },
                { key: 'FAIL', label: 'Failed', total: pc && (pc.FAIL ?? 0) },
                { key: 'NEEDS_REVIEW', label: 'Needs review', total: pc && (pc.NEEDS_REVIEW ?? 0) },
                { key: 'RUNNING', label: 'Checking now', total: pc && (pc.RUNNING ?? 0) },
                { key: 'OPEN', label: 'Not checked or out of date', total: pc && (pc.NOT_RUN ?? 0) + (pc.STALE ?? 0) },
              ]} />
            <Panel title="Continue where you left off">
              {rows.length
                ? (
                  <VStack gap={3}>
                    <Table<DraftSummary> data={rows.slice(0, 6)} columns={draftColumns(t)} idKey="id" density="balanced" dividers="rows" hasHover plugins={{ open: openDraft }} />
                    <ViewAll shown={Math.min(6, rows.length)} total={drafts.data?.total ?? 0} what="drafts" href="/marketing/validation?show=all" link="Go to all drafts" />
                  </VStack>
                )
                : (
                  <EmptyState icon="edit" title="No drafts yet" description="Write your first brief for a recruiting study." />
                )}
            </Panel>
          </>
        )}
      </QueryState>
    </VStack>
  );
}

const draftHref = (d: DraftSummary): string => `/marketing/create/${encodeURIComponent(d.id)}`;
const requestHref = (a: ApprovalRequest): string => reviewHref(a.creative_id);

const draftColumns = (t: T): TableColumn<DraftSummary>[] => [
  {
    key: 'prompt_preview', header: t('Brief'), width: proportional(3, { minWidth: 240 }),
    renderCell: (d) => (
      <VStack gap={0.5}>
        <BriefPreview id={d.id} preview={d.prompt_preview} href={draftHref(d)} />
        <Text type="supporting" color="secondary">{d.study_title} · {t('version {n}', { n: d.version })}</Text>
      </VStack>
    ),
  },
  { key: 'validation', header: t('Validation'), width: pixel(160), renderCell: (d) => <ValidationBadge value={d.validation} /> },
  { key: 'review', header: t('Review'), width: pixel(180), renderCell: (d) => <ReviewBadge value={d.review} /> },
  { key: 'updated_at', header: t('Updated'), width: pixel(130), renderCell: (d) => <Timestamp value={d.updated_at} format="relative" type="supporting" color="secondary" /> },
];

/* ---------- Reviewer ---------- */

/** Posts waiting for this reviewer. The API refuses approving your own post, so they are left out;
 * unless the person acts alone in one-person mode (acts_alone in /context, NRC-65). */
export function waitingForMe(actsAlone: boolean): Pick<ApprovalQuery, 'state' | 'exclude_own'> {
  return actsAlone ? { state: ['PENDING'] } : { state: ['PENDING'], exclude_own: true };
}

function ReviewerDashboard() {
  const openRequest = useRowLink(requestHref);
  const { now, weekAgo } = useOpenedAt();
  const { context } = useSession();
  const t = useT();
  const lang = useLang();
  // Small questions to the server instead of the whole queue: each answer is one page and a total.
  const base = { sort: 'due_at', direction: 'asc', ...FIRST } as const;
  const forMe = useApprovalSearch({ ...base, ...waitingForMe(context.acts_alone) });
  const overdue = useApprovalSearch({ ...base, state: ['PENDING'], due_before: now });
  const all = useApprovalSearch(base);
  const decided = useApprovalSearch({ ...base, state: ['APPROVED', 'CHANGES_REQUESTED', 'REJECTED'], decided_from: weekAgo });
  // The chart's period (15 Dec 2026): Overall is every post sent for review; otherwise those sent in that day, week or month.
  const [period, setPeriod] = usePeriod();
  const span = spanOf(period);
  const inPeriod = useApprovalSearch({ ...base, submitted_from: span?.from, submitted_to: span?.to });
  const pc = inPeriod.data?.counts;
  return (
    <VStack gap={6}>
      <SectionTitle data-tour="review-queue" title="Review queue" description="Posts waiting for your decision. Only a version that passed its checks can be approved."
        actions={<Button variant="secondary" href="/marketing/approvals" tip="Open every post waiting for a decision">Open the queue</Button>} />
      <QueryState query={asList(forMe)} what="the review queue">
        {(rows) => (
          <>
            <Tiles>
              <StatCard label="Waiting for you" art="review" value={loaded(forMe.data?.total)} note="Excludes your own submissions" />
              <StatCard label="Past due" art="clock" value={loaded(overdue.data?.total)} note="Due date has passed" />
              <StatCard label="Out of date" art="draft" value={loaded(all.data && (all.data.counts.STALE ?? 0))} note="Draft changed after submitting"
                info={TERMS.home.outOfDate.meaning} />
              <StatCard label="Decided this week" art="check" value={loaded(decided.data?.total)} note="Approved, sent back or rejected" />
            </Tiles>
            <StateChart title="Posts by review state"
              info={span ? t('Posts sent for review in {period}, by where each review stands now.', { period: periodText(period, lang) }) : 'Every post sent for review, by where its review stands.'}
              empty={span ? 'No post was sent for review in this period.' : 'No post was sent for review yet.'}
              period={<PeriodSelect value={period} onChange={setPeriod} />} items={[
              { label: 'Waiting', value: pc?.PENDING, tone: 'waiting' },
              { label: 'Approved', value: pc?.APPROVED, tone: 'good' },
              { label: 'Changes requested', value: pc?.CHANGES_REQUESTED, tone: 'main' },
              { label: 'Rejected', value: pc?.REJECTED, tone: 'bad' },
              { label: 'Out of date', value: pc?.STALE, tone: 'quiet' },
            ]} />
            <Panel title="Next to review">
              {rows.length
                ? (
                  <VStack gap={3}>
                    <Table<ApprovalRequest> data={rows.slice(0, 5)} columns={approvalColumns(t)} idKey="approval_id" density="balanced" dividers="rows" hasHover plugins={{ open: openRequest }} />
                    <ViewAll shown={Math.min(5, rows.length)} total={forMe.data?.total ?? 0} what="requests" href="/marketing/approvals" link="Go to Needs approval" />
                  </VStack>
                )
                : <EmptyState icon="check" title="Nothing waiting" description="New submissions appear here." />}
            </Panel>
          </>
        )}
      </QueryState>
    </VStack>
  );
}

const approvalColumns = (t: T): TableColumn<ApprovalRequest>[] => [
  {
    key: 'caption', header: t('Post'), width: proportional(3, { minWidth: 240 }),
    renderCell: (a) => (
      <VStack gap={0.5}>
        <PostTitleLink post={a} version={a.creative_version} href={reviewHref(a.creative_id)} />
        <Text type="supporting" color="secondary" maxLines={1}>{a.caption}</Text>
      </VStack>
    ),
  },
  { key: 'validation', header: t('Validation'), width: pixel(160), renderCell: (a) => <ValidationBadge value={a.validation.is_current ? a.validation.outcome : 'STALE'} /> },
  {
    key: 'due_at', header: t('Due'), width: pixel(140),
    renderCell: (a) => (a.due_at ? <Timestamp value={a.due_at} format="relative" type="supporting" color="secondary" /> : <Text type="supporting" color="secondary">{t('No due date')}</Text>),
  },
];

/* ---------- Policy administrator and policy owner ---------- */

/**
 * Where the rulebooks stand (NRC-20, /policy-bundles): the version in use, and
 * the versions waiting for someone. Read from the newest page of versions.
 */
function PolicyDashboard() {
  const list = useRulebookPage(null, undefined);
  const rows = list.data?.items ?? [];
  const count = (s: BundleState) => rows.filter((b) => b.lifecycle_state === s).length;
  const active = rows.find((b) => b.lifecycle_state === 'ACTIVE');
  const waiting = rows.filter((b) => b.lifecycle_state === 'REVIEW' || b.lifecycle_state === 'READY');
  const t = useT();
  return (
    <section aria-label={t('Policy rulebooks')}><VStack gap={6}>
      <SectionTitle data-tour="policy-rulebooks" title="Policy rulebooks" description="The rulebook every brief, caption and image is checked against, and the versions waiting for review or activation."
        actions={<Button variant="secondary" href={RULEBOOKS_PATH} tip="Open every rulebook version">Rulebooks</Button>} />
      <QueryState query={{ isPending: list.isPending, isError: list.isError, error: list.error, data: rows, refetch: list.refetch }} what="the rulebooks">
        {() => (
          <>
            <Tiles>
              <StatCard label="Active rulebook" art="book" info={TERMS.home.activeRulebook.meaning} value={active ? t('Version {n}', { n: active.version }) : t('None')} live={active && 'In use now'}
                note={active ? t(active.rule_count === 1 ? '{n} rule' : '{n} rules', { n: countOf(active.rule_count, '', '').trim() }) : 'Validation cannot pass anything until one is activated'} />
              <StatCard label="Waiting for review" art="review" value={count('REVIEW')} note="The policy owner approves or rejects" />
              <StatCard label="Ready to activate" art="check" value={count('READY')} note="Approved and built, not in use yet" />
              <StatCard label="Drafts" art="draft" value={count('DRAFT')} note="Being written" />
            </Tiles>
            <ColumnsCard title="Rulebook versions by state" info="The newest rulebook versions, by where each one stands." empty="No rulebook versions yet." items={[
              { label: 'Active', value: count('ACTIVE') },
              { label: 'Ready to activate', value: count('READY') },
              { label: 'Waiting for review', value: count('REVIEW') },
              { label: 'Drafts', value: count('DRAFT') },
            ]} />
            <Panel title="Waiting for someone">
              {waiting.length ? (
                <PagedRows rows={waiting} what="versions">{(shown) => <List hasDividers>
                  {shown.map((b) => (
                    <ListItem key={b.id} label={t('Version {n}', { n: b.version })} description={b.name} href={rulebookHref(b.id)}
                      endContent={<Text type="supporting" color="secondary">{t(b.lifecycle_state === 'REVIEW' ? 'Waiting for review' : 'Ready to activate')}</Text>} />
                  ))}
                </List>}</PagedRows>
              ) : <EmptyState icon="check" title="Nothing is waiting" description="No rulebook version is waiting for review or activation." />}
            </Panel>
          </>
        )}
      </QueryState>
    </VStack></section>
  );
}

/* ---------- Publisher ---------- */

function PublisherDashboard() {
  const { today, weekAgo } = useOpenedAt();
  // Small questions to the server instead of every post: the next scheduled page (its counts give
  // the attention number too), the newest posts that need attention, and last week's published posts.
  const upcoming = usePublicationSearch({ view: 'upcoming', sort: 'publish_at', direction: 'asc', ...FIRST });
  const attention = usePublicationSearch({ view: 'attention', sort: 'publish_at', direction: 'desc', ...FIRST });
  const published = usePublicationSearch({ state: ['PUBLISHED'], publish_from: weekAgo, publish_to: today, sort: 'publish_at', direction: 'desc', ...FIRST });
  // The chart's period (15 Dec 2026): Overall is every post; otherwise posts whose publish time is in that day, week or month.
  const [period, setPeriod] = usePeriod();
  const span = spanOf(period);
  const within = { publish_from: span?.from, publish_to: span?.to };
  const upcomingIn = usePublicationSearch({ view: 'upcoming', sort: 'publish_at', direction: 'asc', ...FIRST, ...within });
  const attentionIn = usePublicationSearch({ view: 'attention', sort: 'publish_at', direction: 'desc', ...FIRST, ...within });
  const publishedIn = usePublicationSearch({ state: ['PUBLISHED'], sort: 'publish_at', direction: 'desc', ...FIRST, ...within });
  const accounts = useAccounts();
  const accountsNeedingWork = (accounts.data ?? []).filter((a) => !['CONNECTED', 'TEST_ONLY'].includes(a.state));
  const t = useT();
  const lang = useLang();
  return (
    <VStack gap={6}>
      <SectionTitle data-tour="publishing" title="Publishing" description="Scheduled posts, results that need attention, and the accounts you post to."
        actions={<Button variant="secondary" href="/marketing/publications">Open publications</Button>} />
      <QueryState query={asList(upcoming)} what="publications">
        {(soon) => {
          const fix = attention.data?.items ?? [];
          return (
            <>
              <Tiles>
                <StatCard label="Scheduled" art="calendar" value={loaded(upcoming.data?.total)} note="Waiting for their time" />
                <StatCard label="Need attention" art="failed" value={loaded(upcoming.data && (upcoming.data.counts.attention ?? 0))} note="Failed, partial or not confirmed" />
                <StatCard label="Published, last 7 days" art="check" value={loaded(published.data?.total)} note="Confirmed by the network" />
                <StatCard label="Accounts to fix" art="people" value={accounts.isSuccess ? accountsNeedingWork.length : '—'} note="Expired or missing permission"
                  info={TERMS.home.accountsToFix.meaning} />
              </Tiles>
              <StripCard title="Posts by state" unit={t('posts')}
                info={span ? t('Scheduled posts, posts that need attention, and published posts, with a publish time in {period}.', { period: periodText(period, lang) }) : 'Every scheduled post, every post that needs attention, and every published post.'}
                empty={span ? 'No post has a publish time in this period.' : 'Nothing to show yet.'}
                period={<PeriodSelect value={period} onChange={setPeriod} />} items={[
                { label: 'Scheduled', value: upcomingIn.data?.total, todo: t('posts are scheduled'), note: t('Waiting for their time to publish'), href: '/marketing/publications/planner', linkLabel: t('Open scheduled posts') },
                { label: 'Need attention', value: span ? attentionIn.data?.total : upcomingIn.data?.counts.attention, todo: t('posts need attention'), note: t('Check each one and confirm its result'), href: '/marketing/publications/planner?view=attention', linkLabel: t('Open them') },
                { label: 'Published', value: publishedIn.data?.total, todo: t('posts were published'), note: t('Nothing to do'), href: '/marketing/publications', linkLabel: t('Open published posts') },
              ]} />
              <Grid columns={{ minWidth: 340, repeat: 'fit' }} gap={3}>
                <Panel title="Coming up">
                  {soon.length
                    ? <PublicationPages query={{ view: 'upcoming', sort: 'publish_at', direction: 'asc' }} what="scheduled posts" href="/marketing/publications/planner" />
                    : <EmptyState icon="cal" title="Nothing scheduled" />}
                </Panel>
                <Panel title="Needs attention">
                  {fix.length
                    ? <PublicationPages query={{ view: 'attention', sort: 'publish_at', direction: 'desc' }} what="posts" href="/marketing/publications/planner?view=attention" />
                    : <EmptyState icon="check" title="All results confirmed" />}
                </Panel>
              </Grid>
              {accountsNeedingWork.length > 0 && <AccountWarnings rows={accountsNeedingWork} />}
            </>
          );
        }}
      </QueryState>
    </VStack>
  );
}

/** Under a short preview: how many of how many are shown, and a link to the page that holds them, named for that page. */
function ViewAll({ shown, total, what, href, link }: { shown: number; total: number; what: string; href: string; link: string }) {
  const t = useT();
  return (
    <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
      <Text type="supporting" color="secondary" hasTabularNumbers>{t('{shown} of {total} {what}', { shown, total: total.toLocaleString(), what: t(what) })}</Text>
      {total > shown && <Link href={href}>{t(link)}</Link>}
    </HStack>
  );
}

function AccountWarnings({ rows }: { rows: SocialAccount[] }) {
  const t = useT();
  return (
    <Panel title="Accounts that cannot publish">
      <PagedRows rows={rows} what="accounts">{(shown) => <List hasDividers>
        {shown.map((a) => (
          <ListItem key={a.account_id} label={a.name} description={a.state_reason} startContent={<PlatformLogo platform={a.channel} />}
            endContent={(
              <HStack gap={3} vAlign="center">
                <AccountBadge value={a.state} />
                <Button size="sm" variant="secondary" href="/marketing/integrations" aria-label={t('Fix {name}', { name: a.name })} tip={t('Open Connected accounts to fix {name}', { name: a.name })}>Fix</Button>
              </HStack>
            )} />
        ))}
      </List>}</PagedRows>
    </Panel>
  );
}

/* ---------- Administrator ---------- */

function AdminOverview() {
  const members = useMembers();
  // Totals from the first page of each list, never the whole list.
  const drafts = useDraftSearch({ sort: 'updated_at', direction: 'desc', ...FIRST });
  const approvals = useApprovalSearch({ state: ['PENDING'], sort: 'due_at', direction: 'asc', ...FIRST });
  const pubs = usePublicationSearch({ state: ['SCHEDULED'], sort: 'publish_at', direction: 'asc', ...FIRST });
  const failed = usePublicationSearch({ state: ['FAILED'], sort: 'publish_at', direction: 'desc', ...FIRST });
  // The Work in progress period (15 Dec 2026): Overall is everything in progress now; otherwise drafts last
  // changed, posts sent for review, and posts scheduled to publish in that day, week or month.
  const [period, setPeriod] = usePeriod();
  const span = spanOf(period);
  const draftsIn = useDraftSearch({ sort: 'updated_at', direction: 'desc', ...FIRST, updated_from: span?.from, updated_to: span?.to });
  const approvalsIn = useApprovalSearch({ state: ['PENDING'], sort: 'due_at', direction: 'asc', ...FIRST, submitted_from: span?.from, submitted_to: span?.to });
  const pubsIn = usePublicationSearch({ state: ['SCHEDULED'], sort: 'publish_at', direction: 'asc', ...FIRST, publish_from: span?.from, publish_to: span?.to });
  /** A count once the list has loaded; a dash until then (never a made-up zero). */
  const count = <R,>(rows: R[] | undefined, p: (x: R) => boolean = () => true) => (rows ? rows.filter(p).length : '—');
  const t = useT();
  const lang = useLang();
  return (
    <VStack gap={6}>
      <SectionTitle data-tour="org-overview" title="Organisation overview" description="People, work in progress and publishing across this organisation."
        actions={<Button variant="secondary" href="/marketing/team">Manage team</Button>} />
      <Tiles min={180}>
        <StatCard label="Active members" art="people" value={count(members.data, (m) => m.status === 'ACTIVE')} note={members.data ? t('{n} invited', { n: members.data.filter((m) => m.status === 'INVITED').length }) : undefined} />
        <StatCard label="Drafts" art="draft" value={loaded(drafts.data?.total)} note="Being written" />
        <StatCard label="Waiting for review" art="review" value={loaded(approvals.data?.total)} note="With a reviewer" />
        <StatCard label="Scheduled posts" art="calendar" value={loaded(pubs.data?.total)} note="Next to publish" />
        <StatCard label="Failed posts" art="failed" value={loaded(failed.data?.total)} note="Not published" />
      </Tiles>
      <Grid columns={{ minWidth: 340, repeat: 'fit' }} gap={3}>
        <StateChart title="Team members" compact info="People in this organisation, by whether they can sign in yet." items={[
          { label: 'Active', value: members.data?.filter((m) => m.status === 'ACTIVE').length, tone: 'good' },
          { label: 'Invited', value: members.data?.filter((m) => m.status === 'INVITED').length, tone: 'waiting' },
          { label: 'Suspended', value: members.data?.filter((m) => m.status === 'SUSPENDED').length, tone: 'bad' },
        ]} />
        <RingsCard title="Work in progress" unit={t('in progress')} compact
          info={span
            ? t('Drafts last changed, posts sent for review and still waiting, and posts scheduled to publish, in {period}. Each ring fills by its share of all three.', { period: periodText(period, lang) })
            : 'Posts being written, waiting for a reviewer, and scheduled to publish. Each ring fills by its share of all three.'}
          empty={span ? 'Nothing in progress in this period.' : 'Nothing to show yet.'}
          period={<PeriodSelect value={period} onChange={setPeriod} />} items={[
          { label: 'Drafts', note: t('Being written'), value: draftsIn.data?.total, href: '/marketing/validation?show=all', linkLabel: t('Open drafts') },
          { label: 'Waiting for review', note: t('With a reviewer'), value: approvalsIn.data?.total, href: '/marketing/approvals', linkLabel: t('Open approvals') },
          { label: 'Scheduled posts', note: t('Ready to publish'), value: pubsIn.data?.total, href: '/marketing/publications', linkLabel: t('Open scheduled posts') },
        ]} />
      </Grid>
      {members.data && members.data.some((m) => m.mfa === false && m.status === 'ACTIVE') && (
        <Text type="supporting" color="secondary">{t('Some active members have not set up two-step sign-in.')}</Text>
      )}
    </VStack>
  );
}

/* ---------- Activity ---------- */

/**
 * What changed in this organisation: 10 a page with page numbers, a search (person, action or
 * item), the days and the order (3 Dec 2026), answered by POST /activity/search, so the section
 * stays short however long the history gets.
 */
function RecentActivity() {
  const [choice, setChoice] = useState<Omit<ActivityChoice, 'search' | 'page' | 'size'>>({ from: undefined, to: undefined, order: 'newest' });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(ACTIVITY_SIZES[0]);
  const { search, setSearch, settled } = useListSearch(setPage);
  const choose = (patch: Partial<typeof choice>) => { setChoice((c) => ({ ...c, ...patch })); setPage(1); };
  const activity = useActivitySearch(activityQuery({ ...choice, search: settled, page, size }));
  const active = choice.from ? 1 : 0;
  const filtered = !!settled.trim() || active > 0;
  const clearFilters = () => { setSearch(''); choose({ from: undefined, to: undefined }); };
  return (
    <VStack gap={6}>
      <SectionTitle data-tour="recent-activity" title="Recent activity" description="What changed in this organisation." />
      <Card padding={6}>
        <VStack gap={4}>
          <ListFilters data-tour="activity-filters" active={active} onClear={filtered ? clearFilters : undefined}
            search={<TextInput label="Search activity" type="search" placeholder="Person, action or item" labelTooltip="Search the activity by the person, the action or the item that changed." value={search} onChange={setSearch} hasClear
              startIcon={<Icon name="search" />} />}>
            <DateRangeInput label="When" plain width="100%" placeholder="Any date" presets={DATE_PRESETS}
              value={rangeOf(choice.from, choice.to)} onChange={(r) => choose({ from: r?.start, to: r?.end })} />
            <Selector label="Order" plain width="100%" value={choice.order}
              options={[{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }]}
              onChange={(v) => choose({ order: v === 'oldest' ? 'oldest' : 'newest' })} />
          </ListFilters>
          <QueryState query={activity} what="recent activity">
            {(data) => {
              const rows = activityOnPage(data.items, page, size);
              if (!rows.length) {
                return filtered
                  ? <EmptyState icon="search" title="No activity matches" description="Change or clear the search and the dates."
                      action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>} />
                  : <EmptyState icon="clock" title="No activity yet" />;
              }
              return (
                <ListArea
                  pager={<ListPager page={page} pageSize={size} total={data.total} sizes={ACTIVITY_SIZES} what="changes"
                    onPage={setPage} onPageSize={(n) => { setSize(n); setPage(1); }} />}>
                  <ActivityList items={rows} />
                </ListArea>
              );
            }}
          </QueryState>
        </VStack>
      </Card>
    </VStack>
  );
}

function ActivityList({ items }: { items: readonly ActivityItem[] }) {
  const t = useT();
  return (
    <List hasDividers aria-label={t('Recent activity')}>
      {items.map((a) => (
        <ListItem key={a.id}
          label={<><Person id={a.actor} /> {a.action} {a.href ? <Link href={a.href}>{a.target}</Link> : a.target}</>}
          endContent={<Timestamp value={a.at} format="relative" type="supporting" color="secondary" />} />
      ))}
    </List>
  );
}
