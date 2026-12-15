import { DEFAULT_PAGE_SIZE } from '@/lib/listState';
import { useSearchParams } from 'react-router-dom';
import { useUrlChoice, useUrlFilters } from '@/lib/urlState';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { DateInput } from '@/components/ui/fields';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@/components/ui/Text';
import { useQueryClient } from '@tanstack/react-query';
import { Icon, selectedIcon } from '@/components/ui/Icon';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { fieldMessagesOf, isApiError } from '@/api/errors';
import { Modal } from '@/components/ui/Overlay';
import {
  ALERT_KINDS, fmtUsd, fromMicros, toMicros, usageApi, type Attempt, type AttemptFilter, type Balance, type BalanceEntry, type BillingAlert,
  type Forecast, type ForecastFit, type ForecastLine, type PriceList,
} from '@/api/usage';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Input, Select } from '@/components/ui/Form';
import { Alert, EmptyState, ListArea, ListPager, PageHeader, ProgressBar, SkeletonRows } from '@/components/ui/Misc';
import { useToast } from '@/components/ui/Toast';
import { TERMS } from '@/config/help';
import { saveFile } from '@/lib/download';
import { fmtDateTime } from '@/lib/utils';
import { InDevelopment, QueryState, StatCard, useInDevelopment } from '@/pages/shared/ui';
import { AttemptStatusBadge, OUTCOME_LABEL, attemptsCsv, billedText, postHref, settingsOf } from './parts';
import { useAllocation, useAttemptPage, useBalance, useBillingAlerts, usePrices } from './useUsage';
import { shortId } from '@/pages/publications/publishRules';

/**
 * Usage and balance (NRC-44): the provider balance and what is held for
 * running generations, what the balance can still make under a chosen plan,
 * and every paid attempt with its estimate, bill and refund kept apart.
 * Nothing here adds funds or changes billing.
 */
export default function UsagePage(): ReactElement {
  const usageInDev = useInDevelopment('usage');
  const balance = useBalance(!usageInDev);
  const [params] = useSearchParams();
  const alertsView = params.get('view') === 'alerts';
  const prices = usePrices(!usageInDev && !alertsView);

  if (usageInDev) {
    return (
      <VStack gap={8}>
        <PageHeader title="Billing and usage" description="What AI generation cost, and what the balance can still make." />
        <InDevelopment feature="Usage and balance" description="Generation costs, the balance and forecasts are being built and will be available soon." />
      </VStack>
    );
  }

  // Billing alerts are their own page in the side menu (Praneeth, 14 Dec 2026): the same address with ?view=alerts.
  if (alertsView) {
    return (
      <VStack gap={8}>
        <PageHeader title="Billing alerts" description="Warnings about the balance: when it is low or its figure is old, and when a generation was refused for lack of funds." />
        <BillingAlerts />
      </VStack>
    );
  }

  return (
    <VStack gap={8}>
      <PageHeader title="Billing and usage" description="What AI generation cost, and what the balance can still make. Amounts are in US dollars." />
      <QueryState query={balance} what="the balance">
        {(b) => <BalanceSection balance={b} />}
      </QueryState>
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
export function ageText(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  if (h < 1) return `${Math.max(1, Math.floor(seconds / 60))} minutes`;
  if (h < 48) return h === 1 ? '1 hour' : `${h} hours`;
  return `${Math.floor(h / 24)} days`;
}

function BalanceSection({ balance: b }: { balance: Balance }) {
  const { can } = useAuth();
  const [recording, setRecording] = useState(false);
  const [capping, setCapping] = useState(false);
  const free = spendable(b);
  const low = free != null && free < toMicros(b.low_threshold);
  const exhausted = b.allocation != null && toMicros(b.allocation.remaining) <= 0n;
  const label = b.source === 'LIVE' ? 'Balance now' : b.source === 'SNAPSHOT' ? 'Last known balance' : 'Balance';

  return (
    <VStack gap={4}>
      {b.source === 'UNAVAILABLE' && (
        <Alert tone="waiting" title="The balance is not available">
          {b.provider} did not report a balance. Generation may still be refused if funds run out. Try again later, or ask an administrator to check the provider account.
        </Alert>
      )}
      {b.source === 'SNAPSHOT' && (
        <Alert tone="waiting" title="This balance is not current">
          It is the last figure {b.provider} reported{b.as_of ? `, on ${fmtDateTime(b.as_of)}` : ''}. Spending since then is not included, so no forecast count is shown.
        </Alert>
      )}
      {b.source === 'LIVE' && b.stale === true && (
        <Alert tone="waiting" title="The console balance is old">
          It was recorded {b.snapshot_age_seconds != null ? `${ageText(b.snapshot_age_seconds)} ago` : 'a while ago'}, so the amount may be out of date. Record the figure the provider console shows now.
        </Alert>
      )}
      {exhausted && (
        <Alert tone="blocked" title="This organisation's allocation is used up">
          New generations are refused until an administrator raises the allocation. Validation and checking still work and cost nothing.
        </Alert>
      )}
      {low && !exhausted && (
        <Alert tone="waiting" title="The balance is low">
          {fmtUsd(fromMicros(free))} can still be spent, below the {fmtUsd(b.low_threshold)} warning level. Ask an administrator to add funds before large video runs.
        </Alert>
      )}
      <Grid columns={{ minWidth: 200, repeat: 'fit' }} gap={4} data-tour="usage-balance">
        <StatCard label={label} value={b.amount != null ? fmtUsd(b.amount) : 'Not available'}
          note={b.as_of ? `${b.provider} · ${b.source === 'LIVE' ? 'reported' : 'as of'} ${fmtDateTime(b.as_of)}` : b.provider} />
        <StatCard label="Reserved" value={fmtUsd(b.reserved)} note="Held for generations still running; not billed yet."
          info={TERMS.usage.reserved.meaning} />
        {b.allocation && (
          <StatCard label="Allocation left" value={fmtUsd(b.allocation.remaining)}
            note={`Of ${fmtUsd(b.allocation.allocated)} for this organisation · ${fmtUsd(b.allocation.confirmed_used)} billed · ${fmtUsd(b.allocation.reserved)} reserved`}
            info={TERMS.usage.allocation.meaning} />
        )}
        <StatCard label="Can be spent now" value={free != null ? fmtUsd(fromMicros(free)) : 'Not known'}
          note={free == null ? 'Needs a current balance.'
            : b.safety_reserve ? `Balance less reservations and a ${fmtUsd(b.safety_reserve)} safety reserve, within the allocation.`
              : 'Balance less reservations, within the allocation.'}
          info={TERMS.usage.spendable.meaning} />
      </Grid>
      {(b.reconciled_at || (b.unconfirmed_since_snapshot ?? 0) > 0) && (
        <Text type="supporting" color="secondary">
          {b.reconciled_at ? `Checked against the provider's hourly usage report at ${fmtDateTime(b.reconciled_at)}.` : ''}
          {(b.unconfirmed_since_snapshot ?? 0) > 0 ? ` ${b.unconfirmed_since_snapshot} ${b.unconfirmed_since_snapshot === 1 ? 'generation is' : 'generations are'} counted at the estimate until the provider confirms the cost.` : ''}
        </Text>
      )}
      {b.provider_tokens != null && <Text type="supporting" color="secondary">{b.provider} also reports {b.provider_tokens} tokens. Tokens are the provider's own unit, not dollars.</Text>}
      {(b.recharge_url || can('membership:manage')) && (
        <HStack gap={3} vAlign="center" wrap="wrap">
          {b.recharge_url && (
            <Text type="body">Funds are added in the <Link href={b.recharge_url} target="_blank">provider console</Link>, not here.</Text>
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
  const t = useSession().context.tenant.tenant_id;
  const [kind, setKind] = useState<BalanceEntry['kind']>('SNAPSHOT');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!/^\d+(\.\d{1,2})?$/.test(amount.trim())) { setError('Enter an amount in dollars, like 50.00.'); return; }
    setSaving(true);
    try {
      await usageApi.recordBalance({ kind, amount: amount.trim(), note: note.trim() || null });
      await qc.invalidateQueries({ queryKey: ['usage', t] });
      toast('Balance recorded', 'done');
      onClose();
    } catch (e) {
      setError(fieldMessagesOf(e).amount ?? (isApiError(e) ? e.message : 'The balance was not recorded.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Record balance"
      footer={(<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={() => void save()}>Record</Button></>)}>
      <VStack gap={4}>
        <SegmentedControl label="What you are recording" value={kind} onChange={(v) => setKind(v as BalanceEntry['kind'])}>
          <SegmentedControlItem value="SNAPSHOT" label="Console balance" icon={kind === 'SNAPSHOT' ? selectedIcon('dollar') : <Icon name="dollar" />} />
          <SegmentedControlItem value="TOP_UP" label="Funds added" icon={kind === 'TOP_UP' ? selectedIcon('up-circle') : <Icon name="up-circle" />} />
        </SegmentedControl>
        <Input label="Amount (USD)" required value={amount} placeholder="50.00" error={error || undefined}
          info={kind === 'SNAPSHOT' ? 'The balance the provider console shows now, in US dollars.' : 'The funds added since the last console balance, in US dollars.'}
          onChange={(e) => { setAmount(e.target.value); setError(''); }} />
        <Input label="Note" plain value={note} onChange={(e) => setNote(e.target.value)} />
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
  const t = useSession().context.tenant.tenant_id;
  const current = useAllocation();
  const [amount, setAmount] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState<'save' | 'remove' | null>(null);
  const a = current.data;
  const value = amount ?? (a?.amount != null ? fromMicros(toMicros(a.amount)) : '');

  const send = async (next: string | null) => {
    if (next != null && !/^\d+(\.\d{1,2})?$/.test(next.trim())) { setError('Enter an amount in dollars, like 25.00.'); return; }
    setSaving(next == null ? 'remove' : 'save');
    try {
      await usageApi.setAllocation(next == null ? null : next.trim());
      await qc.invalidateQueries({ queryKey: ['usage', t] });
      toast(next == null ? 'Monthly cap removed' : 'Monthly cap saved', 'done');
      onClose();
    } catch (e) {
      setError(fieldMessagesOf(e).amount ?? (isApiError(e) ? e.message : 'The cap was not saved.'));
    } finally {
      setSaving(null);
    }
  };

  return (
    <Modal open onClose={onClose} title="Monthly allocation"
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
            <Text type="body">A cap on what this organisation's generations may cost this month. A new generation is refused when its highest price is more than what is left. Checking posts is never capped.</Text>
            <MetadataList aria-label="This month">
              <MetadataListItem label="Cap">{a.amount != null ? fmtUsd(a.amount) : 'No cap'}</MetadataListItem>
              <MetadataListItem label="Billed this month">{fmtUsd(a.billed)}</MetadataListItem>
              <MetadataListItem label="Reserved">{fmtUsd(a.reserved)}</MetadataListItem>
              <MetadataListItem label="Left this month">{a.remaining != null ? fmtUsd(a.remaining) : 'Not capped'}</MetadataListItem>
              {a.set_at && <MetadataListItem label="Last set">{fmtDateTime(a.set_at)}{a.set_by ? ` by ${a.set_by}` : ''}</MetadataListItem>}
            </MetadataList>
            <Input label="Monthly cap (USD)" value={value} placeholder="25.00" error={error || undefined}
              info="The most to spend each month, in US dollars. It counts from the first of the month, including generations already billed."
              onChange={(e) => { setAmount(e.target.value); setError(''); }} />
          </VStack>
        )}
    </Modal>
  );
}

/* ---------- Billing alerts ---------- */

/** The space a page of alerts takes (list header and up to 10 rows), so an empty list sits in its middle. */
const emptyHeight = 44 + 10 * 52;

/** No alerts: the message in the middle of the card, its bell ringing once as it shows (Praneeth, 15 Dec 2026). */
function AlertsEmpty({ title, description, height }: { title: string; description: string; height: number }): ReactElement {
  return (
    <VStack minHeight={height} hAlign="center" vAlign="center">
      <EmptyState icon="bell" ring title={title} description={description} />
    </VStack>
  );
}

const ALERT_WORDS: Record<string, { label: string; tone: BadgeVariant; text: (a: BillingAlert) => string }> = {
  LOW_BALANCE: { label: 'Low balance', tone: 'waiting', text: (a) => `What was left after running generations fell to ${a.amount ? fmtUsd(a.amount) : 'the warning level'}. Add funds in the provider console, then record the new balance.` },
  STALE_SNAPSHOT: { label: 'Balance figure is old', tone: 'waiting', text: () => 'The console balance was recorded too long ago to trust. Record the figure the provider console shows now.' },
  RECHARGE_NEEDED: { label: 'Recharge needed', tone: 'blocked', text: () => 'The provider refused a generation for lack of funds. Add funds in its console, then record the new balance.' },
  UNCONFIRMED_USAGE: { label: 'Costs not confirmed', tone: 'neutral', text: (a) => `${a.count ?? 'Some'} ${a.count === 1 ? 'generation was' : 'generations were'} not yet confirmed by the provider's usage report. They count at their estimate until it does.` },
};
const alertWords = (a: BillingAlert) => ALERT_WORDS[a.kind] ?? { label: a.kind.replace(/_/g, ' ').toLowerCase(), tone: 'neutral', text: () => '' };

const ALERT_KEYS = ['alert_state', 'alert_kind', 'alert_q', 'alert_order'] as const;

/** The page sizes each list offers, as words for the address. */
const ALERT_SIZE_WORDS = ['10', '25', '50'] as const;
const ATTEMPT_SIZE_WORDS = ['10', '20', '30', '50'] as const;

/** The billing alerts the hourly usage report opens and clears (API #122). Hidden on an API without them. */
function BillingAlerts() {
  const q = useBillingAlerts();
  const [raw, setRaw] = useUrlFilters(ALERT_KEYS, []);
  const [page, setPage] = useState(1);
  // The page size is in the address too, so a reload keeps it (as every list does; review of #65).
  const [sizeWord, setSizeWord] = useUrlChoice('alerts_size', '10', ALERT_SIZE_WORDS);
  const size = Number(sizeWord);
  const setSize = (n: number) => setSizeWord(String(n) as (typeof ALERT_SIZE_WORDS)[number]);
  const set = (patch: Partial<Record<(typeof ALERT_KEYS)[number], string | undefined>>) => { setRaw(patch); setPage(1); };
  const columns = useMemo(() => alertColumns(), []);
  if (q.isError && notBuilt(q.error)) return null;

  const all = q.data ?? [];
  const search = (raw.alert_q ?? '').trim().toLowerCase();
  const rows = all
    .filter((a) => (raw.alert_state === 'open' ? a.cleared_at == null : raw.alert_state === 'cleared' ? a.cleared_at != null : true)
      && (!raw.alert_kind || a.kind === raw.alert_kind)
      && (!search || `${alertWords(a).label} ${alertWords(a).text(a)}`.toLowerCase().includes(search)))
    .sort((x, y) => (raw.alert_order === 'oldest' ? x.opened_at.localeCompare(y.opened_at) : y.opened_at.localeCompare(x.opened_at)))
    // Open alerts stay on top in either order.
    .sort((x, y) => Number(x.cleared_at != null) - Number(y.cleared_at != null));
  const shown = rows.slice((page - 1) * size, page * size);
  const open = all.filter((a) => a.cleared_at == null).length;

  return (
    <Card data-tour="usage-alerts">
      <CardHead title={open ? `Billing alerts · ${open} open` : 'Billing alerts'} icon="bell" />
      <CardBody>
        <Grid columns={{ minWidth: 180 }} gap={3}>
          <Input label="Search alerts" plain value={raw.alert_q ?? ''} placeholder="Words in the alert" onChange={(e) => set({ alert_q: e.target.value || undefined })} />
          <Select label="State" plain value={raw.alert_state ?? 'all'} onChange={(e) => set({ alert_state: e.target.value === 'all' ? undefined : e.target.value })}>
            <option value="all">Open and cleared</option>
            <option value="open">Open</option>
            <option value="cleared">Cleared</option>
          </Select>
          <Select label="Kind" plain value={raw.alert_kind ?? 'all'} onChange={(e) => set({ alert_kind: e.target.value === 'all' ? undefined : e.target.value })}>
            <option value="all">All kinds</option>
            {ALERT_KINDS.map((k) => <option key={k} value={k}>{ALERT_WORDS[k].label}</option>)}
          </Select>
          <Select label="Order" plain value={raw.alert_order ?? 'newest'} onChange={(e) => set({ alert_order: e.target.value === 'newest' ? undefined : e.target.value })}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </Select>
        </Grid>
        <ListArea pageSize={size}
          pager={<ListPager page={page} pageSize={size} total={rows.length} what="alerts" onPage={setPage} onPageSize={(n) => { setSize(n); setPage(1); }} sizes={ALERT_SIZE_WORDS.map(Number)} />}>
          <QueryState query={q} what="billing alerts"
            empty={<AlertsEmpty title="No billing alerts" description="The hourly usage report opens one when the balance is low or old, or a generation was refused for lack of funds." height={emptyHeight} />}>
            {() => (shown.length
              ? <Table<BillingAlert> data={shown} columns={columns} idKey="id" density="balanced" dividers="rows" />
              : <AlertsEmpty title={all.length ? 'No alerts match' : 'No billing alerts'} height={emptyHeight}
                  description={all.length ? 'Change the search or filters to see more.' : 'The hourly usage report opens one when the balance is low or old, or a generation was refused for lack of funds.'} />)}
          </QueryState>
        </ListArea>
      </CardBody>
    </Card>
  );
}

function alertColumns(): TableColumn<BillingAlert>[] {
  return [
    {
      key: 'kind', header: 'Alert', width: proportional(3, { minWidth: 240 }),
      renderCell: (a) => (
        <VStack gap={1} hAlign="start">
          <HStack gap={2} wrap="wrap">
            <Badge variant={a.cleared_at == null ? alertWords(a).tone : 'neutral'}>{a.cleared_at == null ? 'Open' : 'Cleared'}</Badge>
            <Text type="body" weight="semibold">{alertWords(a).label}</Text>
          </HStack>
          <Text type="supporting" color="secondary" wordBreak="break-word">{alertWords(a).text(a)}</Text>
        </VStack>
      ),
    },
    { key: 'opened_at', header: 'Opened', width: pixel(140), renderCell: (a) => <Text type="body" hasTabularNumbers>{fmtDateTime(a.opened_at)}</Text> },
    { key: 'cleared_at', header: 'Cleared', width: pixel(140), renderCell: (a) => <Text type="body" hasTabularNumbers>{a.cleared_at ? fmtDateTime(a.cleared_at) : 'Still open'}</Text> },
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
const reasonText = (r: string | null) => (r ? REASON[r] ?? r : '');

/**
 * Cost calculator (Praneeth, 14 Dec 2026): the plan on the left, the answer on the right. A plan is how many
 * finished images of which models; the API prices it against the balance and the allocation (API #122).
 * The answer is worked out again as the plan changes, so there is no button to press.
 */
function ForecastCard({ prices }: { prices: ReturnType<typeof usePrices> }) {
  return (
    <Card data-tour="usage-forecast" aria-label="Cost calculator">
      <CardHead title="Cost calculator" icon="dollar"
        info="Choose the models and how many finished images you need. The cost counts the retries that rejected images usually take." />
      <CardBody>
        {prices.isPending ? <SkeletonRows rows={3} />
          : prices.isError || !prices.data
            ? <Alert tone="waiting" title="Prices are not available">{isApiError(prices.error) ? prices.error.message : 'Try again later.'} No cost is shown without prices.</Alert>
            : <ForecastForm prices={prices.data} />}
      </CardBody>
    </Card>
  );
}

const moneyRange = (lo: string | null, hi: string | null) => (lo == null ? 'Not priced' : hi && hi !== lo ? `${fmtUsd(lo)} to ${fmtUsd(hi)}` : fmtUsd(lo));

function ForecastForm({ prices }: { prices: PriceList }) {
  // One line per model: the forecast prices a model, not a resolution.
  const models = [...new Map(prices.items.map((p) => [p.model, p])).values()];
  const [lines, setLines] = useState<ForecastLine[]>(() => (models[0] ? [{ model: models[0].model, kind: models[0].kind, count: 10 }] : []));
  const [counts, setCounts] = useState<string[]>(['10']);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Forecast | null>(null);
  const [checking, setChecking] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const labelOf = (model: string) => models.find((m) => m.model === model)?.label ?? model;
  const valid = counts.every((c) => /^\d+$/.test(c.trim()) && Number(c) >= 1 && Number(c) <= 100000);

  // The plan is priced a moment after its last change; a newer change drops the older answer.
  useEffect(() => {
    if (!lines.length || !valid || unavailable) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      setChecking(true);
      usageApi.forecast(lines.map((l, i) => ({ ...l, count: Number(counts[i]) })))
        .then((r) => { if (live) { setResult(r); setError(''); } })
        .catch((e: unknown) => {
          if (!live) return;
          if (notBuilt(e)) setUnavailable(true);
          else setError(isApiError(e) ? e.message : 'The cost could not be worked out. Try again in a moment.');
        })
        .finally(() => { if (live) setChecking(false); });
    }, 400);
    return () => { live = false; clearTimeout(timer); };
  }, [lines, counts, valid, unavailable]);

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

  if (unavailable) {
    return <Alert tone="waiting" title="The cost calculator is not available on this API yet">It comes with the billing update (API #122). The balance and attempts are still current.</Alert>;
  }
  if (!models.length) return <EmptyState icon="chart" title="No priced models" description="No model has a price yet, so no cost can be worked out." />;

  return (
    <Grid columns={{ minWidth: 340, max: 2 }} gap={6} align="start">
      <VStack gap={4}>
        {lines.map((l, i) => {
          const it = result?.items[i];
          return (
            <HStack key={i} gap={3} vAlign="end" wrap="wrap">
              <VStack width={220} maxWidth="100%">
                <Select label="Model" plain value={l.model} onChange={(e) => { const m = models.find((x) => x.model === e.target.value); if (m) setLine(i, { model: m.model, kind: m.kind }); }}>
                  {models.map((m) => <option key={m.model} value={m.model}>{m.label}{m.kind === 'video' ? ' (video)' : ''}</option>)}
                </Select>
              </VStack>
              <VStack width={130} maxWidth="100%">
                <Input label={l.kind === 'video' ? 'Videos needed' : 'Images needed'} plain value={counts[i] ?? ''} onChange={(e) => setLine(i, {}, e.target.value)} />
              </VStack>
              {lines.length > 1 && <Button variant="ghost" size="sm" icon="trash" iconOnly tip={`Remove ${labelOf(l.model)}`} aria-label={`Remove ${labelOf(l.model)}`} onClick={() => remove(i)} />}
              <StackItem size="fill">
                <VStack gap={0.5} hAlign="end">
                  {!it ? <Text type="supporting" color="secondary">{checking ? 'Working it out' : ''}</Text>
                    : it.status === 'AVAILABLE' ? (
                      <>
                        <Text type="body" weight="semibold" hasTabularNumbers>{moneyRange(it.cost, it.cost_max)}</Text>
                        <Text type="supporting" color="secondary" hasTabularNumbers>{moneyRange(it.unit_price, it.unit_price_max)} an attempt</Text>
                        {it.affordable_max != null && (
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            Balance makes {it.affordable_min != null && it.affordable_min !== it.affordable_max ? `${it.affordable_min} to ${it.affordable_max}` : it.affordable_max} images
                          </Text>
                        )}
                      </>
                    ) : <Text type="supporting" color="secondary" wordBreak="break-word">{reasonText(it.reason)}</Text>}
                </VStack>
              </StackItem>
            </HStack>
          );
        })}
        {!valid && <Alert tone="blocked" title="Enter a whole number">How many you need, from 1 to 100,000.</Alert>}
        {error && <Alert tone="blocked" title="The cost was not worked out">{error}</Alert>}
        {lines.length < models.length && <HStack><Button variant="secondary" size="sm" icon="plus" onClick={add}>Add a model</Button></HStack>}
      </VStack>
      <ForecastAnswer forecast={result} checking={checking} />
    </Grid>
  );
}

/** The answer beside the plan: what it costs, how much of the spendable money that is, and whether it fits. */
function ForecastAnswer({ forecast: f, checking }: { forecast: Forecast | null; checking: boolean }) {
  if (!f) {
    return (
      <AxCard variant="muted" padding={4} aria-label="Plan cost">
        <Text type="body" color="secondary">{checking ? 'Working out the cost' : 'The cost shows here once the plan is complete.'}</Text>
      </AxCard>
    );
  }
  const [word, tone, meaning] = f.fit ? FIT[f.fit] : ['Not known', 'neutral' as BadgeVariant, reasonText(f.reason)];
  const top = Number(f.total_cost_max ?? f.total_cost);
  const spendable = f.spendable != null ? Number(f.spendable) : null;
  const share = spendable && Number.isFinite(top) ? Math.min(100, Math.round((top / spendable) * 100)) : null;
  const unpriced = f.items.filter((it) => it.status !== 'AVAILABLE').length;
  return (
    <AxCard variant="muted" padding={4} aria-label="Plan cost">
      <VStack gap={3}>
        <VStack gap={1}>
          <Text type="supporting" color="secondary">This plan costs</Text>
          <Heading level={2}>{moneyRange(f.total_cost, f.total_cost_max)}</Heading>
        </VStack>
        {share != null && <ProgressBar value={share} ariaLabel="Share of what can be spent" />}
        <Text type="supporting" color="secondary" wordBreak="break-word">
          {f.spendable == null ? 'What can be spent is not known.'
            : share != null ? `About ${share}% of the ${fmtUsd(f.spendable)} you can spend now.` : `You can spend ${fmtUsd(f.spendable)} now.`}
        </Text>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Badge variant={tone}>{word}</Badge>
          <Text type="supporting" wordBreak="break-word">{meaning}</Text>
        </HStack>
        <Text type="supporting" color="secondary" wordBreak="break-word">
          {unpriced > 0 ? `${unpriced} ${unpriced === 1 ? 'model is' : 'models are'} not priced, so not counted. ` : ''}
          Counts {f.regeneration_allowance} extra attempts for every usable image. Nothing is reserved: each generation is priced again when it is made.
        </Text>
      </VStack>
    </AxCard>
  );
}

/* ---------- Attempts ---------- */

/** A YYYY-MM-DD date, as the Astryx DateInput reads and writes it. */
type ISODateString = `${number}${number}${number}${number}-${number}${number}-${number}${number}`;

const ATTEMPT_KEYS = ['from', 'to', 'model', 'creative_id'] as const;

function Attempts() {
  const { context } = useSession();
  const { toast } = useToast();
  const prices = usePrices();
  // The filters are in the address, so Back and a refresh keep them.
  const [raw, setRaw] = useUrlFilters(ATTEMPT_KEYS, ['from', 'to']);
  const filter: Omit<AttemptFilter, 'cursor' | 'from' | 'to'> & { from?: ISODateString; to?: ISODateString } = {
    ...raw, from: raw.from as ISODateString | undefined, to: raw.to as ISODateString | undefined,
  };
  const [exporting, setExporting] = useState(false);
  // GET /usage/attempts pages with a cursor: the cursors of the pages seen so far, for this filter (the first is null).
  // Rows a page holds: 10, 20, 30 or 50 like every list (Praneeth, 15 Dec 2026); the API takes it as limit.
  // In the address, so a reload or a shared link keeps it (review of #65).
  const [sizeWord, setSizeWord] = useUrlChoice('attempts_size', String(DEFAULT_PAGE_SIZE) as (typeof ATTEMPT_SIZE_WORDS)[number], ATTEMPT_SIZE_WORDS);
  const size = Number(sizeWord);
  const setSize = (n: number) => setSizeWord(String(n) as (typeof ATTEMPT_SIZE_WORDS)[number]);
  const sized = { ...filter, limit: size };
  const filterKey = JSON.stringify(sized);
  const [paging, setPaging] = useState<{ key: string; cursors: (string | null)[] }>({ key: filterKey, cursors: [null] });
  const cursors = paging.key === filterKey ? paging.cursors : [null];
  const first = useAttemptPage(sized, null);
  const q = useAttemptPage(sized, cursors[cursors.length - 1]);
  const rows = q.data?.items ?? [];
  const totals = first.data?.totals;
  const next = q.data?.next_cursor ?? null;
  // Read the next page ahead (same key as when it opens), so Next turns on only when it has rows (14 Dec 2026).
  const ahead = useAttemptPage(sized, next, next != null);
  const hasMore = next != null && !ahead.isPlaceholderData && (ahead.data?.items.length ?? 0) > 0;
  const toPage = (n: number) => setPaging({
    key: filterKey,
    cursors: n > cursors.length ? (hasMore && next ? [...cursors, next] : cursors) : cursors.slice(0, Math.max(1, n)),
  });
  const pageSize = size;
  const columns = useMemo(() => attemptColumns(), []);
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
      toast('The statement could not be downloaded', 'blocked', isApiError(e) ? e.message : 'Try again in a moment.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Card data-tour="usage-attempts">
      <CardHead title="Generation attempts" icon="clock">
        <Button variant="secondary" size="sm" icon="dl" data-tour="usage-download" tip="Save every attempt in the dates and filters you chose as a CSV file. It is not limited to the rows shown." loading={exporting} disabled={!totals?.attempts} onClick={() => void exportCsv()}>Download CSV</Button>
      </CardHead>
      <CardBody>
        {totals && (
          <VStack gap={2} aria-label="Totals for the filtered attempts">
            <Grid columns={{ minWidth: 170, repeat: 'fit' }} gap={3}>
              {([['Attempts', String(totals.attempts)], ['Billed', fmtUsd(totals.confirmed)], ['Refunded', fmtUsd(totals.refunded)],
                ['Reserved, not billed yet', fmtUsd(totals.reserved)], ['Estimated before requests', fmtUsd(totals.estimated)]] as const).map(([label, value]) => (
                <AxCard key={label} variant="muted" padding={3}>
                  <VStack gap={0.5}>
                    <Text type="supporting" color="secondary">{label}</Text>
                    <Text type="large" weight="semibold" hasTabularNumbers>{value}</Text>
                  </VStack>
                </AxCard>
              ))}
            </Grid>
            {totals.unknown > 0 && (
              <Text type="supporting" color="secondary" wordBreak="break-word">
                Billing unknown for {totals.unknown} {totals.unknown === 1 ? 'attempt' : 'attempts'}: not in the billed total until the provider confirms.
              </Text>
            )}
          </VStack>
        )}

        <Grid columns={{ minWidth: 180 }} gap={3} data-tour="usage-filters">
          <DateInput label="From" plain value={filter.from} max={filter.to} onChange={(v) => set({ from: v })} width="100%" />
          <DateInput label="To" plain value={filter.to} min={filter.from} onChange={(v) => set({ to: v })} width="100%" />
          <Select label="Model" plain value={filter.model ?? 'all'} onChange={(e) => set({ model: e.target.value === 'all' ? undefined : e.target.value })}>
            <option value="all">All models</option>
            {models.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </Select>
          <Input label="Post" plain value={filter.creative_id ?? ''} placeholder="Post ID" onChange={(e) => set({ creative_id: e.target.value.trim() || undefined })} />
        </Grid>

        <ListArea pageSize={pageSize}
          pager={q.isSuccess && rows.length > 0 ? (
            <ListPager page={cursors.length} pageSize={pageSize} shown={rows.length} hasMore={hasMore} what="attempts"
              onPage={toPage} onPageSize={setSize} />
          ) : null}>
          <QueryState query={q} what="generation attempts"
            empty={<EmptyState icon="dollar" title="No attempts" description="No paid generation matches these filters. Checking posts never costs anything." />}>
            {() => (rows.length
              ? <Table<Attempt> data-tour="usage-table" data={rows} columns={columns} idKey="attempt_id" density="balanced" dividers="rows" />
              : <EmptyState icon="dollar" title="No attempts" description="No paid generation matches these filters. Checking posts never costs anything." />)}
          </QueryState>
        </ListArea>
      </CardBody>
    </Card>
  );
}

function attemptColumns(): TableColumn<Attempt>[] {
  return [
    { key: 'created_at', header: 'When', width: pixel(120), renderCell: (a) => <Text type="body" hasTabularNumbers>{fmtDateTime(a.created_at)}</Text> },
    {
      key: 'creative_id', header: 'Post', width: proportional(2, { minWidth: 160 }),
      renderCell: (a) => (
        <VStack gap={0.5} hAlign="start">
          <Link href={postHref(a)}>Post {shortId(a.creative_id)} · version {a.creative_version}</Link>
          <Text type="supporting" color="secondary" wordBreak="break-word">{a.workflow === 'VALIDATION_ONLY' ? 'AI fix of a client post' : 'Create with AI'} · {OUTCOME_LABEL[a.outcome]}</Text>
        </VStack>
      ),
    },
    {
      key: 'model', header: 'Model and settings', width: proportional(2, { minWidth: 180 }),
      renderCell: (a) => (
        <VStack gap={0.5}>
          <Text type="body" wordBreak="break-word">{a.model_label}</Text>
          <Text type="supporting" color="secondary">{settingsOf(a)}</Text>
        </VStack>
      ),
    },
    { key: 'status', header: 'State', width: pixel(190), renderCell: (a) => <AttemptStatusBadge value={a.status} /> },
    {
      key: 'amounts', header: 'Billed (USD)', align: 'end', width: proportional(1, { minWidth: 170 }),
      renderCell: (a) => (
        <VStack gap={0.5} hAlign="end">
          <Text type="body" weight={a.status === 'CONFIRMED' && a.confirmed != null ? 'semibold' : undefined}
            color={a.status === 'CONFIRMED' && a.confirmed != null ? undefined : 'secondary'} hasTabularNumbers>{billedText(a)}</Text>
          <Text type="supporting" color="secondary" hasTabularNumbers wordBreak="break-word">
            Estimated {fmtUsd(a.estimated)}{a.refunded ? ` · refunded ${fmtUsd(a.refunded)}` : ''}
            {a.confirmed != null && a.confirmed !== a.estimated && a.status === 'CONFIRMED' ? ' · differs from the estimate' : ''}
          </Text>
        </VStack>
      ),
    },
  ];
}
