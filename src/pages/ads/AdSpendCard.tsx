import { useMemo, useState, type ReactElement } from 'react';
import { PagedRows } from '@/components/ui/PagedRows';
import { DateRangeInput } from '@/components/ui/fields';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@/components/ui/Text';
import { adSpendApi, type AdCampaign, type AdSpendSummary, type SpendWindow } from '@/api/adRuns';
import { isApiError } from '@/api/errors';
import type * as S from '@/api/schemas.gen';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { DATE_PRESETS } from '@/components/ui/ListFilters';
import { Alert, EmptyState, ListArea, ListPager, ProgressBar } from '@/components/ui/Misc';
import { useToast } from '@/components/ui/Toast';
import { DEFAULT_PAGE_SIZE } from '@/lib/listState';
import { fmtDateTime } from '@/lib/utils';
import { QueryState } from '@/pages/shared/ui';
import { useT } from '@/context/LanguageContext';
import { enrolledWords, fmtDecimal } from './adRunRules';
import { useAdCampaigns, useAdSpend, useAdsMutation, useCampaignAds } from './useAdRuns';

type Metrics = S.SpendMetrics;
type ISODateString = `${number}${number}${number}${number}-${number}${number}-${number}${number}`;
const count = (n: number | null): string => (n == null ? '–' : n.toLocaleString('en-US'));
const money = (v: string | null, currency: string): string => (v == null ? '–' : fmtDecimal(v, currency));
const lastWeek = (): SpendWindow => {
  const r = DATE_PRESETS[0].getRange();
  return { from: r.start, to: r.end };
};

/**
 * Spend, results and pacing of a social set's ad account (NRC-54), for administrators. Figures are
 * from the last sync (about every hour): the card says how fresh they are, never shows a day that
 * was not synced as 0, and lists the figures that come after 15 December as not available yet.
 */
export function AdSpendCard({ setId }: { setId: string }): ReactElement {
  const [w, setW] = useState<SpendWindow>(lastWeek);
  const spend = useAdSpend(setId, w);
  const t = useT();
  return (
    <Card aria-label={t('Ad spend')} data-tour="ads-spend">
      <CardHead title="Spend and results" icon="chart" />
      <CardBody>
        <VStack gap={5}>
          <HStack gap={3} wrap="wrap" vAlign="end">
            <DateRangeInput label="Days" labelTooltip="The days the spend and results are counted for. Pick a range or one of the quick choices." width={280} presets={DATE_PRESETS}
              value={{ start: w.from as ISODateString, end: w.to as ISODateString }}
              onChange={(r) => r && setW({ from: r.start, to: r.end })} />
          </HStack>
          <QueryState query={spend} what="the ad spend">
            {(s) => <Summary setId={setId} s={s} w={w} />}
          </QueryState>
        </VStack>
      </CardBody>
    </Card>
  );
}

function Summary({ setId, s, w }: { setId: string; s: AdSpendSummary; w: SpendWindow }): ReactElement {
  const t = useT();
  const f = s.freshness;
  const failed = !!f.last_error_code;
  return (
    <VStack gap={5}>
      <Freshness setId={setId} s={s} />
      {f.status === 'STALE' && (
        <Alert tone="waiting" title={failed ? (f.last_synced_at ? t('Last sync failed, figures as of {date}', { date: fmtDateTime(f.last_synced_at) }) : t('Last sync failed')) : t('These figures are out of date')}>
          {failed ? `${f.last_error_message ?? f.last_error_code} ${t('Run the ad account check above.')}` : t('No sync has worked in the last 3 hours.')}
        </Alert>
      )}
      {f.sync_paused_reason && <Alert tone="info" title={t('No sync is running')}>{f.sync_paused_reason}</Alert>}
      {s.pacing_alerts.length > 0 && <PagedRows rows={s.pacing_alerts} what="campaigns" size={3}>{(shown) => shown.map((a) => (
        <Alert key={a.meta_campaign_id} tone="waiting" title={t(a.pacing.state === 'OVER_BUDGET' ? '{name} is over budget' : '{name} is spending ahead of budget', { name: a.name })}>
          {t('{spent} spent, {expected} expected by now.', { spent: money(a.pacing.actual_spend, s.currency), expected: money(a.pacing.expected_spend, s.currency) })}
        </Alert>
      ))}</PagedRows>}
      {s.pacing_alert_count > s.pacing_alerts.length && (
        <Text type="supporting" color="secondary">{t('{n} more campaigns are pacing ahead or over budget.', { n: s.pacing_alert_count - s.pacing_alerts.length })}</Text>
      )}
      <Grid columns={{ minWidth: 130, repeat: 'fit' }} gap={3} aria-label={t('Totals')}>
        <Total label={t('Spend')} value={money(s.totals.spend, s.currency)} />
        <Total label={t('Impressions')} value={count(s.totals.impressions)} />
        <Total label={t('Clicks')} value={count(s.totals.clicks)} />
        <Total label={t('Results')} value={count(s.totals.results)} />
        <Total label={t('Cost per result')} value={money(s.totals.cost_per_result, s.currency)} />
      </Grid>
      <MetadataList aria-label={t('Other figures')}>
        <MetadataListItem label={t('Enrolled')}>{enrolledWords(s.recruitment, t)}</MetadataListItem>
        {s.pending.map((p) => <MetadataListItem key={p.figure} label={t(pendingLabel(p.figure))}>{t('Not available yet: {message}', { message: p.message })}</MetadataListItem>)}
      </MetadataList>
      <Daily s={s} />
      <Campaigns setId={setId} w={w} currency={s.currency} />
    </VStack>
  );
}

/** One total in its own box (client review, 16 Dec 2026: option 9B). */
function Total({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <AxCard variant="muted" padding={4}>
      <VStack gap={1}>
        <Text type="supporting" color="secondary">{label}</Text>
        <Heading level={3} accessibilityLevel={4}>{value}</Heading>
      </VStack>
    </AxCard>
  );
}

const pendingLabel = (figure: string): string => figure.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

function Freshness({ setId, s }: { setId: string; s: AdSpendSummary }): ReactElement {
  const { toast } = useToast();
  const t = useT();
  const sync = useAdsMutation(adSpendApi.sync);
  const [notBefore, setNotBefore] = useState<string | null>(null);
  const f = s.freshness;
  const waiting = !!notBefore && new Date(notBefore) > new Date();
  return (
    <HStack gap={3} vAlign="center" wrap="wrap">
      <Text type="supporting" color="secondary">
        {f.last_synced_at ? t('As of {date}', { date: fmtDateTime(f.last_synced_at) }) : t('Not synced yet')}
        {!f.complete && ` · ${t('Meta may still change the last days')}`}
        {` · ${t('days in {zone}', { zone: s.window.time_zone })}`}
      </Text>
      <Button size="sm" variant="secondary" icon="refresh" loading={sync.isPending} disabled={waiting}
        tip={waiting ? t('Synced moments ago. Try again after {date}.', { date: fmtDateTime(notBefore) }) : t('Asks for a sync now. It runs within 15 minutes.')}
        onClick={() => sync.mutate([setId], {
          onSuccess: () => toast(t('Sync asked for'), 'done', t('It runs within 15 minutes. The figures update here when it is done.')),
          onError: (e) => {
            const after = isApiError(e) ? (e.details as { retry_after_at?: string } | undefined)?.retry_after_at : undefined;
            if (after) setNotBefore(after);
            toast(t('No sync now'), 'waiting', isApiError(e) ? e.message : t('Try again in a moment.'));
          },
        })}>Sync now</Button>
    </HStack>
  );
}

function Daily({ s }: { s: AdSpendSummary }): ReactElement {
  type Row = AdSpendSummary['daily'][number];
  const t = useT();
  // The bar compares the days with each other: the day that spent the most fills it.
  const most = Math.max(0, ...s.daily.map((d) => Number(d.metrics?.spend ?? 0)));
  const columns: TableColumn<Row>[] = [
    { key: 'date', header: t('Day'), width: pixel(120), renderCell: (d) => <Text type="body" hasTabularNumbers>{d.date}</Text> },
    { key: 'spend', header: t('Spend'), width: proportional(2, { minWidth: 200 }), renderCell: (d) => (
        <HStack gap={3} vAlign="center">
          <VStack width={90}><Cell m={d.metrics} v={(m) => money(m.spend, s.currency)} /></VStack>
          {most > 0 && d.metrics && <StackItem size="fill"><ProgressBar value={Number(d.metrics.spend ?? 0)} max={most} ariaLabel={t('Spend on {date}', { date: d.date })} /></StackItem>}
        </HStack>
      ) },
    { key: 'impressions', header: t('Impressions'), width: proportional(1, { minWidth: 100 }), renderCell: (d) => <Cell m={d.metrics} v={(m) => count(m.impressions)} /> },
    { key: 'clicks', header: t('Clicks'), width: proportional(1, { minWidth: 80 }), renderCell: (d) => <Cell m={d.metrics} v={(m) => count(m.clicks)} /> },
    { key: 'results', header: t('Results'), width: proportional(1, { minWidth: 80 }), renderCell: (d) => <Cell m={d.metrics} v={(m) => count(m.results)} /> },
  ];
  return <PagedRows rows={s.daily} what="days" size={10}>{(shown) => <Table<Row> data={shown} columns={columns} idKey="date" density="compact" dividers="rows" />}</PagedRows>;
}

/** A day that was not synced says so; it is never drawn as 0. */
function Cell({ m, v }: { m: Metrics | null; v: (m: Metrics) => string }): ReactElement {
  const t = useT();
  return m ? <Text type="body" hasTabularNumbers>{v(m)}</Text> : <Text type="supporting" color="secondary">{t('Not synced')}</Text>;
}

function Campaigns({ setId, w, currency }: { setId: string; w: SpendWindow; currency: string }): ReactElement {
  const t = useT();
  const [size, setSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [open, setOpen] = useState<string | null>(null);
  const q = useAdCampaigns(setId, { ...w, cursor: cursors.at(-1), limit: size });
  // The next page is read ahead, with the key it gets when opened: Next turns on only if it has rows.
  const nextCursor = q.data?.next_cursor ?? undefined;
  const ahead = useAdCampaigns(setId, { ...w, cursor: nextCursor, limit: size }, !!nextCursor);
  const hasMore = !!nextCursor && (ahead.data?.items.length ?? 0) > 0;
  const columns = useMemo<TableColumn<AdCampaign>[]>(() => [
    {
      key: 'name', header: t('Campaign'), width: proportional(3, { minWidth: 220 }),
      renderCell: (c) => (
        <VStack gap={0.5} hAlign="start">
          <Text type="body" wordBreak="break-word">{c.name}</Text>
          <Text type="supporting" color="secondary">{c.meta_campaign_id}</Text>
        </VStack>
      ),
    },
    {
      key: 'effective_status', header: t('Status'), width: proportional(1, { minWidth: 130 }),
      renderCell: (c) => (
        <HStack gap={1} wrap="wrap">
          <Badge variant={c.effective_status === 'ACTIVE' ? 'done' : c.effective_status === 'PAUSED' ? 'neutral' : 'waiting'}>{c.effective_status.replace(/_/g, ' ').toLowerCase()}</Badge>
          {c.pacing.alert && <Badge variant="waiting">{c.pacing.state === 'OVER_BUDGET' ? 'Over budget' : 'Ahead of budget'}</Badge>}
        </HStack>
      ),
    },
    {
      key: 'metrics', header: t('Spend and results'), width: proportional(2, { minWidth: 200 }),
      renderCell: (c) => (
        <VStack gap={0.5}>
          <Text type="body" hasTabularNumbers>{t('{spend} · {n} results', { spend: money(c.metrics.spend, currency), n: count(c.metrics.results) })}</Text>
          <Text type="supporting" color="secondary" hasTabularNumbers>{t('{impressions} impressions · {clicks} clicks · {total} all time', { impressions: count(c.metrics.impressions), clicks: count(c.metrics.clicks), total: money(c.lifetime_spend, currency) })}</Text>
        </VStack>
      ),
    },
    {
      key: 'ads', header: '', width: pixel(140),
      renderCell: (c) => (
        <Button size="sm" variant="secondary" onClick={() => setOpen(open === c.meta_campaign_id ? null : c.meta_campaign_id)}>
          {open === c.meta_campaign_id ? 'Hide ads' : 'Show ads'}
        </Button>
      ),
    },
  ], [currency, open, t]);
  return (
    <VStack gap={3}>
      <Text type="label">{t('Campaigns')}</Text>
      <QueryState query={q} what="the campaigns">
        {(page) => (page.items.length
          ? (
            <VStack gap={3}>
              <ListArea pager={(
                <ListPager page={cursors.length} pageSize={size} shown={page.items.length} hasMore={hasMore} what="campaigns"
                  onPage={(n) => setCursors((c) => (n > c.length ? (hasMore ? [...c, page.next_cursor ?? undefined] : c) : c.slice(0, -1)))}
                  onPageSize={(v) => { setSize(v); setCursors([undefined]); }} />
              )}>
                <Table<AdCampaign> data={page.items} columns={columns} idKey="meta_campaign_id" density="balanced" dividers="rows" />
              </ListArea>
              {open && <CampaignAds setId={setId} campaignId={open} w={w} currency={currency} />}
            </VStack>
          )
          : <EmptyState icon="chart" title="No campaigns in these days" description="Campaigns of the ad account show here after a sync." />)}
      </QueryState>
    </VStack>
  );
}

function CampaignAds({ setId, campaignId, w, currency }: { setId: string; campaignId: string; w: SpendWindow; currency: string }): ReactElement {
  const t = useT();
  const q = useCampaignAds(setId, campaignId, { ...w, limit: 100 });
  type Ad = S.AdRead;
  const columns: TableColumn<Ad>[] = [
    { key: 'name', header: t('Ad'), width: proportional(3, { minWidth: 200 }), renderCell: (a) => <Text type="body" wordBreak="break-word">{a.name}</Text> },
    {
      key: 'effective_status', header: t('Status'), width: proportional(1, { minWidth: 120 }),
      renderCell: (a) => <Badge variant={a.effective_status === 'ACTIVE' ? 'done' : a.effective_status === 'PAUSED' ? 'neutral' : 'waiting'}>{a.effective_status.replace(/_/g, ' ').toLowerCase()}</Badge>,
    },
    { key: 'metrics', header: t('Spend and results'), width: proportional(2, { minWidth: 180 }), renderCell: (a) => <Text type="body" hasTabularNumbers>{t('{spend} · {n} results · {clicks} clicks', { spend: money(a.metrics.spend, currency), n: count(a.metrics.results), clicks: count(a.metrics.clicks) })}</Text> },
  ];
  return (
    <Card aria-label={t('Ads of the campaign')}>
      <CardHead title="Ads of the campaign" icon="mega" />
      <CardBody>
        <QueryState query={q} what="the ads">
          {(page) => (page.items.length
            ? <PagedRows rows={page.items} what="ads" size={10}>{(shown) => <Table<Ad> data={shown} columns={columns} idKey="meta_ad_id" density="compact" dividers="rows" />}</PagedRows>
            : <EmptyState icon="mega" title="No ads in these days" />)}
        </QueryState>
      </CardBody>
    </Card>
  );
}
