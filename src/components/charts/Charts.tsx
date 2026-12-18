import { Fragment, useEffect, useRef, useState, type ComponentType, type ReactElement, type ReactNode, type SVGProps } from 'react';
import { CAN_MOVE, useCountUp, useSeen } from '@/components/ui/CountUp';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart, PolarAngleAxis, RadialBar, RadialBarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Link } from '@astryxdesign/core/Link';
import { Table, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@/components/ui/Text';
import { ChannelLabel, platformMark, platformOf } from '@/components/ui/PlatformLogo';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Icon, type IconName } from '@/components/ui/Icon';
import { ListPager, ProgressBar, Seg } from '@/components/ui/Misc';
import { DateInput } from '@/components/ui/fields';
import { Button } from '@/components/ui/Button';
import { saveFile } from '@/lib/download';
import { csvCell } from '@/pages/usage/parts';
import { Grid } from '@astryxdesign/core/Grid';
import { useT } from '@/context/LanguageContext';
import type { Vars } from '@/i18n/translate';

/**
 * Charts on Recharts (agreed 14 Dec 2026: Astryx has no chart). One colour only: the brand blue
 * (Praneeth, 14 Dec 2026: no red, green, yellow or other hues in a chart). Several series in one bar
 * are steps of the same blue, darkest first, and always come with a legend and a table view, so no
 * meaning rests on colour. Every colour is an Astryx theme token, so light and dark follow the theme.
 */

/** Steps of the brand blue, by a series' place in the chart: darkest first. */
const BLUES = [
  'var(--color-accent)',
  'color-mix(in srgb, var(--color-accent) 60%, var(--color-background-surface))',
  'color-mix(in srgb, var(--color-accent) 36%, var(--color-background-surface))',
  'color-mix(in srgb, var(--color-accent) 18%, var(--color-background-surface))',
] as const;

/** What a series or row stands for. It names the meaning for callers; it no longer picks a colour. */
export const SERIES_COLOR = {
  good: BLUES[0], bad: BLUES[0], waiting: BLUES[0], main: BLUES[0], quiet: BLUES[0],
  cat1: BLUES[0], cat2: BLUES[0], cat3: BLUES[0], cat4: BLUES[0],
} as const;
/** Categorical tones in their fixed order. */
export const CATEGORY_TONES = ['cat1', 'cat2', 'cat3', 'cat4'] as const;
export type SeriesTone = keyof typeof SERIES_COLOR;

export interface Series { key: string; label: string; tone: SeriesTone }
/** One category (a day, a model, a state) with a number per series. */
/** `day` (YYYY-MM-DD) marks a row of a day chart: its table can then be narrowed to dates. */
export type Row = { name: string; tone?: SeriesTone; day?: string } & Record<string, number | string>;

const fmt = new Intl.NumberFormat('en-US');

type Translate = (text: string, vars?: Vars) => string;
/** The words of a chart's rows (a state, a model, a day's name) in the chosen language; a number or a date stays as it is. */
const rowsIn = (t: Translate, rows: Row[]): Row[] => rows.map((r) => ({ ...r, name: t(r.name) }));
const seriesIn = (t: Translate, series: Series[]): Series[] => series.map((s) => ({ ...s, label: t(s.label) }));

const AXIS = { fill: 'var(--color-text-secondary)', fontSize: 12 };
const GRID = 'var(--color-border-default, var(--color-background-muted))';
const TIP = {
  contentStyle: { background: 'var(--color-background-surface)', border: '1px solid var(--color-border-emphasized)', borderRadius: 8, fontSize: 12, color: 'var(--color-text-primary)' },
  labelStyle: { color: 'var(--color-text-primary)', fontWeight: 600 },
  itemStyle: { color: 'var(--color-text-primary)' },
  cursor: { fill: 'var(--color-background-muted)' },
};

/** How a mark draws itself in: about 0.7s, slowing at the end. Off until the chart is on screen. */
interface Motion { isAnimationActive: boolean; animationDuration?: number; animationEasing?: 'ease-out' }
const STILL: Motion = { isAnimationActive: false };
const MOVING: Motion = { isAnimationActive: true, animationDuration: 700, animationEasing: 'ease-out' };

/**
 * Draws a chart in when it first comes on screen (Praneeth, 14 Dec 2026): bars grow, rings fill,
 * lines draw. The chart is in the page from the start, so tests and screen readers find it; it is
 * only kept see-through until it is seen, then drawn once with motion. With reduced motion, and in
 * unit tests, it is simply there.
 */
function Grow({ children }: { children: (motion: Motion) => ReactElement }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(!CAN_MOVE);
  useEffect(() => {
    if (!CAN_MOVE || !ref.current) return;
    const watch = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setSeen(true); watch.disconnect(); } }, { threshold: 0.25 });
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, []);
  return <div ref={ref} style={{ opacity: seen ? 1 : 0 }}><Fragment key={seen ? 'seen' : 'wait'}>{children(CAN_MOVE && seen ? MOVING : STILL)}</Fragment></div>;
}

/**
 * Bars per category, stacked when there are several series. `horizontal` lays the categories
 * down the side (long names: models, rules, states); otherwise along the bottom (days).
 */
/** The height of a bar chart: from its number of rows when the bars lie down, else fixed. */
const barsHeight = (rows: Row[], horizontal?: boolean): number => (horizontal ? Math.max(160, rows.length * 44 + 60) : 260);

/**
 * A chart card's body at one height whatever it shows: the chart, its second view, "Loading" or
 * "nothing here" (Praneeth, 15 Dec 2026: picking a period must not make the card shrink and grow).
 * A view taller than the chart may still grow it.
 */
function Fixed({ height, children }: { height: number; children: ReactNode }): ReactElement {
  return <VStack minHeight={height} vAlign="center">{children}</VStack>;
}

/** A message in the middle of a chart card's body. */
function Message({ children }: { children: ReactNode }): ReactElement {
  return <HStack hAlign="center"><Text type="body" color="secondary">{children}</Text></HStack>;
}

/** The network's logo when a chart names one, drawn inside the chart or its legend; nothing for any other name. */
function Mark({ name, ...at }: { name: string } & SVGProps<SVGSVGElement>): ReactElement | null {
  const platform = platformOf(name);
  if (!platform) return null;
  const Logo = platformMark(platform) as ComponentType<SVGProps<SVGSVGElement>>;
  return <Logo width={14} height={14} color="var(--color-text-primary)" aria-hidden {...at} />;
}

/** A network's row name on the axis: its logo, then its name. */
function NetworkTick({ x = 0, y = 0, payload }: { x?: number | string; y?: number | string; payload?: { value: string } }): ReactElement {
  const name = payload?.value ?? '';
  const left = Number(x) - 90;
  return (
    <g>
      <Mark name={name} x={left} y={Number(y) - 7} />
      <text x={left + 20} y={Number(y)} dy="0.35em" {...AXIS}>{name}</text>
    </g>
  );
}

/** A chart with no figures: the same moving icon and words as an empty list (client review, 16 Dec 2026). */
function Nothing({ icon = 'chart', children }: { icon?: IconName; children: ReactNode }): ReactElement {
  return (
    <VStack gap={2} hAlign="center">
      <span data-empty-icon=""><Icon name={icon} size={24} color="secondary" /></span>
      <Text type="body" color="secondary" justify="center">{children}</Text>
    </VStack>
  );
}

export function BarsChart({ rows, series, horizontal, height }: { rows: Row[]; series: Series[]; horizontal?: boolean; height?: number }): ReactElement {
  const h = height ?? barsHeight(rows, horizontal);
  const stacked = series.length > 1;
  const networks = rows.length > 0 && rows.every((r) => platformOf(r.name));
  return (
    <Grow>{(motion) => (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={rows} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 8, right: 16, bottom: 0, left: 0 }} barCategoryGap={horizontal ? 10 : '25%'}>
        <CartesianGrid stroke={GRID} strokeDasharray="0" horizontal={!horizontal} vertical={!!horizontal} />
        {horizontal ? (
          <>
            <XAxis type="number" allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} tickFormatter={(v: number) => fmt.format(v)} />
            <YAxis type="category" dataKey="name" width={networks ? 110 : 150} tick={networks ? NetworkTick : AXIS} axisLine={false} tickLine={false} />
          </>
        ) : (
          <>
            <XAxis dataKey="name" tick={AXIS} axisLine={false} tickLine={false} minTickGap={12} />
            <YAxis allowDecimals={false} width={40} tick={AXIS} axisLine={false} tickLine={false} tickFormatter={(v: number) => fmt.format(v)} />
          </>
        )}
        <Tooltip {...TIP} formatter={(v) => fmt.format(Number(v))} />
        {stacked && <Legend iconType="circle" iconSize={8} itemSorter={null} wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
          formatter={(v: string) => <span style={{ color: 'var(--color-text-secondary)' }}><Mark name={v} style={{ verticalAlign: '-2px', marginRight: 4 }} />{v}</span>} />}
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key} name={s.label} stackId={stacked ? 'a' : undefined} fill={BLUES[i % BLUES.length]}
            stroke="var(--color-background-surface)" strokeWidth={stacked ? 1 : 0} maxBarSize={horizontal ? 22 : 36}
            radius={i === series.length - 1 ? (horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]) : 0} {...motion}>
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
    )}</Grow>
  );
}

/** The same rows as a table: the accessible view of every chart. */
type ISODate = `${number}${number}${number}${number}-${number}${number}-${number}${number}`;
const TABLE_SIZES = [5, 10] as const;

/**
 * The rows as a table, at most 10 a page (Praneeth, 14 Dec 2026). A day chart's table can be
 * narrowed to a date range, inside the dates the page loaded.
 */
function RowsTable({ rows, series, nameHeader }: { rows: Row[]; series: Series[]; nameHeader: string }): ReactElement {
  const t = useT();
  const days = rows.map((r) => r.day).filter((d): d is string => !!d).sort();
  const [from, setFrom] = useState<string | undefined>(undefined);
  const [to, setTo] = useState<string | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const lo = from ?? days[0];
  const hi = to ?? days.at(-1);
  const kept = days.length ? rows.filter((r) => !r.day || ((!lo || r.day >= lo) && (!hi || r.day <= hi))) : rows;
  const last = Math.max(1, Math.ceil(kept.length / pageSize));
  const at = Math.min(page, last);
  const shown = kept.slice((at - 1) * pageSize, at * pageSize);
  const columns: TableColumn<Row>[] = [
    { key: 'name', header: nameHeader, width: proportional(2, { minWidth: 140 }), renderCell: (r) => <ChannelLabel text={r.name} /> },
    ...series.map((s): TableColumn<Row> => ({ key: s.key, header: platformOf(s.label) ? <HStack gap={1.5} vAlign="center"><Mark name={s.label} />{s.label}</HStack> : s.label, width: proportional(1, { minWidth: 90 }), renderCell: (r) => <Text type="body" hasTabularNumbers>{fmt.format(Number(r[s.key] ?? 0))}</Text> })),
  ];
  return (
    <VStack gap={3}>
      {days.length > 1 && (
        <Grid columns={{ minWidth: 160 }} gap={3}>
          <DateInput label="From" plain value={lo as ISODate} min={days[0] as ISODate} max={hi as ISODate}
            onChange={(v) => { setFrom(v || undefined); setPage(1); }} width="100%" />
          <DateInput label="To" plain value={hi as ISODate} min={lo as ISODate} max={days.at(-1) as ISODate}
            onChange={(v) => { setTo(v || undefined); setPage(1); }} width="100%" />
        </Grid>
      )}
      {!kept.length ? <Text type="body" color="secondary">{t('No days in this range.')}</Text>
        : <Table<Row> data={shown} columns={columns} idKey="name" density="balanced" dividers="rows" />}
      {kept.length > TABLE_SIZES[0] && (
        <ListPager page={at} pageSize={pageSize} total={kept.length} sizes={TABLE_SIZES} what={days.length ? 'days' : 'rows'}
          onPage={setPage} onPageSize={(v) => { setPageSize(v); setPage(1); }} />
      )}
    </VStack>
  );
}

/** The chart's own rows as a CSV file: the same figures its table shows. Export looks the same everywhere: the download icon. */
function saveChartCsv(title: string, rows: Row[], series: Series[], nameHeader: string): void {
  const lines = [[nameHeader, ...series.map((s) => s.label)], ...rows.map((r) => [r.name, ...series.map((s) => Number(r[s.key] ?? 0))])];
  const name = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  saveFile(`${name}.csv`, new Blob([lines.map((l) => l.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv' }));
}

/** A card holding one chart, with a Chart / Table switch and an empty state. */
export function ChartCard({ title, info, rows, series, horizontal, nameHeader = 'Item', empty = 'Nothing for these dates.', tour, actions, filters, period, compact, loading, children }: {
  title: string; info?: string; rows: Row[]; series: Series[]; horizontal?: boolean; nameHeader?: string; empty?: string; tour?: string;
  /** More controls in the heading row, before the Chart / Table switch. */
  actions?: ReactNode;
  /** Controls at the top of the card, above the chart, such as the period on Home. Shown even when there is nothing to draw. */
  filters?: ReactNode;
  /** A control in the heading row between the download icon and the view switch, such as the Home period. Always shown. */
  period?: ReactNode;
  /** No chart icon before the title, so a half-width card keeps its heading on one line. */
  compact?: boolean;
  /** The figures are still on their way: "Loading" in the middle, never an empty message. */
  loading?: boolean;
  /** A line under the chart, such as "Showing 10 of 14". */
  children?: ReactNode;
  icon?: IconName;
}): ReactElement {
  const t = useT();
  const [as, setAs] = useState<'chart' | 'table'>('chart');
  const hasData = rows.some((r) => series.some((s) => Number(r[s.key] ?? 0) > 0));
  const name = t(title);
  const shownRows = rowsIn(t, rows);
  const shownSeries = seriesIn(t, series);
  const header = t(nameHeader);
  return (
    <Card data-tour={tour} aria-label={name}>
      <CardHead title={title} icon={compact ? undefined : 'chart'} info={info}>
        {actions}
        <Button variant="ghost" size="sm" icon="dl" iconOnly disabled={!hasData} aria-label={t('Download {title} as CSV', { title: name })} tip="Download these figures as a CSV file."
          onClick={() => saveChartCsv(title, shownRows, shownSeries, header)} />
        {period}
        <Seg label={t('Show {title} as', { title: name })} value={as} onChange={setAs} options={[{ id: 'chart', label: 'Chart', icon: 'pie' }, { id: 'table', label: 'Table', icon: 'menu' }]} />
      </CardHead>
      <CardBody>
        {filters}
        <Fixed height={barsHeight(rows, horizontal)}>
          {loading ? <Message>{t('Loading the figures.')}</Message> : !hasData ? <Nothing>{t(empty)}</Nothing>
            : as === 'chart' ? <BarsChart rows={shownRows} series={shownSeries} horizontal={horizontal} />
              : <RowsTable rows={shownRows} series={shownSeries} nameHeader={header} />}
        </Fixed>
        {children && <VStack gap={1}>{children}</VStack>}
      </CardBody>
    </Card>
  );
}

/** A count per state (drafts by result, posts by state): one bar each, coloured by what the state means. */
export function StateChart({ title, info, items, empty = 'Nothing to show yet.', tour, filters, period, compact }: {
  title: string; info?: string; tour?: string; empty?: string; filters?: ReactNode; period?: ReactNode; compact?: boolean;
  items: { label: string; value: number | undefined; tone: SeriesTone }[];
}): ReactElement {
  const rows: Row[] = items.map((i) => ({ name: i.label, tone: i.tone, count: i.value ?? 0 }));
  // Its own words ("Count", "State", the states) are translated by ChartCard.
  return <ChartCard title={title} info={info} rows={rows} series={[{ key: 'count', label: 'Count', tone: 'main' }]} horizontal nameHeader="State" empty={empty} tour={tour} filters={filters} period={period} compact={compact} loading={items.every((i) => i.value === undefined)} />;
}

/** One part of a whole: a count, a few words on what it is, and where to open it. */
export interface RingItem { label: string; note?: string; value: number | undefined; href?: string; linkLabel?: string }

/**
 * Parts of one whole as rings, one inside the other (Praneeth, 14 Dec 2026: Work in progress must
 * not look like the bar cards beside it). Each ring fills by its share of the total; the total sits
 * in the middle. The second view is a list, not a table: each part with its count and a link to
 * open it, so every figure is also there as text. Brand blue only, darkest for the outer ring.
 */
export function RingsCard({ title, info, items, unit = 'in all', empty = 'Nothing to show yet.', tour, filters, period, compact }: {
  title: string; info?: string; tour?: string; empty?: string; filters?: ReactNode; period?: ReactNode; items: RingItem[];
  /** No chart icon before the title, so the heading stays on one line in a half-width card. */
  compact?: boolean;
  /** The words under the total, for example "in progress". */
  unit?: string;
}): ReactElement {
  const t = useT();
  const [as, setAs] = useState<'rings' | 'list'>('rings');
  const name = t(title);
  const total = items.reduce((n, i) => n + (i.value ?? 0), 0);
  const loading = items.every((i) => i.value === undefined);
  const rows: Row[] = items.map((i) => ({ name: t(i.label), count: i.value ?? 0 }));
  const series: Series[] = [{ key: 'count', label: t('Count'), tone: 'main' }];
  const share = (v: number | undefined): string => `${Math.round(((v ?? 0) / total) * 100)}%`;
  // Recharts draws the first row innermost, so the rows go in backwards: the first item is the outer ring.
  const rings = items.map((i, n) => ({ name: t(i.label), count: i.value ?? 0, fill: BLUES[n % BLUES.length] })).reverse();
  return (
    <Card data-tour={tour} aria-label={name}>
      <CardHead title={title} icon={compact ? undefined : 'chart'} info={info}>
        <Button variant="ghost" size="sm" icon="dl" iconOnly disabled={total <= 0} aria-label={t('Download {title} as CSV', { title: name })} tip="Download these figures as a CSV file."
          onClick={() => saveChartCsv(title, rows, series, t('State'))} />
        {period}
        <Seg compact={compact} label={t('Show {title} as', { title: name })} value={as} onChange={setAs} options={[{ id: 'rings', label: 'Chart', icon: 'pie' }, { id: 'list', label: 'Table', icon: 'menu' }]} />
      </CardHead>
      <CardBody>
        {filters}
        <Fixed height={184}>{loading ? <Message>{t('Loading the figures.')}</Message> : total <= 0 ? <Nothing>{t(empty)}</Nothing> : as === 'rings' ? (
          <Grid columns={{ minWidth: 180, repeat: 'fit' }} gap={4} align="center">
            <Grow>{(motion) => (
            <ResponsiveContainer width="100%" height={184}>
              <RadialBarChart data={rings} innerRadius="46%" outerRadius="100%" startAngle={90} endAngle={-270} barSize={12} role="img" aria-label={`${fmt.format(total)} ${t(unit)}`}>
                <PolarAngleAxis type="number" domain={[0, total]} tick={false} axisLine={false} />
                <RadialBar dataKey="count" background={{ fill: 'var(--color-background-muted)' }} cornerRadius={6} {...motion} />
                <Tooltip {...TIP} cursor={false} labelFormatter={() => ''} formatter={(v, _n, item) => [fmt.format(Number(v)), String((item.payload as { name?: string }).name ?? '')]} />
                <text x="50%" y="48%" textAnchor="middle" dominantBaseline="central" fill="var(--color-text-primary)" fontSize={22} fontWeight={600}>{fmt.format(total)}</text>
                <text x="50%" y="48%" dy={18} textAnchor="middle" dominantBaseline="central" fill="var(--color-text-secondary)" fontSize={11}>{t(unit)}</text>
              </RadialBarChart>
            </ResponsiveContainer>
            )}</Grow>
            <VStack gap={2}>
              {items.map((i, n) => (
                <VStack key={i.label} gap={2}>
                  {n > 0 && <Divider />}
                  <HStack gap={2} vAlign="center">
                    <svg width={10} height={10} aria-hidden="true"><rect width={10} height={10} rx={3} fill={BLUES[n % BLUES.length]} /></svg>
                    <StackItem size="fill"><Text type="body">{t(i.label)}</Text></StackItem>
                    <Text type="body" weight="semibold" hasTabularNumbers>{fmt.format(i.value ?? 0)}</Text>
                    <Text type="supporting" color="secondary" hasTabularNumbers>{share(i.value)}</Text>
                  </HStack>
                </VStack>
              ))}
            </VStack>
          </Grid>
        ) : (
          <VStack gap={3}>
            {items.map((i, n) => (
              <VStack key={i.label} gap={3}>
                {n > 0 && <Divider />}
                <HStack gap={3} vAlign="center">
                  <StackItem size="fill">
                    <VStack gap={0}>
                      <Text type="body" weight="semibold">{t(i.label)}</Text>
                      {i.note && <Text type="supporting" color="secondary">{t(i.note)}</Text>}
                    </VStack>
                  </StackItem>
                  <Text type="body" weight="semibold" hasTabularNumbers>{fmt.format(i.value ?? 0)}</Text>
                  {i.href && <Link href={i.href} hasUnderline type="supporting">{i.linkLabel ? t(i.linkLabel) : t('Open {what}', { what: t(i.label).toLowerCase() })}</Link>}
                </HStack>
              </VStack>
            ))}
          </VStack>
        )}</Fixed>
      </CardBody>
    </Card>
  );
}

/**
 * Soft colours for the five check results of "Your drafts by check result", and only there
 * (Praneeth, 14 Dec 2026: five results read better in five colours; every other chart stays brand
 * blue). Checked for colour-blind separation on the light and the dark surface; amber is under 3:1
 * on white, so each line also has its name and number in the legend and in the Tiles view.
 */
export const RESULT_COLORS = ['#4F7FD1', '#D08A2E', '#2A9D8F', '#8B6FC9', '#C9577A'] as const;

/** One line of a CurvesCard: its key in the day rows, its name, and its total over everything. */
export interface Curve { key: string; label: string; total: number | undefined }

/**
 * One smooth line per result across some days. Pointing at a line, or at its name under the chart,
 * shows that line alone and dims the others; clicking a name keeps it that way until clicked again.
 * The second view is tiles: each result with its total and share.
 */
export function CurvesCard({ title, info, curves, days, empty = 'Nothing to show yet.', tour, filters, period }: {
  title: string; info?: string; tour?: string; empty?: string; filters?: ReactNode; period?: ReactNode; curves: Curve[];
  /** One row per point in time (`name` is its label, a day or a week) with a number per curve key. Undefined while loading. */
  days: Row[] | undefined;
}): ReactElement {
  const t = useT();
  const [as, setAs] = useState<'curves' | 'tiles'>('curves');
  const name = t(title);
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const active = hover ?? pinned;
  const total = curves.reduce((n, c) => n + (c.total ?? 0), 0);
  const loading = curves.every((c) => c.total === undefined);
  const series: Series[] = curves.map((c) => ({ key: c.key, label: t(c.label), tone: 'main' }));
  const color = (key: string): string => RESULT_COLORS[Math.max(0, curves.findIndex((c) => c.key === key)) % RESULT_COLORS.length];
  const keyOf = (o: { dataKey?: unknown }): string | null => (typeof o.dataKey === 'string' ? o.dataKey : null);
  return (
    <Card data-tour={tour} aria-label={name}>
      <CardHead title={title} icon="chart" info={info}>
        <Button variant="ghost" size="sm" icon="dl" iconOnly disabled={total <= 0 || !days} aria-label={t('Download {title} as CSV', { title: name })} tip="Download these figures as a CSV file."
          onClick={() => { if (days) saveChartCsv(title, days, series, t('From')); }} />
        {period}
        <Seg label={t('Show {title} as', { title: name })} value={as} onChange={setAs} options={[{ id: 'curves', label: 'Curves', icon: 'chart' }, { id: 'tiles', label: 'Tiles', icon: 'columns' }]} />
      </CardHead>
      <CardBody>
        {filters}
        {/* Tiles keep their own height (15 Dec 2026); only the curves hold one height. */}
        <Fixed height={as === 'tiles' ? 0 : 280}>{loading ? <Message>{t('Loading the figures.')}</Message> : total <= 0 ? <Nothing>{t(empty)}</Nothing> : as === 'tiles' ? (
          <Grid columns={{ minWidth: 170 }} gap={3}>
            {curves.map((c) => (
              <AxCard key={c.key} variant="muted" padding={3}>
                <VStack gap={0.5}>
                  <HStack gap={1.5} vAlign="center">
                    <svg width={10} height={10} aria-hidden="true"><rect width={10} height={10} rx={3} fill={color(c.key)} /></svg>
                    <Text type="supporting" color="secondary">{t(c.label)}</Text>
                  </HStack>
                  <Text type="large" weight="semibold" hasTabularNumbers>{fmt.format(c.total ?? 0)}</Text>
                  <Text type="supporting" color="secondary" hasTabularNumbers>{`${Math.round(((c.total ?? 0) / total) * 100)}%`}</Text>
                </VStack>
              </AxCard>
            ))}
          </Grid>
        ) : !days ? <Message>{t('Loading the figures.')}</Message> : (
          <Grow>{(motion) => (
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={days} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={GRID} strokeDasharray="0" vertical={false} />
              <XAxis dataKey="name" tick={AXIS} axisLine={false} tickLine={false} minTickGap={12} />
              <YAxis allowDecimals={false} width={40} tick={AXIS} axisLine={false} tickLine={false} tickFormatter={(v: number) => fmt.format(v)} />
              <Tooltip {...TIP} cursor={{ stroke: GRID }} formatter={(v) => fmt.format(Number(v))} />
              <Legend iconType="circle" iconSize={8} itemSorter={null} wrapperStyle={{ fontSize: 12, lineHeight: '24px', paddingTop: 20, cursor: 'pointer' }}
                onMouseEnter={(o) => setHover(keyOf(o))} onMouseLeave={() => setHover(null)}
                onClick={(o) => { const k = keyOf(o); setPinned((p) => (p === k ? null : k)); }}
                formatter={(v: string, entry) => {
                  const k = keyOf(entry);
                  const c = curves.find((x) => x.key === k);
                  // Room between the five results, so each name and its number read as one (client review, 16 Dec 2026).
                  return <span style={{ color: 'var(--color-text-primary)', marginLeft: 4, marginRight: 20, opacity: active && active !== k ? 0.4 : 1, fontWeight: pinned === k ? 600 : 400 }}>{`${t(v)} ${fmt.format(c?.total ?? 0)}`}</span>;
                }} />
              {curves.map((c) => (
                <Line key={c.key} type="monotone" dataKey={c.key} name={t(c.label)} stroke={color(c.key)} dot={days.length === 1 ? { r: 4 } : false} activeDot={{ r: 4 }} {...motion}
                  strokeWidth={active === c.key ? 3 : 2} strokeOpacity={active && active !== c.key ? 0.15 : 1}
                  onMouseEnter={() => setHover(c.key)} onMouseLeave={() => setHover(null)} />
              ))}
            </LineChart>
          </ResponsiveContainer>
          )}</Grow>
        )}</Fixed>
      </CardBody>
    </Card>
  );
}

/** A count with its name; `todo` and `href` say what to do about it and where (the To do view of a StripCard). */
export interface Part { label: string; value: number | undefined; todo?: string; note?: string; href?: string; linkLabel?: string }

const swatch = (n: number): ReactElement => <svg width={10} height={10} aria-hidden="true"><rect width={10} height={10} rx={3} fill={BLUES[n % BLUES.length]} /></svg>;
const pct = (v: number | undefined, total: number): number => (total > 0 ? Math.round(((v ?? 0) / total) * 100) : 0);

/** A share line that fills from empty to its value when it first comes on screen (Praneeth, 14 Dec 2026; client review, 16 Dec 2026). */
function ShareLine({ value, label }: { value: number; label: string }): ReactElement {
  const [ref, seen] = useSeen<HTMLDivElement>();
  return <VStack ref={ref}><ProgressBar value={useCountUp(value, seen)} ariaLabel={label} /></VStack>;
}

/**
 * One thin line per state with its count and its share of the whole; that is the first view,
 * Share (Praneeth, 14 Dec 2026: "Rulebook versions by state"). The second view, Columns, is
 * upright bars in steps of the brand blue with the count on top.
 */
export function ColumnsCard({ title, info, items, empty = 'Nothing to show yet.', tour }: {
  title: string; info?: string; tour?: string; empty?: string; items: Part[];
}): ReactElement {
  const t = useT();
  const [as, setAs] = useState<'share' | 'columns'>('share');
  const name = t(title);
  const total = items.reduce((n, i) => n + (i.value ?? 0), 0);
  const loading = items.every((i) => i.value === undefined);
  const rows: Row[] = items.map((i) => ({ name: t(i.label), count: i.value ?? 0 }));
  const series: Series[] = [{ key: 'count', label: t('Count'), tone: 'main' }];
  return (
    <Card data-tour={tour} aria-label={name}>
      <CardHead title={title} icon="chart" info={info}>
        <Button variant="ghost" size="sm" icon="dl" iconOnly disabled={total <= 0} aria-label={t('Download {title} as CSV', { title: name })} tip="Download these figures as a CSV file."
          onClick={() => saveChartCsv(title, rows, series, t('State'))} />
        <Seg label={t('Show {title} as', { title: name })} value={as} onChange={setAs} options={[{ id: 'share', label: 'Share', icon: 'menu' }, { id: 'columns', label: 'Columns', icon: 'chart' }]} />
      </CardHead>
      <CardBody>
        <Fixed height={200}>{loading ? <Message>{t('Loading the figures.')}</Message> : total <= 0 ? <Nothing>{t(empty)}</Nothing> : as === 'columns' ? (
          <Grow>{(motion) => (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={rows} margin={{ top: 24, right: 16, bottom: 0, left: 16 }} barCategoryGap="30%">
                <XAxis dataKey="name" tick={AXIS} axisLine={{ stroke: GRID }} tickLine={false} interval={0} />
                <YAxis hide allowDecimals={false} domain={[0, 'dataMax']} />
                <Tooltip {...TIP} formatter={(v) => fmt.format(Number(v))} />
                <Bar dataKey="count" name={t('Count')} maxBarSize={64} radius={[5, 5, 0, 0]} minPointSize={3} {...motion}>
                  {rows.map((r, n) => <Cell key={r.name} fill={BLUES[n % BLUES.length]} />)}
                  <LabelList dataKey="count" position="top" fill="var(--color-text-primary)" fontSize={13} fontWeight={600} formatter={(v) => fmt.format(Number(v))} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}</Grow>
        ) : (
          <VStack gap={3}>
            {items.map((i, n) => (
              <HStack key={i.label} gap={3} vAlign="center">
                <StackItem size="static"><HStack gap={2} vAlign="center" width={170}>{swatch(n)}<Text type="body">{t(i.label)}</Text></HStack></StackItem>
                <StackItem size="fill"><ShareLine value={pct(i.value, total)} label={t('{label}: share of all', { label: t(i.label) })} /></StackItem>
                <Text type="body" weight="semibold" hasTabularNumbers>{fmt.format(i.value ?? 0)}</Text>
                <Text type="supporting" color="secondary" hasTabularNumbers>{`${pct(i.value, total)}%`}</Text>
              </HStack>
            ))}
          </VStack>
        )}</Fixed>
      </CardBody>
    </Card>
  );
}

/**
 * One long strip cut into parts, in steps of the brand blue, with the total above it (Praneeth,
 * 14 Dec 2026: "Posts by state"). The second view, To do, turns each part into a job with a link.
 */
export function StripCard({ title, info, items, unit, empty = 'Nothing to show yet.', tour, filters, period }: {
  title: string; info?: string; tour?: string; empty?: string; filters?: ReactNode; period?: ReactNode; items: Part[];
  /** The word after the total, for example "posts". */
  unit: string;
}): ReactElement {
  const t = useT();
  const [as, setAs] = useState<'strip' | 'todo'>('strip');
  const name = t(title);
  const total = items.reduce((n, i) => n + (i.value ?? 0), 0);
  const loading = items.every((i) => i.value === undefined);
  const rows: Row[] = items.map((i) => ({ name: t(i.label), count: i.value ?? 0 }));
  const series: Series[] = [{ key: 'count', label: t('Count'), tone: 'main' }];
  const one: Row[] = [{ name, ...Object.fromEntries(items.map((i, n) => [`p${n}`, i.value ?? 0])) }];
  const drawn = items.map((i, n) => ({ ...i, n })).filter((i) => (i.value ?? 0) > 0);
  const jobs = items.filter((i) => (i.value ?? 0) > 0 && i.todo);
  return (
    <Card data-tour={tour} aria-label={name}>
      <CardHead title={title} icon="chart" info={info}>
        <Button variant="ghost" size="sm" icon="dl" iconOnly disabled={total <= 0} aria-label={t('Download {title} as CSV', { title: name })} tip="Download these figures as a CSV file."
          onClick={() => saveChartCsv(title, rows, series, t('State'))} />
        {period}
        <Seg label={t('Show {title} as', { title: name })} value={as} onChange={setAs} options={[{ id: 'strip', label: 'Strip', icon: 'chart' }, { id: 'todo', label: 'To do', icon: 'menu' }]} />
      </CardHead>
      <CardBody>
        {filters}
        <Fixed height={150}>{loading ? <Message>{t('Loading the figures.')}</Message> : total <= 0 ? <Nothing>{t(empty)}</Nothing> : as === 'strip' ? (
          <VStack gap={3}>
            <HStack gap={1.5} vAlign="end">
              <Text type="large" weight="semibold" hasTabularNumbers>{fmt.format(total)}</Text>
              <Text type="supporting" color="secondary">{t(unit)}</Text>
            </HStack>
            <Grow>{(motion) => (
              <ResponsiveContainer width="100%" height={30}>
                <BarChart data={one} layout="vertical" margin={{ top: 0, right: 0, bottom: 0, left: 0 }} barCategoryGap={0}>
                  <XAxis type="number" hide domain={[0, total]} />
                  <YAxis type="category" dataKey="name" hide />
                  {drawn.map((i, at) => (
                    <Bar key={i.label} dataKey={`p${i.n}`} name={t(i.label)} stackId="a" fill={BLUES[i.n % BLUES.length]} stroke="var(--color-background-surface)" strokeWidth={2}
                      radius={[at === 0 ? 8 : 0, at === drawn.length - 1 ? 8 : 0, at === drawn.length - 1 ? 8 : 0, at === 0 ? 8 : 0]} {...motion} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            )}</Grow>
            <HStack gap={4} wrap="wrap">
              {items.map((i, n) => (
                <HStack key={i.label} gap={1.5} vAlign="center">
                  {swatch(n)}
                  <Text type="supporting" color="secondary">{t(i.label)}</Text>
                  <Text type="supporting" weight="semibold" hasTabularNumbers>{fmt.format(i.value ?? 0)}</Text>
                </HStack>
              ))}
            </HStack>
          </VStack>
        ) : jobs.length ? (
          <VStack gap={3}>
            {jobs.map((i, n) => (
              <VStack key={i.label} gap={3}>
                {n > 0 && <Divider />}
                <HStack gap={3} vAlign="center">
                  <StackItem size="fill">
                    <VStack gap={0}>
                      <Text type="body" weight="semibold">{`${fmt.format(i.value ?? 0)} ${t(i.todo ?? '')}`}</Text>
                      {i.note && <Text type="supporting" color="secondary">{t(i.note)}</Text>}
                    </VStack>
                  </StackItem>
                  {i.href && <Link href={i.href} hasUnderline type="supporting">{t(i.linkLabel ?? 'Open them')}</Link>}
                </HStack>
              </VStack>
            ))}
          </VStack>
        ) : <Nothing icon="check">{t('Nothing to do.')}</Nothing>}</Fixed>
      </CardBody>
    </Card>
  );
}
