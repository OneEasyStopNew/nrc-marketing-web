import { useEffect, useState, type ReactElement } from 'react';
import { useQuery } from '@tanstack/react-query';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { useSession } from '@/auth/AuthProvider';
import { isApiError } from '@/api/errors';
import { fmtUsd, usageApi, type Forecast, type ForecastItem, type PriceList } from '@/api/usage';
import { videoModelsApi, type VideoModel } from '@/api/videoModels';
import { Badge } from '@/components/ui/Badge';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Input } from '@/components/ui/Form';
import { Alert, EmptyState, Seg, SkeletonRows } from '@/components/ui/Misc';
import { PagedRows } from '@/components/ui/PagedRows';
import { Selector } from '@/components/ui/Selector';
import { Text } from '@/components/ui/Text';
import { useInDevelopment } from '@/pages/shared/ui';
import { estimateUsd, lengthsFor, overCap } from '@/pages/create/videoChoiceRules';
import { canMake, commonLength, videoLengths } from './calculatorRules';
import type { usePrices } from './useUsage';

type Kind = 'image' | 'video';
const WAIT_MS = 400;
const MOST = 100_000;

/**
 * Cost calculator (client review, 16 Dec 2026: option 16C): type how many are needed and compare every
 * model. Image and Video is a switch; the models and their prices change with it. Images are priced by
 * the forecast API (API #122); videos from each model's price per second (GET /video-models).
 */
/** What can be spent now; an old balance is not used, for images (the API says so) and videos alike. */
const spendWords = (usd: string | null, old: boolean): string =>
  old ? 'The balance was recorded too long ago to compare with. Record the new balance first.'
    : usd == null ? 'What can be spent is not known.' : `You can spend ${fmtUsd(usd)} now.`;

export function CostCalculator({ prices, spendableUsd, isOld }: { prices: ReturnType<typeof usePrices>; spendableUsd: string | null; /** The balance is too old to plan against. */ isOld: boolean }): ReactElement {
  const videoInDev = useInDevelopment('videoGeneration');
  const [kind, setKind] = useState<Kind>('image');
  const [count, setCount] = useState('10');
  const valid = /^\d+$/.test(count.trim()) && Number(count) >= 1 && Number(count) <= MOST;
  return (
    <Card data-tour="usage-forecast" aria-label="Cost calculator">
      <CardHead title="Cost calculator" icon="dollar" info="Type how many you need and compare what each model costs. Nothing is reserved: each one is priced again when it is made."
      >{!videoInDev && (
          <Seg<Kind> label="What to make" value={kind} onChange={setKind} options={[
            { id: 'image', label: 'Images', icon: 'img' }, { id: 'video', label: 'Videos', icon: 'play' },
          ]} />
        )}</CardHead>
      <CardBody>
        {kind === 'video'
          ? <Videos count={count} setCount={setCount} valid={valid} spendableUsd={isOld ? null : spendableUsd} isOld={isOld} />
          : prices.isPending ? <SkeletonRows rows={3} />
            : prices.isError || !prices.data
              ? <Alert tone="waiting" title="Prices are not available">{isApiError(prices.error) ? prices.error.message : 'Try again later.'} No cost is shown without prices.</Alert>
              : <Images prices={prices.data} count={count} setCount={setCount} valid={valid} />}
      </CardBody>
    </Card>
  );
}

function Needed({ label, count, setCount, valid }: { label: string; count: string; setCount: (v: string) => void; valid: boolean }): ReactElement {
  return (
    <VStack width={160} maxWidth="100%">
      <Input label={label} plain value={count} onChange={(e) => setCount(e.target.value)}
        error={valid ? undefined : 'A whole number, 1 to 100,000'} />
    </VStack>
  );
}

const range = (lo: string | null, hi: string | null): string => (lo == null ? 'Not priced' : hi && hi !== lo ? `${fmtUsd(lo)} to ${fmtUsd(hi)}` : fmtUsd(lo));
const num = (v: number): string => v.toLocaleString('en-US');
const REASON: Record<string, string> = {
  NO_BALANCE: 'No balance recorded yet', STALE_BALANCE: 'The balance is too old', MODEL_NOT_ENABLED: 'Not turned on', VIDEO_NOT_PRICED: 'Not priced yet',
};

interface Row extends Record<string, unknown> { id: string; name: string; one: string; total: string; makes: string; fits: boolean | null }
function columnsFor(one: string, what: string): TableColumn<Row>[] {
  return [
    { key: 'name', header: 'Model', width: proportional(2, { minWidth: 150 }), renderCell: (r) => <Text type="body" weight="semibold">{r.name}</Text> },
    { key: 'one', header: one, width: proportional(1, { minWidth: 110 }), renderCell: (r) => <Text type="body" hasTabularNumbers>{r.one}</Text> },
    { key: 'total', header: 'Your total', width: proportional(1, { minWidth: 110 }), renderCell: (r) => <Text type="body" weight="semibold" hasTabularNumbers>{r.total}</Text> },
    { key: 'makes', header: 'Your balance can make', width: proportional(1, { minWidth: 160 }), renderCell: (r) => <Text type="body" hasTabularNumbers>{r.makes && `${r.makes} ${what}`}</Text> },
    {
      key: 'fits', header: 'Fits your balance', width: pixel(150),
      renderCell: (r) => (r.fits === null ? <Text type="supporting" color="secondary">Not known</Text> : <Badge variant={r.fits ? 'done' : 'blocked'}>{r.fits ? 'Fits' : 'Does not fit'}</Badge>),
    },
  ];
}
const IMAGE_COLUMNS = columnsFor('One try', 'images');

function imageRow(name: string, it: ForecastItem | undefined, spendable: string | null): Row {
  if (!it) return { id: name, name, one: '', total: '', makes: '', fits: null };
  if (it.status !== 'AVAILABLE') return { id: it.model, name, one: range(it.unit_price, it.unit_price_max), total: REASON[it.reason ?? ''] ?? 'Not priced', makes: '', fits: null };
  const top = it.cost_max ?? it.cost;
  const makes = it.affordable_max == null ? '' : it.affordable_min != null && it.affordable_min !== it.affordable_max
    ? `${num(it.affordable_min)} to ${num(it.affordable_max)}` : num(it.affordable_max);
  return { id: it.model, name, one: range(it.unit_price, it.unit_price_max), total: range(it.cost, it.cost_max), makes, fits: top == null || spendable == null ? null : Number(top) <= Number(spendable) };
}

function Images({ prices, count, setCount, valid }: { prices: PriceList; count: string; setCount: (v: string) => void; valid: boolean }): ReactElement {
  // One line per model: the forecast prices a model, not a resolution.
  const models = [...new Map(prices.items.filter((p) => p.kind !== 'video').map((p) => [p.model, p])).values()];
  const ids = models.map((m) => m.model).join('|');
  const [answer, setAnswer] = useState<{ for: string; forecast: Forecast } | null>(null);
  const [problem, setProblem] = useState<{ for: string; text: string } | null>(null);
  const asked = `${ids}#${count.trim()}`;
  // Every model is priced a moment after the last change; a newer change drops the older answer.
  useEffect(() => {
    if (!valid || !ids) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      usageApi.forecast(ids.split('|').map((model) => ({ model, kind: 'image', count: Number(count) }))).then(
        (forecast) => { if (live) setAnswer({ for: asked, forecast }); },
        (e: unknown) => { if (live) setProblem({ for: asked, text: isApiError(e) ? e.message : 'Try again in a moment.' }); },
      );
    }, WAIT_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [ids, count, valid, asked]);
  if (!models.length) return <EmptyState icon="chart" title="No priced models" description="No image model has a price yet, so no cost can be worked out." />;
  const failed = problem?.for === asked && answer?.for !== asked ? problem : null;
  const now = valid && answer?.for === asked ? answer.forecast : null;
  return (
    <VStack gap={4}>
      <Needed label="Images needed" count={count} setCount={setCount} valid={valid} />
      {failed && <Alert tone="blocked" title="The cost was not worked out">{failed.text}</Alert>}
      <PagedRows rows={models} what="models" size={10}>{(shown) => (
        <Table<Row> data={shown.map((m) => ({ ...imageRow(m.label, now?.items.find((i) => i.model === m.model), now?.spendable ?? null), id: m.model }))}
          columns={IMAGE_COLUMNS} idKey="id" density="balanced" dividers="rows" />
      )}</PagedRows>
      <Text type="supporting" color="secondary" role="status">
        {!valid || failed ? '' : !now ? 'Working out the cost' : `${spendWords(now.spendable, now.reason === 'STALE_BALANCE')} ${Number(now.regeneration_allowance) ? `The total counts ${now.regeneration_allowance} extra tries for every usable image.` : 'Extra tries are not counted.'}`}
      </Text>
    </VStack>
  );
}

function Videos({ count, setCount, valid, spendableUsd, isOld }: { count: string; setCount: (v: string) => void; valid: boolean; spendableUsd: string | null; isOld: boolean }): ReactElement {
  const tenant = useSession().context.tenant.tenant_id;
  const list = useQuery({ queryKey: ['video-models', tenant], queryFn: ({ signal }) => videoModelsApi.list(signal), staleTime: 5 * 60_000 });
  const [picked, setPicked] = useState<number | null>(null);
  if (list.isPending) return <SkeletonRows rows={3} />;
  if (list.isError) return <Alert tone="waiting" title="Video prices are not available">{isApiError(list.error) ? list.error.message : 'Try again later.'} No cost is shown without prices.</Alert>;
  const models = list.data.items;
  if (!models.length) return <EmptyState icon="play" title="No video models" description="No video model is turned on for this organisation." />;
  const lengths = videoLengths(models);
  const seconds = picked ?? commonLength(models);
  const row = (m: VideoModel): Row => {
    const name = `${m.label} · ${m.resolution}`;
    if (!lengthsFor(m).includes(seconds)) return { id: m.model, name, one: `Does not make ${seconds} seconds`, total: '', makes: '', fits: null };
    if (overCap(list.data, m, seconds, false)) return { id: m.model, name, one: `Over the ${fmtUsd(list.data.max_cost_usd_per_clip)} limit for one video`, total: '', makes: '', fits: null };
    const one = estimateUsd(m, seconds, false);
    const total = one * Number(count);
    const makes = canMake(spendableUsd, one);
    return { id: m.model, name, one: fmtUsd(one.toFixed(6)), total: valid ? fmtUsd(total.toFixed(6)) : '', makes: makes == null ? '' : num(makes), fits: !valid || spendableUsd == null ? null : total <= Number(spendableUsd) };
  };
  return (
    <VStack gap={4}>
      <HStack gap={3} wrap="wrap" vAlign="start">
        <Needed label="Videos needed" count={count} setCount={setCount} valid={valid} />
        <VStack width={160} maxWidth="100%">
          <Selector label="Length" plain width="100%" value={String(seconds)} onChange={(v) => v && setPicked(Number(v))} options={lengths.map((s) => ({ value: String(s), label: `${s} seconds` }))} />
        </VStack>
      </HStack>
      <PagedRows rows={models} what="models" size={10}>{(shown) => (
        <Table<Row> data={shown.map(row)} columns={columnsFor('One video', 'videos')} idKey="id" density="balanced" dividers="rows" />
      )}</PagedRows>
      <Text type="supporting" color="secondary">
        {spendWords(spendableUsd, isOld)} An estimate for videos without sound. Extra tries are not counted.
      </Text>
    </VStack>
  );
}
