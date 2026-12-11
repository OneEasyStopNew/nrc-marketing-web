import { useUrlFilters } from '@/lib/urlState';
import { useMemo, useState, type ReactElement } from 'react';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { useQueryClient } from '@tanstack/react-query';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { fieldMessagesOf, isApiError } from '@/api/errors';
import { Modal } from '@/components/ui/Overlay';
import {
  ALERT_KINDS, fmtUsd, fromMicros, toMicros, usageApi, type Attempt, type AttemptFilter, type Balance, type BalanceEntry, type BillingAlert,
  type Forecast, type ForecastFit, type ForecastItem, type ForecastLine, type PriceList,
} from '@/api/usage';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Input, Select } from '@/components/ui/Form';
import { Alert, EmptyState, ListPager, PageHeader, SkeletonRows } from '@/components/ui/Misc';
import { useToast } from '@/components/ui/Toast';
import { TERMS } from '@/config/help';
import { saveFile } from '@/lib/download';
import { fmtDateTime } from '@/lib/utils';
import { useT } from '@/context/LanguageContext';
import { plainTx, type Tx } from '@/pages/create/tx';
import { InDevelopment, QueryState, StatCard, useInDevelopment } from '@/pages/shared/ui';
import { AttemptStatusBadge, OUTCOME_LABEL, attemptsCsv, billedText, postHref, settingsOf } from './parts';
import { useAllocation, useAttemptPage, useBalance, useBillingAlerts, usePrices } from './useUsage';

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
      <BillingAlerts />
      <ForecastCard prices={prices} />
      <Attempts />
    </VStack>
  );
}

/* ---------- Balance ---------- */

/**
 * Spendable now, capped by the organisation's allocation. With API #122 it is the API's own
 * available_to_spend (balance less reserved and the safety reserve); before it, the live balance
 * less what is reserved. Null when it cannot be known.
 */
export function spendable(b: Balance): bigint | null {
  if (b.source !== 'LIVE' || b.amount == null) return null;
  if (b.available_to_spend === null) return null;
  const free = b.available_to_spend !== undefined ? toMicros(b.available_to_spend) : toMicros(b.amount) - toMicros(b.reserved);
  const cap = b.allocation ? toMicros(b.allocation.remaining) : null;
  const v = cap != null && cap < free ? cap : free;
  return v < 0n ? 0n : v;
}

/** "3 hours", "2 days": how old the console figure is. */
export function ageText(seconds: number, t: Tx = plainTx): string {
  const h = Math.floor(seconds / 3600);
  if (h < 1) return t('{n} minutes', { n: Math.max(1, Math.floor(seconds / 60)) });
  if (h < 48) return h === 1 ? t('1 hour') : t('{n} hours', { n: h });
  return t('{n} days', { n: Math.floor(h / 24) });
}

function BalanceSection({ balance: b }: { balance: Balance }) {
  const t = useT();
  const { can } = useAuth();
  const [recording, setRecording] = useState(false);
  const [capping, setCapping] = useState(false);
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
      {b.source === 'LIVE' && b.stale === true && (
        <Alert tone="waiting" title="The console balance is old">
          {b.snapshot_age_seconds != null
            ? t('It was recorded {age} ago, so the amount may be out of date. Record the figure the provider console shows now.', { age: ageText(b.snapshot_age_seconds, t) })
            : t('It was recorded a while ago, so the amount may be out of date. Record the figure the provider console shows now.')}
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
          note={free == null ? 'Needs a current balance.'
            : b.safety_reserve ? t('Balance less reservations and a {reserve} safety reserve, within the allocation.', { reserve: fmtUsd(b.safety_reserve) })
              : 'Balance less reservations, within the allocation.'}
          info={TERMS.usage.spendable.meaning} />
      </Grid>
      {(b.reconciled_at || (b.unconfirmed_since_snapshot ?? 0) > 0) && (
        <Text type="supporting" color="secondary">
          {b.reconciled_at ? t("Checked against the provider's hourly usage report at {date}.", { date: fmtDateTime(b.reconciled_at) }) : ''}
          {(b.unconfirmed_since_snapshot ?? 0) > 0 ? ` ${t(b.unconfirmed_since_snapshot === 1 ? '{n} generation is counted at the estimate until the provider confirms the cost.' : '{n} generations are counted at the estimate until the provider confirms the cost.', { n: b.unconfirmed_since_snapshot ?? 0 })}` : ''}
        </Text>
      )}
      {b.provider_tokens != null && <Text type="supporting" color="secondary">{t("{provider} also reports {tokens} tokens. Tokens are the provider's own unit, not dollars.", { provider: b.provider, tokens: b.provider_tokens })}</Text>}
      {(b.recharge_url || can('membership:manage')) && (
        <HStack gap={3} vAlign="center" wrap="wrap">
          {b.recharge_url && (
            <Text type="body">{fundsText[0]}<Link href={b.recharge_url} target="_blank">{t('provider console')}</Link>{fundsText[1]}</Text>
          )}
          {can('membership:manage') && <Button variant="secondary" size="sm" onClick={() => setRecording(true)}>Record balance</Button>}
          {can('membership:manage') && <Button variant="secondary" size="sm" onClick={() => setCapping(true)}>Monthly allocation</Button>}
        </HStack>
      )}
      {recording && <RecordBalance onClose={() => setRecording(false)} />}
      {capping && <SetAllocation onClose={() => setCapping(false)} />}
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

/** An endpoint the API in use does not have yet (an API from before #122). */
const notBuilt = (e: unknown): boolean => isApiError(e) && (e.kind === 'not_found' || e.kind === 'not_implemented');

/** The monthly allocation (API #122): a cap on this organisation's generation spending. Administrators only. */
function SetAllocation({ onClose }: { onClose: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const tenant = useSession().context.tenant.tenant_id;
  const t = useT();
  const current = useAllocation();
  const [amount, setAmount] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState<'save' | 'remove' | null>(null);
  const a = current.data;
  const value = amount ?? (a?.amount != null ? fromMicros(toMicros(a.amount)) : '');

  const send = async (next: string | null) => {
    if (next != null && !/^\d+(\.\d{1,2})?$/.test(next.trim())) { setError(t('Enter an amount in dollars, like 25.00.')); return; }
    setSaving(next == null ? 'remove' : 'save');
    try {
      await usageApi.setAllocation(next == null ? null : next.trim());
      await qc.invalidateQueries({ queryKey: ['usage', tenant] });
      toast(t(next == null ? 'Monthly cap removed' : 'Monthly cap saved'), 'done');
      onClose();
    } catch (e) {
      setError(fieldMessagesOf(e).amount ?? (isApiError(e) ? e.message : t('The cap was not saved.')));
    } finally {
      setSaving(null);
    }
  };

  return (
    <Modal open onClose={onClose} title={t('Monthly allocation')}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          {a?.amount != null && <Button variant="secondary" loading={saving === 'remove'} disabled={saving === 'save'} onClick={() => void send(null)}>Remove cap</Button>}
          <Button variant="primary" loading={saving === 'save'} disabled={!a || saving === 'remove'} onClick={() => void send(value)}>Save</Button>
        </>
      )}>
      {current.isPending ? <SkeletonRows rows={3} />
        : current.isError ? (
          <Alert tone="waiting" title={notBuilt(current.error) ? 'Not available on this API yet' : 'The allocation could not be read'}>
            {notBuilt(current.error) ? 'The monthly cap comes with the billing update (API #122).' : isApiError(current.error) ? current.error.message : 'Try again in a moment.'}
          </Alert>
        ) : a && (
          <VStack gap={4}>
            <Text type="body">{t("A cap on what this organisation's generations may cost this month. A new generation is refused when its highest price is more than what is left. Checking posts is never capped.")}</Text>
            <MetadataList aria-label={t('This month')}>
              <MetadataListItem label={t('Cap')}>{a.amount != null ? fmtUsd(a.amount) : t('No cap')}</MetadataListItem>
              <MetadataListItem label={t('Billed this month')}>{fmtUsd(a.billed)}</MetadataListItem>
              <MetadataListItem label={t('Reserved')}>{fmtUsd(a.reserved)}</MetadataListItem>
              <MetadataListItem label={t('Left this month')}>{a.remaining != null ? fmtUsd(a.remaining) : t('Not capped')}</MetadataListItem>
              {a.set_at && <MetadataListItem label={t('Last set')}>{a.set_by ? t('{date} by {name}', { date: fmtDateTime(a.set_at), name: a.set_by }) : fmtDateTime(a.set_at)}</MetadataListItem>}
            </MetadataList>
            <Input label={t('Monthly cap (USD)')} value={value} placeholder="25.00" error={error || undefined}
              help={t('Counts from the first of the month, including generations already billed.')}
              onChange={(e) => { setAmount(e.target.value); setError(''); }} />
          </VStack>
        )}
    </Modal>
  );
}

/* ---------- Billing alerts ---------- */

const ALERT_WORDS: Record<string, { label: string; tone: BadgeVariant; text: (a: BillingAlert, t: Tx) => string }> = {
  LOW_BALANCE: {
    label: 'Low balance', tone: 'waiting',
    text: (a, t) => (a.amount
      ? t('What was left after running generations fell to {amount}. Add funds in the provider console, then record the new balance.', { amount: fmtUsd(a.amount) })
      : t('What was left after running generations fell to the warning level. Add funds in the provider console, then record the new balance.')),
  },
  STALE_SNAPSHOT: { label: 'Balance figure is old', tone: 'waiting', text: (_a, t) => t('The console balance was recorded too long ago to trust. Record the figure the provider console shows now.') },
  RECHARGE_NEEDED: { label: 'Recharge needed', tone: 'blocked', text: (_a, t) => t('The provider refused a generation for lack of funds. Add funds in its console, then record the new balance.') },
  UNCONFIRMED_USAGE: {
    label: 'Costs not confirmed', tone: 'neutral',
    text: (a, t) => (a.count == null
      ? t("Some generations were not yet confirmed by the provider's usage report. They count at their estimate until it does.")
      : t(a.count === 1
        ? "{n} generation was not yet confirmed by the provider's usage report. They count at their estimate until it does."
        : "{n} generations were not yet confirmed by the provider's usage report. They count at their estimate until it does.", { n: a.count })),
  },
};
/** The alert's name and sentence in the chosen language. */
const alertWords = (a: BillingAlert, t: Tx) => {
  const w = ALERT_WORDS[a.kind];
  return w ? { label: t(w.label), tone: w.tone, text: w.text(a, t) } : { label: a.kind.replace(/_/g, ' ').toLowerCase(), tone: 'neutral' as BadgeVariant, text: '' };
};

const ALERT_KEYS = ['alert_state', 'alert_kind', 'alert_q', 'alert_order'] as const;

/** The billing alerts the hourly usage report opens and clears (API #122). Hidden on an API without them. */
function BillingAlerts() {
  const t = useT();
  const q = useBillingAlerts();
  const [raw, setRaw] = useUrlFilters(ALERT_KEYS, []);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const set = (patch: Partial<Record<(typeof ALERT_KEYS)[number], string | undefined>>) => { setRaw(patch); setPage(1); };
  const columns = useMemo(() => alertColumns(t), [t]);
  if (q.isError && notBuilt(q.error)) return null;

  const all = q.data ?? [];
  const search = (raw.alert_q ?? '').trim().toLowerCase();
  const rows = all
    .filter((a) => (raw.alert_state === 'open' ? a.cleared_at == null : raw.alert_state === 'cleared' ? a.cleared_at != null : true)
      && (!raw.alert_kind || a.kind === raw.alert_kind)
      && (!search || `${alertWords(a, t).label} ${alertWords(a, t).text}`.toLowerCase().includes(search)))
    .sort((x, y) => (raw.alert_order === 'oldest' ? x.opened_at.localeCompare(y.opened_at) : y.opened_at.localeCompare(x.opened_at)))
    // Open alerts stay on top in either order.
    .sort((x, y) => Number(x.cleared_at != null) - Number(y.cleared_at != null));
  const shown = rows.slice((page - 1) * size, page * size);
  const open = all.filter((a) => a.cleared_at == null).length;

  return (
    <Card data-tour="usage-alerts">
      <CardHead title={open ? t('Billing alerts · {n} open', { n: open }) : t('Billing alerts')} icon="bell" />
      <CardBody>
        <Grid columns={{ minWidth: 180 }} gap={3}>
          <Input label={t('Search alerts')} value={raw.alert_q ?? ''} placeholder={t('Words in the alert')} onChange={(e) => set({ alert_q: e.target.value || undefined })} />
          <Select label={t('State')} value={raw.alert_state ?? 'all'} onChange={(e) => set({ alert_state: e.target.value === 'all' ? undefined : e.target.value })}>
            <option value="all">{t('Open and cleared')}</option>
            <option value="open">{t('Open')}</option>
            <option value="cleared">{t('Cleared')}</option>
          </Select>
          <Select label={t('Kind')} value={raw.alert_kind ?? 'all'} onChange={(e) => set({ alert_kind: e.target.value === 'all' ? undefined : e.target.value })}>
            <option value="all">{t('All kinds')}</option>
            {ALERT_KINDS.map((k) => <option key={k} value={k}>{t(ALERT_WORDS[k].label)}</option>)}
          </Select>
          <Select label={t('Order')} value={raw.alert_order ?? 'newest'} onChange={(e) => set({ alert_order: e.target.value === 'newest' ? undefined : e.target.value })}>
            <option value="newest">{t('Newest first')}</option>
            <option value="oldest">{t('Oldest first')}</option>
          </Select>
        </Grid>
        <QueryState query={q} what="billing alerts"
          empty={<EmptyState icon="bell" title="No billing alerts" description="The hourly usage report opens one when the balance is low or old, or a generation was refused for lack of funds." />}>
          {() => (shown.length
            ? <Table<BillingAlert> data={shown} columns={columns} idKey="id" density="balanced" dividers="rows" />
            : <EmptyState icon="bell" title={all.length ? 'No alerts match' : 'No billing alerts'}
                description={all.length ? 'Change the search or filters to see more.' : 'The hourly usage report opens one when the balance is low or old, or a generation was refused for lack of funds.'} />)}
        </QueryState>
        <ListPager page={page} pageSize={size} total={rows.length} what="alerts" onPage={setPage} onPageSize={(n) => { setSize(n); setPage(1); }} sizes={[10, 25, 50]} />
      </CardBody>
    </Card>
  );
}

function alertColumns(t: Tx): TableColumn<BillingAlert>[] {
  return [
    {
      key: 'kind', header: t('Alert'), width: proportional(3, { minWidth: 240 }),
      renderCell: (a) => (
        <VStack gap={1} hAlign="start">
          <HStack gap={2} wrap="wrap">
            <Badge variant={a.cleared_at == null ? alertWords(a, t).tone : 'neutral'}>{a.cleared_at == null ? 'Open' : 'Cleared'}</Badge>
            <Text type="body" weight="semibold">{alertWords(a, t).label}</Text>
          </HStack>
          <Text type="supporting" color="secondary" wordBreak="break-word">{alertWords(a, t).text}</Text>
        </VStack>
      ),
    },
    { key: 'opened_at', header: t('Opened'), width: pixel(140), renderCell: (a) => <Text type="body" hasTabularNumbers>{fmtDateTime(a.opened_at)}</Text> },
    { key: 'cleared_at', header: t('Cleared'), width: pixel(140), renderCell: (a) => <Text type="body" hasTabularNumbers>{a.cleared_at ? fmtDateTime(a.cleared_at) : t('Still open')}</Text> },
  ];
}

/* ---------- Forecast ---------- */

const FIT: Record<ForecastFit, [string, BadgeVariant, string]> = {
  FITS: ['Fits', 'done', 'Even at the highest price per image, the plan is within what can be spent.'],
  MAY_FIT: ['May fit', 'waiting', 'It fits at the usual prices, but not if token-priced models charge their highest.'],
  DOES_NOT_FIT: ['Does not fit', 'blocked', 'The plan costs more than can be spent. Add funds, raise the allocation or plan fewer images.'],
};
const REASON: Record<string, string> = {
  NO_BALANCE: 'No console balance is recorded yet, so there is nothing to measure the plan against.',
  STALE_BALANCE: 'The console balance is too old to plan against. Record the figure the provider console shows now.',
  VIDEO_NOT_PRICED: 'Video is not priced yet, so video lines are not counted.',
  MODEL_NOT_ENABLED: 'This model is not turned on for generation.',
};
const reasonText = (r: string | null, t: Tx) => (r ? (REASON[r] ? t(REASON[r]) : r) : '');

/** A plan: how many usable images of which models. The API prices it against the balance and the allocation (API #122). */
function ForecastCard({ prices }: { prices: ReturnType<typeof usePrices> }) {
  const t = useT();
  return (
    <Card data-tour="usage-forecast">
      <CardHead title={t('What the balance can still make')} icon="chart" />
      <CardBody>
        {prices.isPending ? <SkeletonRows rows={3} />
          : prices.isError || !prices.data
            ? <Alert tone="waiting" title="Prices are not available">{t('{reason} No forecast is shown without prices.', { reason: isApiError(prices.error) ? prices.error.message : t('Try again later.') })}</Alert>
            : <ForecastForm prices={prices.data} />}
      </CardBody>
    </Card>
  );
}

function ForecastForm({ prices }: { prices: PriceList }) {
  const t = useT();
  // One line per model: the forecast prices a model, not a resolution.
  const models = [...new Map(prices.items.map((p) => [p.model, p])).values()];
  const [lines, setLines] = useState<ForecastLine[]>(() => (models[0] ? [{ model: models[0].model, kind: models[0].kind, count: 10 }] : []));
  const [counts, setCounts] = useState<string[]>(['10']);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Forecast | null>(null);
  const [checking, setChecking] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const labelOf = (model: string) => models.find((m) => m.model === model)?.label ?? model;

  const setLine = (i: number, patch: Partial<ForecastLine>, count?: string) => {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
    if (count !== undefined) setCounts((cs) => cs.map((c, j) => (j === i ? count : c)));
    setResult(null); setError('');
  };
  const add = () => {
    const next = models.find((m) => !lines.some((l) => l.model === m.model)) ?? models[0];
    setLines((ls) => [...ls, { model: next.model, kind: next.kind, count: 10 }]);
    setCounts((cs) => [...cs, '10']);
    setResult(null);
  };
  const remove = (i: number) => { setLines((ls) => ls.filter((_, j) => j !== i)); setCounts((cs) => cs.filter((_, j) => j !== i)); setResult(null); };

  const check = async () => {
    const bad = counts.findIndex((c) => !/^\d+$/.test(c.trim()) || Number(c) < 1 || Number(c) > 100000);
    if (bad >= 0) { setError(t('Enter how many images, from 1 to 100,000.')); return; }
    setChecking(true);
    try {
      setResult(await usageApi.forecast(lines.map((l, i) => ({ ...l, count: Number(counts[i]) }))));
    } catch (e) {
      if (notBuilt(e)) setUnavailable(true);
      else setError(isApiError(e) ? e.message : t('The plan could not be checked. Try again in a moment.'));
    } finally {
      setChecking(false);
    }
  };

  if (unavailable) {
    return <Alert tone="waiting" title="Forecasts are not available on this API yet">They come with the billing update (API #122). The balance and attempts below are still current.</Alert>;
  }
  if (!models.length) return <EmptyState icon="chart" title="No priced models" description="No model has a price yet, so no plan can be checked." />;

  return (
    <VStack gap={4}>
      <Text type="body">{t('Plan how many usable images you need of each model. The cost counts the retries that rejected images usually take.')}</Text>
      <VStack gap={3}>
        {lines.map((l, i) => (
          <HStack key={i} gap={3} vAlign="end" wrap="wrap">
            <Select label={t('Model')} value={l.model} onChange={(e) => { const m = models.find((x) => x.model === e.target.value); if (m) setLine(i, { model: m.model, kind: m.kind }); }}>
              {models.map((m) => <option key={m.model} value={m.model}>{m.kind === 'video' ? t('{label} (video)', { label: m.label }) : m.label}</option>)}
            </Select>
            <Input label={t('Usable images')} value={counts[i] ?? ''} onChange={(e) => setLine(i, {}, e.target.value)} />
            {lines.length > 1 && <Button variant="ghost" size="sm" icon="trash" tip={t('Remove {model}', { model: labelOf(l.model) })} aria-label={t('Remove {model}', { model: labelOf(l.model) })} onClick={() => remove(i)} />}
          </HStack>
        ))}
      </VStack>
      {error && <Alert tone="blocked" title="The plan was not checked">{error}</Alert>}
      <HStack gap={3} wrap="wrap">
        {lines.length < models.length && <Button variant="secondary" size="sm" icon="plus" onClick={add}>Add a model</Button>}
        <Button variant="primary" size="sm" loading={checking} disabled={!lines.length} onClick={() => void check()}>Check the plan</Button>
      </HStack>
      {result && <ForecastResult forecast={result} labelOf={labelOf} />}
    </VStack>
  );
}

/** A price or cost, or its usual-to-highest range. */
const rangeText = (t: Tx, lo: string | null, hi: string | null): string =>
  (lo == null ? t('Not priced') : hi && hi !== lo ? t('{low} to {high}', { low: fmtUsd(lo), high: fmtUsd(hi) }) : fmtUsd(lo));

function ForecastResult({ forecast: f, labelOf }: { forecast: Forecast; labelOf: (model: string) => string }) {
  const t = useT();
  const range = (lo: string | null, hi: string | null) => rangeText(t, lo, hi);
  const columns = useMemo<TableColumn<ForecastItem & { key: string }>[]>(() => [
    {
      key: 'model', header: t('Model'), width: proportional(2, { minWidth: 160 }),
      renderCell: (it) => (
        <VStack gap={0.5}>
          <Text type="body" wordBreak="break-word">{labelOf(it.model)}</Text>
          <Text type="supporting" color="secondary">{t(it.kind === 'video' ? '{n} usable videos' : '{n} usable images', { n: it.count })}</Text>
        </VStack>
      ),
    },
    {
      key: 'cost', header: t('Cost (USD)'), width: proportional(2, { minWidth: 160 }),
      renderCell: (it) => (it.status === 'AVAILABLE'
        ? (
          <VStack gap={0.5}>
            <Text type="body" hasTabularNumbers>{rangeText(t, it.cost, it.cost_max)}</Text>
            <Text type="supporting" color="secondary" hasTabularNumbers>{t(it.price_source === 'USAGE' ? '{price} an attempt · from confirmed bills' : '{price} an attempt · from the checked estimate', { price: rangeText(t, it.unit_price, it.unit_price_max) })}</Text>
          </VStack>
        )
        : <Text type="supporting" color="secondary" wordBreak="break-word">{reasonText(it.reason, t)}</Text>),
    },
    {
      key: 'affordable', header: t('This model alone'), width: proportional(2, { minWidth: 160 }),
      renderCell: (it) => (
        <Text type="body" hasTabularNumbers wordBreak="break-word">
          {it.affordable_max == null ? t('Not known')
            : it.affordable_min != null && it.affordable_min !== it.affordable_max
              ? t('{low} to {high} images', { low: it.affordable_min, high: it.affordable_max })
              : t('{n} images', { n: it.affordable_max })}
        </Text>
      ),
    },
  ], [labelOf, t]);
  const [word, tone, meaning] = f.fit ? FIT[f.fit] : ['Not known', 'neutral' as BadgeVariant, reasonText(f.reason, t)];

  return (
    <VStack gap={4} aria-label={t('Forecast result')}>
      <HStack gap={3} vAlign="center" wrap="wrap">
        <Badge variant={tone}>{word}</Badge>
        <Text type="body" wordBreak="break-word">{t(meaning)}</Text>
      </HStack>
      <Grid columns={{ minWidth: 200 }} gap={4}>
        <StatCard label="Plan costs" value={range(f.total_cost, f.total_cost_max)} note="At the usual price, and at the highest a token-priced model may charge." />
        <StatCard label="Can be spent" value={f.spendable != null ? fmtUsd(f.spendable) : t('Not known')}
          note={f.allocation_remaining != null ? t('The lower of the balance and the {amount} left this month.', { amount: fmtUsd(f.allocation_remaining) }) : 'Available to spend; no monthly cap is set.'} />
      </Grid>
      <Table<ForecastItem & { key: string }> data={f.items.map((it, i) => ({ ...it, key: `${it.model}-${i}` }))} columns={columns} idKey="key" density="balanced" dividers="rows" />
      <List listStyle="disc" density="compact">
        <ListItem label={<Text type="body" wordBreak="break-word">{t('Counts {n} extra attempts for every usable image, for rejected images that are made again.', { n: f.regeneration_allowance })}</Text>} />
        <ListItem label={<Text type="body" wordBreak="break-word">{f.balance_as_of
          ? t('Checked {date}, against the balance worked out at {balanceDate}. Nothing is reserved: each generation is priced again when it is made.', { date: fmtDateTime(f.as_of), balanceDate: fmtDateTime(f.balance_as_of) })
          : t('Checked {date}. Nothing is reserved: each generation is priced again when it is made.', { date: fmtDateTime(f.as_of) })}</Text>} />
        <ListItem label={<Text type="body" wordBreak="break-word">{t('"This model alone" counts are alternatives. They cannot be added together.')}</Text>} />
      </List>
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
