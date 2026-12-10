import { useUrlFilters } from '@/lib/urlState';
import { useMemo, useState, type ReactElement } from 'react';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Switch } from '@astryxdesign/core/Switch';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@astryxdesign/core/Text';
import { useQueryClient } from '@tanstack/react-query';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { fieldMessagesOf, isApiError } from '@/api/errors';
import { Modal } from '@/components/ui/Overlay';
import {
  fmtUsd, fromMicros, toMicros, usageApi, type Attempt, type AttemptFilter, type Balance, type BalanceEntry, type Price, type PriceList,
} from '@/api/usage';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Input, Select } from '@/components/ui/Form';
import { Alert, EmptyState, ListPager, PageHeader, SkeletonRows } from '@/components/ui/Misc';
import { useToast } from '@/components/ui/Toast';
import { TERMS } from '@/config/help';
import { saveFile } from '@/lib/download';
import { fmtDateTime } from '@/lib/utils';
import { useT } from '@/context/LanguageContext';
import type { Tx } from '@/pages/create/tx';
import { InDevelopment, QueryState, StatCard, useInDevelopment } from '@/pages/shared/ui';
import { AttemptStatusBadge, OUTCOME_LABEL, attemptsCsv, billedText, postHref, settingsOf } from './parts';
import { useAttemptPage, useBalance, usePrices } from './useUsage';

/**
 * Usage and balance (NRC-44): the provider balance and what is held for
 * running generations, what the balance can still make under a chosen plan,
 * and every paid attempt with its estimate, bill and refund kept apart.
 * Nothing here adds funds or changes billing.
 */
export default function UsagePage(): ReactElement {
  const usageInDev = useInDevelopment('usage');
  const balance = useBalance(!usageInDev);
  const prices = usePrices(!usageInDev);

  if (usageInDev) {
    return (
      <VStack gap={8}>
        <PageHeader title="Usage and balance" description="What AI generation cost, and what the balance can still make." />
        <InDevelopment feature="Usage and balance" description="Generation costs, the balance and forecasts are being built and will be available soon." />
      </VStack>
    );
  }

  return (
    <VStack gap={8}>
      <PageHeader title="Usage and balance" description="What AI generation cost, and what the balance can still make. Amounts are in US dollars." />
      <QueryState query={balance} what="the balance">
        {(b) => <BalanceSection balance={b} />}
      </QueryState>
      <Forecast balance={balance.data} prices={prices} />
      <Attempts />
    </VStack>
  );
}

/* ---------- Balance ---------- */

/** Spendable now: the live balance less what is reserved, capped by the organisation's allocation. Null when it cannot be known. */
export function spendable(b: Balance): bigint | null {
  if (b.source !== 'LIVE' || b.amount == null) return null;
  const free = toMicros(b.amount) - toMicros(b.reserved);
  const cap = b.allocation ? toMicros(b.allocation.remaining) : null;
  const v = cap != null && cap < free ? cap : free;
  return v < 0n ? 0n : v;
}

function BalanceSection({ balance: b }: { balance: Balance }) {
  const t = useT();
  const { can } = useAuth();
  const [recording, setRecording] = useState(false);
  const free = spendable(b);
  const low = free != null && free < toMicros(b.low_threshold);
  const exhausted = b.allocation != null && toMicros(b.allocation.remaining) <= 0n;
  const label = b.source === 'LIVE' ? 'Balance now' : b.source === 'SNAPSHOT' ? 'Last known balance' : 'Balance';
  // The link sits inside the sentence, so the sentence is translated whole and cut at the link.
  const fundsText = t('Funds are added in the {link}, not here.', { link: '{link}' }).split('{link}');

  return (
    <VStack gap={4}>
      {b.source === 'UNAVAILABLE' && (
        <Alert tone="waiting" title="The balance is not available">
          {t('{provider} did not report a balance. Generation may still be refused if funds run out. Try again later, or ask an administrator to check the provider account.', { provider: b.provider })}
        </Alert>
      )}
      {b.source === 'SNAPSHOT' && (
        <Alert tone="waiting" title="This balance is not current">
          {b.as_of
            ? t('It is the last figure {provider} reported, on {date}. Spending since then is not included, so no forecast count is shown.', { provider: b.provider, date: fmtDateTime(b.as_of) })
            : t('It is the last figure {provider} reported. Spending since then is not included, so no forecast count is shown.', { provider: b.provider })}
        </Alert>
      )}
      {exhausted && (
        <Alert tone="blocked" title="This organisation's allocation is used up">
          New generations are refused until an administrator raises the allocation. Validation and checking still work and cost nothing.
        </Alert>
      )}
      {low && !exhausted && (
        <Alert tone="waiting" title="The balance is low">
          {t('{amount} can still be spent, below the {level} warning level. Ask an administrator to add funds before large video runs.', { amount: fmtUsd(fromMicros(free)), level: fmtUsd(b.low_threshold) })}
        </Alert>
      )}
      <Grid columns={{ minWidth: 200 }} gap={4} data-tour="usage-balance">
        <StatCard label={label} value={b.amount != null ? fmtUsd(b.amount) : t('Not available')}
          note={b.as_of ? t(b.source === 'LIVE' ? '{provider} · reported {date}' : '{provider} · as of {date}', { provider: b.provider, date: fmtDateTime(b.as_of) }) : b.provider} />
        <StatCard label="Reserved" value={fmtUsd(b.reserved)} note="Held for generations still running; not billed yet."
          info={TERMS.usage.reserved.meaning} />
        {b.allocation && (
          <StatCard label="Allocation left" value={fmtUsd(b.allocation.remaining)}
            note={t('Of {allocated} for this organisation · {billed} billed · {reserved} reserved', { allocated: fmtUsd(b.allocation.allocated), billed: fmtUsd(b.allocation.confirmed_used), reserved: fmtUsd(b.allocation.reserved) })}
            info={TERMS.usage.allocation.meaning} />
        )}
        <StatCard label="Can be spent now" value={free != null ? fmtUsd(fromMicros(free)) : t('Not known')}
          note={free != null ? 'Balance less reservations, within the allocation.' : 'Needs a current balance.'}
          info={TERMS.usage.spendable.meaning} />
      </Grid>
      {b.provider_tokens != null && <Text type="supporting" color="secondary">{t("{provider} also reports {tokens} tokens. Tokens are the provider's own unit, not dollars.", { provider: b.provider, tokens: b.provider_tokens })}</Text>}
      {(b.recharge_url || can('membership:manage')) && (
        <HStack gap={3} vAlign="center" wrap="wrap">
          {b.recharge_url && (
            <Text type="body">{fundsText[0]}<Link href={b.recharge_url} target="_blank">{t('provider console')}</Link>{fundsText[1]}</Text>
          )}
          {can('membership:manage') && <Button variant="secondary" size="sm" onClick={() => setRecording(true)}>Record balance</Button>}
        </HStack>
      )}
      {recording && <RecordBalance onClose={() => setRecording(false)} />}
    </VStack>
  );
}

/** The provider has no balance API, so an admin copies the console figure here (API PR 83). */
function RecordBalance({ onClose }: { onClose: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const tenant = useSession().context.tenant.tenant_id;
  const t = useT();
  const [kind, setKind] = useState<BalanceEntry['kind']>('SNAPSHOT');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!/^\d+(\.\d{1,2})?$/.test(amount.trim())) { setError(t('Enter an amount in dollars, like 50.00.')); return; }
    setSaving(true);
    try {
      await usageApi.recordBalance({ kind, amount: amount.trim(), note: note.trim() || null });
      await qc.invalidateQueries({ queryKey: ['usage', tenant] });
      toast(t('Balance recorded'), 'done');
      onClose();
    } catch (e) {
      setError(fieldMessagesOf(e).amount ?? (isApiError(e) ? e.message : t('The balance was not recorded.')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={t('Record balance')}
      footer={(<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={() => void save()}>Record</Button></>)}>
      <VStack gap={4}>
        <SegmentedControl label={t('What you are recording')} value={kind} onChange={(v) => setKind(v as BalanceEntry['kind'])}>
          <SegmentedControlItem value="SNAPSHOT" label={t('Console balance')} />
          <SegmentedControlItem value="TOP_UP" label={t('Funds added')} />
        </SegmentedControl>
        <Input label={t('Amount (USD)')} required value={amount} placeholder="50.00" error={error || undefined}
          help={kind === 'SNAPSHOT' ? t('The balance the provider console shows now.') : t('Added since the last console balance.')}
          onChange={(e) => { setAmount(e.target.value); setError(''); }} />
        <Input label={t('Note')} value={note} onChange={(e) => setNote(e.target.value)} />
      </VStack>
    </Modal>
  );
}

/* ---------- Forecast ---------- */

type Plan = 'image' | 'video' | 'mixed';
const priceKey = (p: Price) => `${p.model}|${p.resolution}`;

/** Cost of one post under the plan, exactly, in millionths of a dollar. */
export function costPerPost(plan: Plan, image: Price | undefined, images: number, video: Price | undefined, duration: number, audio: boolean): bigint | null {
  let total = 0n;
  if (plan !== 'video') {
    if (!image) return null;
    total += toMicros(image.unit_price) * BigInt(images);
  }
  if (plan !== 'image') {
    if (!video) return null;
    const perSecond = toMicros(video.unit_price) + (audio && video.audio_unit_price ? toMicros(video.audio_unit_price) : 0n);
    total += perSecond * BigInt(duration);
  }
  return total;
}

function Forecast({ balance, prices }: { balance: Balance | undefined; prices: ReturnType<typeof usePrices> }) {
  const t = useT();
  return (
    <Card data-tour="usage-forecast">
      <CardHead title={t('What the balance can still make')} icon="chart" />
      <CardBody>
        {prices.isPending ? <SkeletonRows rows={3} />
          : prices.isError || !prices.data
            ? <Alert tone="waiting" title="Prices are not available">{t('{reason} No forecast is shown without prices.', { reason: isApiError(prices.error) ? prices.error.message : t('Try again later.') })}</Alert>
            : <ForecastForm balance={balance} prices={prices.data} />}
      </CardBody>
    </Card>
  );
}

function ForecastForm({ balance, prices }: { balance: Balance | undefined; prices: PriceList }) {
  const t = useT();
  const images = prices.items.filter((p) => p.kind === 'image');
  const videos = prices.items.filter((p) => p.kind === 'video');
  const [plan, setPlan] = useState<Plan>('image');
  const [imageKey, setImageKey] = useState(images[0] ? priceKey(images[0]) : '');
  const [imageCount, setImageCount] = useState(1);
  const [videoKey, setVideoKey] = useState(videos[0] ? priceKey(videos[0]) : '');
  const video = videos.find((p) => priceKey(p) === videoKey);
  const [duration, setDuration] = useState(video?.durations_s?.[0] ?? 5);
  const [audio, setAudio] = useState(true);
  const image = images.find((p) => priceKey(p) === imageKey);
  const durations = video?.durations_s ?? [5];
  const dur = durations.includes(duration) ? duration : durations[0];

  const cost = costPerPost(plan, image, imageCount, video, dur, audio);
  const free = balance ? spendable(balance) : null;
  const count = cost && cost > 0n && free != null ? free / cost : null;

  return (
    <VStack gap={4}>
      <Grid columns={{ minWidth: 220 }} gap={4}>
        <Select label={t('Each post has')} value={plan} onChange={(e) => setPlan(e.target.value as Plan)}>
          <option value="image">{t('Images only')}</option>
          <option value="video">{t('One video')}</option>
          <option value="mixed">{t('Images and a video')}</option>
        </Select>
        {plan !== 'video' && (
          <>
            <Select label={t('Image model')} value={imageKey} onChange={(e) => setImageKey(e.target.value)}>
              {images.map((p) => <option key={priceKey(p)} value={priceKey(p)}>{t('{label} · {resolution} · {price} each', { label: p.label, resolution: p.resolution, price: fmtUsd(p.unit_price) })}</option>)}
            </Select>
            <Select label={t('Images per post')} value={String(imageCount)} onChange={(e) => setImageCount(Number(e.target.value))}>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          </>
        )}
        {plan !== 'image' && (
          <>
            <Select label={t('Video model')} value={videoKey} onChange={(e) => setVideoKey(e.target.value)}>
              {videos.map((p) => <option key={priceKey(p)} value={priceKey(p)}>{t('{label} · {resolution} · {price} a second', { label: p.label, resolution: p.resolution, price: fmtUsd(p.unit_price) })}</option>)}
            </Select>
            <Select label={t('Video length')} value={String(dur)} onChange={(e) => setDuration(Number(e.target.value))}>
              {durations.map((d) => <option key={d} value={d}>{t('{n} seconds', { n: d })}</option>)}
            </Select>
            <Switch label={video?.audio_unit_price ? t('Audio (+{price} a second)', { price: fmtUsd(video.audio_unit_price) }) : t('Audio')} value={audio} onChange={setAudio} />
          </>
        )}
      </Grid>

      <Grid columns={{ minWidth: 200 }} gap={4}>
        <StatCard label="Cost of one post" value={cost != null ? fmtUsd(fromMicros(cost)) : t('Not known')} note="One attempt each, before any retries." />
        <StatCard label="Posts the balance covers" value={count != null ? t('About {n}', { n: count.toString() }) : t('Not shown')}
          note={count != null ? 'If every attempt is used and none is retried.' : 'Needs a current balance.'} />
      </Grid>
      {free == null && (
        <Alert tone="waiting" title="No count without a current balance">
          The balance is a snapshot or not available, so a number of posts could be wrong. The cost of one post is still shown.
        </Alert>
      )}

      <VStack gap={1}>
        <Heading level={3}>{t('Assumptions')}</Heading>
        <List listStyle="disc" density="compact">
          <ListItem label={<Text type="body" wordBreak="break-word">{balance?.as_of ? t('Prices as of {date}; balance as of {balanceDate}.', { date: fmtDateTime(prices.as_of), balanceDate: fmtDateTime(balance.as_of) }) : t('Prices as of {date}.', { date: fmtDateTime(prices.as_of) })}</Text>} />
          <ListItem label={<Text type="body" wordBreak="break-word">{t('Rejected or retried attempts cost the same again, so real posts are usually fewer.')}</Text>} />
          <ListItem label={<Text type="body" wordBreak="break-word">{t('Image-only and video-only counts use the same balance. They are alternatives and cannot be added together.')}</Text>} />
        </List>
      </VStack>
    </VStack>
  );
}

/* ---------- Attempts ---------- */

/** A YYYY-MM-DD date, as the Astryx DateInput reads and writes it. */
type ISODateString = `${number}${number}${number}${number}-${number}${number}-${number}${number}`;

const ATTEMPT_KEYS = ['from', 'to', 'model', 'creative_id'] as const;

function Attempts() {
  const { context } = useSession();
  const { toast } = useToast();
  const t = useT();
  const prices = usePrices();
  // The filters are in the address, so Back and a refresh keep them.
  const [raw, setRaw] = useUrlFilters(ATTEMPT_KEYS, ['from', 'to']);
  const filter: Omit<AttemptFilter, 'cursor' | 'from' | 'to'> & { from?: ISODateString; to?: ISODateString } = {
    ...raw, from: raw.from as ISODateString | undefined, to: raw.to as ISODateString | undefined,
  };
  const [exporting, setExporting] = useState(false);
  // GET /usage/attempts pages with a cursor: the cursors of the pages seen so far, for this filter (the first is null).
  const filterKey = JSON.stringify(filter);
  const [paging, setPaging] = useState<{ key: string; cursors: (string | null)[] }>({ key: filterKey, cursors: [null] });
  const cursors = paging.key === filterKey ? paging.cursors : [null];
  const first = useAttemptPage(filter, null);
  const q = useAttemptPage(filter, cursors[cursors.length - 1]);
  const rows = q.data?.items ?? [];
  const totals = first.data?.totals;
  const next = q.data?.next_cursor ?? null;
  const toPage = (n: number) => setPaging({
    key: filterKey,
    cursors: n > cursors.length ? (next ? [...cursors, next] : cursors) : cursors.slice(0, Math.max(1, n)),
  });
  // Every page but the last is as long as the first.
  const pageSize = first.data?.items.length ?? 0;
  const columns = useMemo(() => attemptColumns(t), [t]);
  const models = [...new Map((prices.data?.items ?? []).map((p) => [p.model, p.label])).entries()];
  const set = (patch: Partial<typeof filter>) => setRaw(patch);

  /** The statement covers the whole filtered range, fetched page by page. */
  const exportCsv = async () => {
    setExporting(true);
    try {
      const all: Attempt[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 100; i++) {
        const page = await usageApi.attempts({ ...filter, cursor });
        all.push(...page.items);
        cursor = page.next_cursor;
        if (!cursor) break;
      }
      saveFile(`usage-${context.tenant.tenant_id}-${new Date().toISOString().slice(0, 10)}.csv`, new Blob([attemptsCsv(all)], { type: 'text/csv' }));
    } catch (e) {
      toast(t('The statement could not be downloaded'), 'blocked', isApiError(e) ? e.message : t('Try again in a moment.'));
    } finally {
      setExporting(false);
    }
  };

  return (
    <Card data-tour="usage-attempts">
      <CardHead title={t('Generation attempts')} icon="clock">
        <Button variant="secondary" size="sm" icon="dl" data-tour="usage-download" tip="Save every attempt in the dates and filters you chose as a CSV file. It is not limited to the rows shown." loading={exporting} disabled={!totals?.attempts} onClick={() => void exportCsv()}>Download CSV</Button>
      </CardHead>
      <CardBody>
        <Grid columns={{ minWidth: 180 }} gap={3} data-tour="usage-filters">
          <DateInput label={t('From')} value={filter.from} max={filter.to} onChange={(v) => set({ from: v })} width="100%" />
          <DateInput label={t('To')} value={filter.to} min={filter.from} onChange={(v) => set({ to: v })} width="100%" />
          <Select label={t('Model')} value={filter.model ?? 'all'} onChange={(e) => set({ model: e.target.value === 'all' ? undefined : e.target.value })}>
            <option value="all">{t('All models')}</option>
            {models.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </Select>
          <Input label={t('Post')} value={filter.creative_id ?? ''} placeholder={t('Post ID')} onChange={(e) => set({ creative_id: e.target.value.trim() || undefined })} />
        </Grid>

        {totals && (
          <MetadataList aria-label={t('Totals for the filtered attempts')}>
            <MetadataListItem label={t('Attempts')}>{totals.attempts}</MetadataListItem>
            <MetadataListItem label={t('Confirmed (billed)')}>{fmtUsd(totals.confirmed)}</MetadataListItem>
            <MetadataListItem label={t('Refunded')}>{fmtUsd(totals.refunded)}</MetadataListItem>
            <MetadataListItem label={t('Reserved (not billed yet)')}>{fmtUsd(totals.reserved)}</MetadataListItem>
            <MetadataListItem label={t('Estimated before each request')}>{fmtUsd(totals.estimated)}</MetadataListItem>
            {totals.unknown > 0 && <MetadataListItem label={t('Billing unknown')}>{t(totals.unknown === 1 ? '{n} attempt: not in the billed total until the provider confirms' : '{n} attempts: not in the billed total until the provider confirms', { n: totals.unknown })}</MetadataListItem>}
          </MetadataList>
        )}

        <QueryState query={q} what="generation attempts"
          empty={<EmptyState icon="dollar" title="No attempts" description="No paid generation matches these filters. Checking posts never costs anything." />}>
          {() => (rows.length
            ? <Table<Attempt> data-tour="usage-table" data={rows} columns={columns} idKey="attempt_id" density="balanced" dividers="rows" />
            : <EmptyState icon="dollar" title="No attempts" description="No paid generation matches these filters. Checking posts never costs anything." />)}
        </QueryState>
        {q.isSuccess && pageSize > 0 && (
          <ListPager page={cursors.length} pageSize={pageSize} shown={rows.length} hasMore={!!next} sizes={[pageSize]} what="attempts"
            onPage={toPage} onPageSize={() => undefined} />
        )}
      </CardBody>
    </Card>
  );
}

function attemptColumns(t: Tx): TableColumn<Attempt>[] {
  return [
    { key: 'created_at', header: t('When'), width: pixel(120), renderCell: (a) => <Text type="body" hasTabularNumbers>{fmtDateTime(a.created_at)}</Text> },
    {
      key: 'creative_id', header: t('Post'), width: proportional(2, { minWidth: 160 }),
      renderCell: (a) => (
        <VStack gap={0.5} hAlign="start">
          <Link href={postHref(a)}>{t('{id} · version {version}', { id: a.creative_id, version: a.creative_version })}</Link>
          <Text type="supporting" color="secondary" wordBreak="break-word">{t(a.workflow === 'VALIDATION_ONLY' ? 'AI fix of a client post' : 'Create with AI')} · {t(OUTCOME_LABEL[a.outcome])}</Text>
        </VStack>
      ),
    },
    {
      key: 'model', header: t('Model and settings'), width: proportional(2, { minWidth: 180 }),
      renderCell: (a) => (
        <VStack gap={0.5}>
          <Text type="body" wordBreak="break-word">{a.model_label}</Text>
          <Text type="supporting" color="secondary">{settingsOf(a, t)}</Text>
        </VStack>
      ),
    },
    {
      key: 'amounts', header: t('Billing (USD)'), width: proportional(2, { minWidth: 200 }),
      renderCell: (a) => (
        <VStack gap={1} hAlign="start">
          <AttemptStatusBadge value={a.status} />
          <Text type="body" hasTabularNumbers>{t('Billed: {text}', { text: billedText(a, t) })}</Text>
          <Text type="supporting" color="secondary" hasTabularNumbers wordBreak="break-word">
            {[t('Estimated {amount}', { amount: fmtUsd(a.estimated) }), a.refunded ? t('refunded {amount}', { amount: fmtUsd(a.refunded) }) : null, a.confirmed != null && a.confirmed !== a.estimated && a.status === 'CONFIRMED' ? t('billed differs from the estimate') : null].filter(Boolean).join(' · ')}
          </Text>
        </VStack>
      ),
    },
  ];
}
