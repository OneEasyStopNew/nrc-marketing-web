import { reviewHref } from '@/pages/approvals/queueList';
import { useState, type ReactNode, type ReactElement } from 'react';
import { countOf } from '@/lib/utils';

import { PlatformLogo } from '@/components/ui/PlatformLogo';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { DateRangeInput } from '@astryxdesign/core/DateRangeInput';
import { Selector } from '@/components/ui/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Icon } from '@/components/ui/Icon';
import { DATE_PRESETS, ListFilters, rangeOf, useListSearch } from '@/components/ui/ListFilters';
import { ListPager } from '@/components/ui/Misc';
import { rowsOnPage, TEN_A_PAGE } from '@/lib/tenAPage';
import { activityQuery, type ActivityChoice } from './activityList';
import { useAuth, useSession } from '@/auth/AuthProvider';
import type { ActivityItem, ApprovalQuery, ApprovalRequest, DraftSummary, Publication, SocialAccount } from '@/api/workspace';
import { Button } from '@/components/ui/Button';
import { TERMS } from '@/config/help';
import { EmptyState, PageHeader } from '@/components/ui/Misc';
import { ROLE_LABELS } from '@/components/layout/AppLayout';
import { useT } from '@/context/LanguageContext';
import type { Vars } from '@/i18n/translate';

type T = (text: string, vars?: Vars) => string;
import type { BundleState } from '@/api/policyAdmin';
import { RULEBOOKS_PATH, rulebookHref } from '@/pages/rules/admin/paths';
import { useCanReadRulebooks, useRulebookPage } from '@/pages/rules/admin/useRulebooks';
import {
  useAccounts, useActivitySearch, useApprovalSearch, useDraftSearch, useMembers, usePublicationSearch,
} from './shared/queries';
import {
  AccountBadge, InDevelopment, PublicationBadge, QueryState, ReviewBadge, SectionTitle, StatCard, ValidationBadge, useInDevelopment,
} from './shared/ui';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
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
    <VStack gap={10}>
      <section aria-label={t('Welcome')} data-tour="welcome">
        <PageHeader title={t('Welcome, {name}', { name: first })}
          description={t('{roles} in {organisation}.', { roles: roles.map((r) => t(ROLE_LABELS[r])).join(', ') || t('No role'), organisation: context.tenant.name })} />
      </section>

      {/* The role dashboards and the activity feed are in no ticket yet (config/inDevelopment.ts). */}
      {dashboardsInDev && roles.length > 0 && (
        <VStack data-tour="in-development">
          <InDevelopment feature="Your dashboard" description="An overview of your work and recent activity is being built and will be available soon. Use the menu to open each section." />
        </VStack>
      )}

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

/** A card with a heading row and its content, as in the Astryx dashboard templates. */
function Panel({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const t = useT();
  return (
    <Card padding={6}>
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={3}>{t(title)}</Heading>
          {hint && <Text type="supporting" color="secondary">{t(hint)}</Text>}
        </VStack>
        {children}
      </VStack>
    </Card>
  );
}

const Tiles = ({ children }: { children: ReactNode }) => <Grid columns={{ minWidth: 220, repeat: 'fit' }} gap={3}>{children}</Grid>;

/* ---------- Creator ---------- */

function CreatorDashboard() {
  const { me } = useSession();
  // Three small questions to the server instead of the whole draft list: the newest page with its counts,
  // the drafts with changes requested (to add to the failed ones), and the drafts waiting for review.
  const mine = { created_by: me.user_id, sort: 'updated_at', direction: 'desc', ...FIRST } as const;
  const drafts = useDraftSearch(mine);
  const changes = useDraftSearch({ ...mine, review: ['CHANGES_REQUESTED'] });
  const waiting = useDraftSearch({ ...mine, review: ['PENDING'] });
  const c = drafts.data?.counts;
  // Failed checks, plus changes requested on a draft whose check did not fail (so none is counted twice).
  const t = useT();
  const needFixes = c && changes.data ? (c.FAIL ?? 0) + changes.data.total - (changes.data.counts.FAIL ?? 0) : undefined;
  return (
    <VStack gap={6}>
      <SectionTitle data-tour="your-drafts" title="Your drafts" description="Briefs you are writing, and where each one stands."
        actions={<Button variant="primary" icon="plus" href="/marketing/create">Create post</Button>} />
      <QueryState query={asList(drafts)} what="your drafts">
        {(rows) => (
          <>
            <Tiles>
              <StatCard label="Drafts in progress" value={loaded(drafts.data?.total)} note="Saved briefs you created" />
              <StatCard label="Need fixes" value={loaded(needFixes)} note="Failed checks or changes requested" />
              <StatCard label="Not validated or out of date" value={loaded(c && (c.NOT_RUN ?? 0) + (c.STALE ?? 0))} note="Validate the current version"
                info={TERMS.home.notValidated.meaning} />
              <StatCard label="Waiting for review" value={loaded(waiting.data?.total)} note="Submitted to a reviewer" />
            </Tiles>
            <Panel title="Continue where you left off">
              {rows.length
                ? (
                  <VStack gap={3}>
                    <Table<DraftSummary> data={rows.slice(0, 6)} columns={draftColumns(t)} idKey="id" density="balanced" dividers="rows" hasHover />
                    <ViewAll shown={Math.min(6, rows.length)} total={drafts.data?.total ?? 0} what="drafts" href="/marketing/validation?show=all" />
                  </VStack>
                )
                : (
                  <EmptyState icon="edit" title="No drafts yet" description="Write your first brief for a recruiting study."
                    action={<Button variant="primary" href="/marketing/create">Create post</Button>} />
                )}
            </Panel>
          </>
        )}
      </QueryState>
    </VStack>
  );
}

const draftColumns = (t: T): TableColumn<DraftSummary>[] => [
  {
    key: 'prompt_preview', header: t('Brief'), width: proportional(3, { minWidth: 240 }),
    renderCell: (d) => (
      <VStack gap={0.5}>
        <Link href={`/marketing/create/${encodeURIComponent(d.id)}`}>{d.prompt_preview}</Link>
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
  const { now, weekAgo } = useOpenedAt();
  const { context } = useSession();
  // Small questions to the server instead of the whole queue: each answer is one page and a total.
  const base = { sort: 'due_at', direction: 'asc', ...FIRST } as const;
  const forMe = useApprovalSearch({ ...base, ...waitingForMe(context.acts_alone) });
  const overdue = useApprovalSearch({ ...base, state: ['PENDING'], due_before: now });
  const all = useApprovalSearch(base);
  const decided = useApprovalSearch({ ...base, state: ['APPROVED', 'CHANGES_REQUESTED', 'REJECTED'], decided_from: weekAgo });
  const t = useT();
  return (
    <VStack gap={6}>
      <SectionTitle data-tour="review-queue" title="Review queue" description="Posts waiting for your decision. Only a version that passed its checks can be approved."
        actions={<Button variant="secondary" href="/marketing/approvals" tip="Open every post waiting for a decision">Open the queue</Button>} />
      <QueryState query={asList(forMe)} what="the review queue">
        {(rows) => (
          <>
            <Tiles>
              <StatCard label="Waiting for you" value={loaded(forMe.data?.total)} note="Excludes your own submissions" />
              <StatCard label="Past due" value={loaded(overdue.data?.total)} note="Due date has passed" />
              <StatCard label="Out of date" value={loaded(all.data && (all.data.counts.STALE ?? 0))} note="Draft changed after submitting"
                info={TERMS.home.outOfDate.meaning} />
              <StatCard label="Decided this week" value={loaded(decided.data?.total)} />
            </Tiles>
            <Panel title="Next to review">
              {rows.length
                ? (
                  <VStack gap={3}>
                    <Table<ApprovalRequest> data={rows.slice(0, 5)} columns={approvalColumns(t)} idKey="approval_id" density="balanced" dividers="rows" hasHover />
                    <ViewAll shown={Math.min(5, rows.length)} total={forMe.data?.total ?? 0} what="requests" href="/marketing/approvals" />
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
        <Link href={reviewHref(a.creative_id)}>{a.creative_id} · {t('version {n}', { n: a.creative_version })}</Link>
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
              <StatCard label="Active rulebook" info={TERMS.home.activeRulebook.meaning} value={active ? t('Version {n}', { n: active.version }) : t('None')}
                note={active ? t(countOf(active.rule_count, 'rule', 'rules').replace(/^[\d,]+/, '{n}'), { n: active.rule_count.toLocaleString() }) : 'Validation cannot pass anything until one is activated'} />
              <StatCard label="Waiting for review" value={count('REVIEW')} note="The policy owner approves or rejects" />
              <StatCard label="Ready to activate" value={count('READY')} note="Approved and built, not in use yet" />
              <StatCard label="Drafts" value={count('DRAFT')} note="Being written" />
            </Tiles>
            <Panel title="Waiting for someone">
              {waiting.length ? (
                <List hasDividers>
                  {waiting.map((b) => (
                    <ListItem key={b.id} label={t('Version {n}', { n: b.version })} description={b.name} href={rulebookHref(b.id)}
                      endContent={<Text type="supporting" color="secondary">{t(b.lifecycle_state === 'REVIEW' ? 'Waiting for review' : 'Ready to activate')}</Text>} />
                  ))}
                </List>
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
  const accounts = useAccounts();
  const accountsNeedingWork = (accounts.data ?? []).filter((a) => !['CONNECTED', 'TEST_ONLY'].includes(a.state));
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
                <StatCard label="Scheduled" value={loaded(upcoming.data?.total)} />
                <StatCard label="Need attention" value={loaded(upcoming.data && (upcoming.data.counts.attention ?? 0))} note="Failed, partial or not confirmed" />
                <StatCard label="Published, last 7 days" value={loaded(published.data?.total)} />
                <StatCard label="Accounts to fix" value={accounts.isSuccess ? accountsNeedingWork.length : '—'} note="Expired or missing permission"
                  info={TERMS.home.accountsToFix.meaning} />
              </Tiles>
              <Grid columns={{ minWidth: 340, repeat: 'fit' }} gap={3}>
                <Panel title="Coming up">
                  {soon.length
                    ? <VStack gap={3}><PublicationList rows={soon.slice(0, 5)} /><ViewAll shown={Math.min(5, soon.length)} total={upcoming.data?.total ?? 0} what="scheduled posts" href="/marketing/publications/planner" /></VStack>
                    : <EmptyState icon="cal" title="Nothing scheduled" />}
                </Panel>
                <Panel title="Needs attention">
                  {fix.length
                    ? <VStack gap={3}><PublicationList rows={fix.slice(0, 5)} /><ViewAll shown={Math.min(5, fix.length)} total={attention.data?.total ?? 0} what="posts" href="/marketing/publications/planner?view=attention" /></VStack>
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

/** Under a short preview: how many of how many are shown, and a link to the whole list. */
function ViewAll({ shown, total, what, href }: { shown: number; total: number; what: string; href: string }) {
  const t = useT();
  return (
    <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
      <Text type="supporting" color="secondary" hasTabularNumbers>{t('{shown} of {total} {what}', { shown, total: total.toLocaleString(), what: t(what) })}</Text>
      {total > shown && <Link href={href}>{t('View all {total}', { total: total.toLocaleString() })}</Link>}
    </HStack>
  );
}

function PublicationList({ rows }: { rows: Publication[] }) {
  const t = useT();
  return (
    <List hasDividers>
      {rows.map((p) => (
        <ListItem key={p.publication_id}
          label={`${p.creative_id} · v${p.creative_version}`}
          startContent={<HStack gap={1}>{[...new Set(p.channels.map((c) => c.channel))].map((ch) => <PlatformLogo key={ch} platform={ch} size={16} />)}</HStack>}
          description={`${p.channels.map((c) => c.account_name).join(', ')} · ${p.publish_at ? `${p.publish_at.replace('T', ' ')} ${p.timezone}` : t('As soon as possible')}`}
          endContent={<PublicationBadge value={p.state} />} />
      ))}
    </List>
  );
}

function AccountWarnings({ rows }: { rows: SocialAccount[] }) {
  const t = useT();
  return (
    <Panel title="Accounts that cannot publish">
      <List hasDividers>
        {rows.map((a) => (
          <ListItem key={a.account_id} label={a.name} description={a.state_reason} startContent={<PlatformLogo platform={a.channel} />}
            endContent={(
              <HStack gap={3} vAlign="center">
                <AccountBadge value={a.state} />
                <Button size="sm" variant="secondary" href="/marketing/integrations" aria-label={t('Fix {name}', { name: a.name })} tip={t('Open Connected accounts to fix {name}', { name: a.name })}>Fix</Button>
              </HStack>
            )} />
        ))}
      </List>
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
  /** A count once the list has loaded; a dash until then (never a made-up zero). */
  const count = <R,>(rows: R[] | undefined, p: (x: R) => boolean = () => true) => (rows ? rows.filter(p).length : '—');
  const t = useT();
  return (
    <VStack gap={6}>
      <SectionTitle data-tour="org-overview" title="Organisation overview" description="People, work in progress and publishing across this organisation."
        actions={<Button variant="secondary" href="/marketing/team">Manage team</Button>} />
      <Tiles>
        <StatCard label="Active members" value={count(members.data, (m) => m.status === 'ACTIVE')} note={members.data ? t('{n} invited', { n: members.data.filter((m) => m.status === 'INVITED').length }) : undefined} />
        <StatCard label="Drafts" value={loaded(drafts.data?.total)} />
        <StatCard label="Waiting for review" value={loaded(approvals.data?.total)} />
        <StatCard label="Scheduled posts" value={loaded(pubs.data?.total)} />
      </Tiles>
      {members.data && members.data.some((m) => !m.mfa && m.status === 'ACTIVE') && (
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
  const [choice, setChoice] = useState<Omit<ActivityChoice, 'search' | 'page'>>({ from: undefined, to: undefined, order: 'newest' });
  const [page, setPage] = useState(1);
  const { search, setSearch, settled } = useListSearch(setPage);
  const choose = (patch: Partial<typeof choice>) => { setChoice((c) => ({ ...c, ...patch })); setPage(1); };
  const activity = useActivitySearch(activityQuery({ ...choice, search: settled, page }));
  const active = choice.from ? 1 : 0;
  const filtered = !!settled.trim() || active > 0;
  const clearFilters = () => { setSearch(''); choose({ from: undefined, to: undefined }); };
  const t = useT();
  return (
    <VStack gap={6}>
      <SectionTitle data-tour="recent-activity" title="Recent activity" description="What changed in this organisation." />
      <Card padding={6}>
        <VStack gap={4}>
          <ListFilters data-tour="activity-filters" active={active} onClear={filtered ? clearFilters : undefined}
            search={<TextInput label={t('Search activity')} type="search" placeholder={t('Person, action or item')} value={search} onChange={setSearch} hasClear
              startIcon={<Icon name="search" />} />}>
            <DateRangeInput label={t('When')} width="100%" placeholder={t('Any date')} presets={DATE_PRESETS}
              value={rangeOf(choice.from, choice.to)} onChange={(r) => choose({ from: r?.start, to: r?.end })} />
            <Selector label={t('Order')} width="100%" value={choice.order}
              options={[{ value: 'newest', label: t('Newest first') }, { value: 'oldest', label: t('Oldest first') }]}
              onChange={(v) => choose({ order: v === 'oldest' ? 'oldest' : 'newest' })} />
          </ListFilters>
          <QueryState query={activity} what="recent activity">
            {(data) => {
              const rows = rowsOnPage(data.items, page);
              if (!rows.length) {
                return filtered
                  ? <EmptyState icon="search" title="No activity matches" description="Change or clear the search and the dates."
                      action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>} />
                  : <EmptyState icon="clock" title="No activity yet" />;
              }
              return (
                <VStack gap={3}>
                  <ActivityList items={rows} />
                  <ListPager page={page} pageSize={TEN_A_PAGE} total={data.total} sizes={[TEN_A_PAGE]} what="changes"
                    onPage={setPage} onPageSize={() => setPage(1)} />
                </VStack>
              );
            }}
          </QueryState>
        </VStack>
      </Card>
    </VStack>
  );
}

function ActivityList({ items }: { items: ActivityItem[] }) {
  const t = useT();
  return (
    <List hasDividers aria-label={t('Recent activity')}>
      {items.map((a) => (
        <ListItem key={a.id}
          label={<>{a.actor} {a.action} {a.href ? <Link href={a.href}>{a.target}</Link> : a.target}</>}
          endContent={<Timestamp value={a.at} format="relative" type="supporting" color="secondary" />} />
      ))}
    </List>
  );
}
