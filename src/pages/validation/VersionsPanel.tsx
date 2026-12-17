import { useMemo, useState, type ReactElement } from 'react';
import { useInfiniteQuery, useQueries, useQuery } from '@tanstack/react-query';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Table, pixel, proportional, useTableRowExpansion, type TableColumn, type TablePlugin } from '@astryxdesign/core/Table';
import { approvalsApi } from '@/api/approvals';
import { creativesApi } from '@/api/creatives';
import { isApiError } from '@/api/errors';
import { validationsApi, type ValidationRun } from '@/api/validations';
import type { DraftSummary } from '@/api/workspace';
import { useSession } from '@/auth/AuthProvider';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Misc';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { MoreLink } from '@/components/ui/ReadMore';
import { rowOpens } from '@/components/ui/rowOpens';
import { Text } from '@/components/ui/Text';
import { useT } from '@/context/LanguageContext';
import { fmtMoment } from '@/lib/moment';
import type { Tx } from '@/pages/create/tx';
import { ReviewBadge } from '@/pages/shared/ui';
import { VersionDrawer } from './VersionDrawer';
import { PARTS, shownRows, versionRows, type PartKey, type PartState, type VersionRow } from './versionHistory';

const PART_WORD: Record<PartKey, string> = { caption: 'Caption', brief: 'Brief', image: 'Image' };
const PART_LOOK: Record<Exclude<PartState, 'NOT_ADDED'>, [BadgeVariant, string]> = {
  PASS: ['done', 'Passed'], FAIL: ['blocked', 'Failed'], NEEDS_REVIEW: ['waiting', 'Needs a person'],
  RUNNING: ['brand', 'Checking'], NOT_RUN: ['neutral', 'Not checked'],
};
/** How many versions show at first, and how many each "Show more" adds. */
const STEP = 5;
/** A reviewer's reason longer than this is cut to one line with Read more. */
const ONE_LINE = 40;

type Runs = Map<string, ValidationRun>;
/** Why a part did not pass: what each rule found, in the run's own words. */
const findingsOf = (runs: Runs, runId: string | undefined) => (runId ? runs.get(runId)?.findings ?? [] : []);

/** One line of reason under a result; Read more opens every reason of the version under its row. */
function OneLine({ text, open, onMore }: { text: string; open: boolean; onMore?: () => void }): ReactElement {
  return (
    <HStack gap={1} vAlign="center" width="100%">
      <StackItem size="fill"><Text type="supporting" color="secondary" maxLines={1} hasTruncateTooltip={false}>{text}</Text></StackItem>
      {onMore && <StackItem size="static"><MoreLink open={open} onToggle={onMore} /></StackItem>}
    </HStack>
  );
}

/** Every reason of one version, across the width of the list: what each failed part broke, then the reviewer's words. */
function Reasons({ row, runs, t }: { row: VersionRow; runs: Runs; t: Tx }): ReactElement {
  const review = row.review;
  return (
    <VStack gap={3}>
      {PARTS.flatMap((p) => findingsOf(runs, row.parts[p].runId).map((f, i) => (
        <VStack gap={0.5} key={`${p}-${i}`}>
          <Text type="body" weight="semibold">{t('{part}: rule {rule}', { part: t(PART_WORD[p]), rule: f.rule_id })}</Text>
          <Text type="body">{f.explanation}</Text>
        </VStack>
      )))}
      {review?.reason && (
        <VStack gap={0.5}>
          <Text type="body">{review.reason}</Text>
          <Text type="supporting" color="secondary">{[review.by, review.at && fmtMoment(review.at)].filter(Boolean).join(' · ')}</Text>
        </VStack>
      )}
    </VStack>
  );
}

/**
 * The versions of one post, shown under its row in the Posts list (picked 17 Dec 2026, option A2):
 * each version with what changed, the check of its caption, brief and image, and the review
 * decision, with one line of why under a result that needs it. A click on a version opens its check in the side panel.
 */
export function VersionHistory({ draft }: { draft: DraftSummary }): ReactElement {
  const t = useT();
  const tenant = useSession().context.tenant.tenant_id;
  const [all, setAll] = useState(false);
  const [limit, setLimit] = useState(STEP);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  /** The version whose check is open in the side panel. */
  const [side, setSide] = useState<number | null>(null);

  const creative = useQuery({
    queryKey: ['creative-for-validation', tenant, draft.id],
    queryFn: ({ signal }) => creativesApi.get(draft.id, signal),
    staleTime: 30_000,
  });
  const versions = useInfiniteQuery({
    queryKey: ['creative-versions', tenant, draft.id],
    queryFn: ({ pageParam, signal }) => creativesApi.versions(draft.id, { cursor: pageParam, limit: 50, signal }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    staleTime: 30_000,
  });
  // Only a reviewer or a publisher may read the decisions; for anyone else the reasons are left out.
  const decisions = useQuery({
    queryKey: ['review', tenant, 'history', 'versions', draft.id],
    queryFn: ({ signal }) => approvalsApi.history(draft.id, { limit: 50 }, signal),
    retry: false,
    staleTime: 30_000,
  });

  const rows = useMemo(() => versionRows({
    versions: versions.data?.pages.flatMap((p) => p.items) ?? [],
    runs: creative.data?.creative.validation_runs ?? [],
    decisions: decisions.data?.items ?? [],
    currentVersion: draft.version, currentReview: draft.review,
  }), [versions.data, creative.data, decisions.data, draft.version, draft.review]);
  const matching = shownRows(rows, all);
  const shown = matching.slice(0, limit);

  // The reasons of the parts that did not pass, for the versions on screen only.
  const runIds = [...new Set(shown.flatMap((r) => PARTS.flatMap((p) => r.parts[p].runId ?? [])))];
  const runQueries = useQueries({
    queries: runIds.map((id) => ({
      queryKey: ['validation', tenant, id],
      queryFn: ({ signal }: { signal: AbortSignal }) => validationsApi.get(id, signal),
      staleTime: 60_000,
    })),
  });
  const runs: Runs = new Map(runQueries.flatMap((q) => (q.data ? [[q.data.validation_run_id, q.data] as const] : [])));

  const toggle = (key: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(key)) n.add(key); return n; });
  const hasReasons = (r: VersionRow): boolean => !!r.review?.reason || PARTS.some((p) => findingsOf(runs, r.parts[p].runId).length > 0);

  const columns: TableColumn<VersionRow>[] = [
    {
      key: 'version', header: t('Version'), width: pixel(100),
      renderCell: (r) => (
        <VStack gap={0}>
          <Text type="body" weight="semibold" hasTabularNumbers>{t('Version {n}', { n: r.version })}</Text>
          {r.current && <Text type="supporting" color="secondary">{t('Current')}</Text>}
        </VStack>
      ),
    },
    { key: 'changes', header: t('What changed'), width: proportional(2, { minWidth: 130 }), renderCell: (r) => <Text type="body" maxLines={2}>{r.changes.map((c) => t(c)).join(', ')}</Text> },
    ...PARTS.map((p): TableColumn<VersionRow> => ({
      key: p, header: t(PART_WORD[p]), width: pixel(165),
      renderCell: (r) => {
        // Checks this version may have had are not sent by the API: one line across the three parts
        // (the Caption cell spans them, see historySpan), never a "Not checked" (Vishnu, PR #70; option B, 17 Dec 2026).
        if (r.history === 'unavailable') {
          return p === 'caption' ? (
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Badge variant="neutral">{t('History unavailable')}</Badge>
              <Text type="supporting" color="secondary">{t('Checks of this version are not sent yet')}</Text>
            </HStack>
          ) : null;
        }
        const part = r.parts[p];
        if (part.state === 'NOT_ADDED') return <Text type="supporting" color="secondary">{t('Not added')}</Text>;
        const [variant, word] = PART_LOOK[part.state];
        const why = findingsOf(runs, part.runId)[0]?.explanation;
        return (
          <VStack gap={0.5}>
            <HStack><Badge variant={variant}>{t(word)}</Badge></HStack>
            {why && <OneLine text={why} open={open.has(r.key)} onMore={() => toggle(r.key)} />}
          </VStack>
        );
      },
    })),
    {
      key: 'review', header: t('Review'), width: proportional(2, { minWidth: 180 }),
      renderCell: (r) => {
        const v = r.review;
        if (!v) return <Text type="supporting" color="secondary">{decisions.isError && !r.current ? t('Not shown for your role') : t('Not sent')}</Text>;
        const who = [v.by, v.at && fmtMoment(v.at)].filter(Boolean).join(' · ');
        return (
          <VStack gap={0.5}>
            <HStack><ReviewBadge value={v.state} /></HStack>
            {v.reason
              ? <OneLine text={v.reason} open={open.has(r.key)} onMore={v.reason.length > ONE_LINE || open.has(r.key) ? () => toggle(r.key) : undefined} />
              : who && <OneLine text={who} open={false} />}
          </VStack>
        );
      },
    },
    { key: 'savedAt', header: t('Saved'), width: pixel(175), renderCell: (r) => <Text type="supporting" color="secondary" hasTabularNumbers>{fmtMoment(r.savedAt)}</Text> },
  ];

  // A click on a version opens its check in the side panel.
  const openPlugin = useMemo(() => rowOpens<VersionRow>((r) => setSide(r.version)), []);
  const historySpan = useMemo(() => historySpanPlugin(), []);
  const reasonsPlugin = useTableRowExpansion<VersionRow>({
    expandedKeys: open, onToggle: toggle, getRowKey: (r) => r.key, getIsItemExpandable: hasReasons,
    getRowLabel: (r) => t('Version {n}', { n: r.version }),
    renderExpanded: (r) => <Reasons row={r} runs={runs} t={t} />,
  });

  // While the versions load: the same heading and column names, with grey bars where the rows will be.
  if (versions.isPending || creative.isPending) {
    const bars: TableColumn<{ key: string }>[] = columns.map((c) => ({ key: c.key, header: c.header, width: c.width, renderCell: () => <Skeleton style={{ height: 14, width: "70%" }} /> }));
    return (
      <VStack gap={3} paddingBlockEnd={5} data-tour="version-history" data-on-muted="" aria-busy>
        <Text type="body" weight="semibold">{t('Versions of this post')}</Text>
        <VisuallyHidden><span role="status">{t('Loading the versions')}</span></VisuallyHidden>
        <Table<{ key: string }> data={[{ key: 'a' }, { key: 'b' }]} columns={bars} idKey="key" />
      </VStack>
    );
  }
  if (versions.isError || creative.isError) {
    const e = versions.error ?? creative.error;
    return (
      <HStack gap={3} vAlign="center">
        <Text type="body">{t('The versions could not be loaded.')} {isApiError(e) ? e.message : t('Try again in a moment.')}</Text>
        <Button variant="secondary" size="sm" icon="refresh" onClick={() => { void versions.refetch(); void creative.refetch(); }}>Try again</Button>
      </HStack>
    );
  }

  const folded = rows.length - shownRows(rows, false).length;
  const more = matching.length > limit || versions.hasNextPage;
  const showMore = () => {
    setLimit((n) => n + STEP);
    if (matching.length <= limit + STEP && versions.hasNextPage) void versions.fetchNextPage();
  };
  return (
    <VStack gap={3} paddingBlockEnd={5} data-tour="version-history">
      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
        <Text type="body" weight="semibold">{t('Versions of this post')}</Text>
        {folded > 0 && (
          <SegmentedControl label={t('Which versions to show')} value={all ? 'all' : 'touched'} onChange={(v) => { setAll(v === 'all'); setLimit(STEP); }}>
            <SegmentedControlItem value="touched" label={t('Checked or reviewed')} />
            <SegmentedControlItem value="all" label={t('All {n}', { n: draft.version })} />
          </SegmentedControl>
        )}
      </HStack>
      <Table<VersionRow> data={shown} columns={columns} idKey="key" hasHover plugins={{ open: openPlugin, reasons: reasonsPlugin, historySpan }} />
      {(more || (!all && folded > 0)) && (
        <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
          <Text type="supporting" color="secondary">
            {!all && folded > 0 ? t(folded === 1 ? '1 edit without a check is hidden.' : '{n} edits without a check are hidden.', { n: folded }) : ''}
          </Text>
          {more && <Button variant="ghost" size="sm" loading={versions.isFetchingNextPage} onClick={showMore}>{t('Show {n} more versions', { n: STEP })}</Button>}
        </HStack>
      )}
      {side != null && <VersionDrawer draft={draft} version={side} historyUnavailable={rows.find((r) => r.version === side)?.history === 'unavailable'} onClose={() => setSide(null)} />}
    </VStack>
  );
}

/**
 * For a version whose checks are not sent, the Caption cell spans Caption, Brief and Image so the
 * "History unavailable" line is said once; the Brief and Image cells of that row step aside.
 */
function historySpanPlugin(): TablePlugin<VersionRow> {
  return {
    transformBodyCell: (props, column, item) => {
      if (item.history !== 'unavailable') return props;
      if (column.key === 'caption') return { ...props, htmlProps: { ...props.htmlProps, colSpan: PARTS.length } };
      if (column.key === 'brief' || column.key === 'image') return { ...props, htmlProps: { ...props.htmlProps, hidden: true } };
      return props;
    },
  };
}
