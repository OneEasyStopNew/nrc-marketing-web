import { z } from 'zod';
import { stagingLabel } from '@/lib/utils';
import { http, requestWithMeta } from './http';

/**
 * Generation usage, balance and forecasts (NRC-44; backend NRC-42/NRC-43).
 *
 * Contract: Prabhu's API PR #83 (balance, console entries, attempts, prices) and
 * Firoz's API PR #122 on top of it (available to spend, reconciliation, billing
 * alerts, the monthly allocation and forecasts). Both are open; everything #122
 * adds is read as optional, so the page still loads on an API with only #83.
 * The page stays gated (config/inDevelopment.ts, usage) until they merge.
 *
 * Money is a decimal string in the provider's currency (USD for the Higgsfield
 * API), never a float, so totals and exported statements match the backend to
 * the cent. Estimated, reserved, confirmed and refunded amounts are separate
 * fields and are never added together as if they were the same thing.
 */

const isoDateTime = z.iso.datetime({ offset: true });
/** A non-negative decimal amount with up to 6 places, e.g. "0.04". */
const Money = z.string().regex(/^\d+(\.\d{1,6})?$/);

/** Where the balance figure comes from. Only LIVE may be worded as the current balance. */
export const BalanceSource = z.enum(['LIVE', 'SNAPSHOT', 'UNAVAILABLE']);
export type BalanceSource = z.infer<typeof BalanceSource>;

const BalanceSchema = z.object({
  provider: z.string(),
  currency: z.literal('USD'),
  source: BalanceSource,
  /** Provider balance; null when unavailable. */
  amount: Money.nullable(),
  /** When the provider reported it. */
  as_of: isoDateTime.nullable(),
  /** Held for generations that are running and not yet billed. */
  reserved: Money,
  /** This organisation's share of the provider balance, when one is set. */
  allocation: z.object({
    allocated: Money,
    confirmed_used: Money,
    reserved: Money,
    remaining: Money,
  }).nullable(),
  /** Below this the page warns that the balance is low. */
  low_threshold: Money,
  /** A provider-console link for adding funds, only when an administrator approved one. */
  recharge_url: z.url().nullable(),
  /** Tokens, only when the provider reports them itself. */
  provider_tokens: z.number().nullable(),
  /* API #122 (optional, so an API with only #83 still loads). */
  /** amount − reserved − safety_reserve, never below zero; null when nothing is recorded. */
  available_to_spend: Money.nullable().optional(),
  /** Kept back from available_to_spend (a setting). */
  safety_reserve: Money.optional(),
  /** The console figure is older than the allowed age; null when nothing is recorded. */
  stale: z.boolean().nullable().optional(),
  snapshot_age_seconds: z.number().int().nullable().optional(),
  /** When the hourly usage reconciliation last worked out this balance. */
  reconciled_at: isoDateTime.nullable().optional(),
  /** Generations billed since the console figure whose cost the provider has not confirmed yet. */
  unconfirmed_since_snapshot: z.number().int().optional(),
});
export type Balance = z.infer<typeof BalanceSchema>;

export const AttemptStatus = z.enum(['RESERVED', 'CONFIRMED', 'REFUNDED', 'FAILED', 'UNKNOWN']);
export type AttemptStatus = z.infer<typeof AttemptStatus>;
export const AttemptOutcome = z.enum(['USED', 'REJECTED_BY_VALIDATION', 'REPLACED', 'DISCARDED', 'NO_OUTPUT']);
export type AttemptOutcome = z.infer<typeof AttemptOutcome>;

const AttemptSchema = z.object({
  attempt_id: z.string(),
  created_at: isoDateTime,
  creative_id: z.string(),
  creative_version: z.number().int(),
  study_title: z.string().transform(stagingLabel),
  /** AI_CREATE: a post made with AI. VALIDATION_ONLY: a paid AI fix of a client's own post. */
  workflow: z.enum(['AI_CREATE', 'VALIDATION_ONLY']),
  kind: z.enum(['image', 'video']),
  model: z.string(),
  model_label: z.string(),
  settings: z.object({
    resolution: z.string(),
    count: z.number().int(),
    duration_s: z.number().nullable(),
    audio: z.boolean(),
  }),
  status: AttemptStatus,
  /** What was expected before the request. */
  estimated: Money,
  /** What the provider billed; null until reconciled. */
  confirmed: Money.nullable(),
  /** Returned by the provider, when it refunded. */
  refunded: Money.nullable(),
  reconciled_at: isoDateTime.nullable(),
  outcome: AttemptOutcome,
  requested_by: z.string(),
});
export type Attempt = z.infer<typeof AttemptSchema> & Record<string, unknown>;

const AttemptPageSchema = z.object({
  items: z.array(AttemptSchema),
  next_cursor: z.string().nullable(),
  /** Totals for the whole filtered range, not only this page. */
  totals: z.object({
    attempts: z.number().int(),
    estimated: Money,
    reserved: Money,
    confirmed: Money,
    refunded: Money,
    /** Attempts whose billed amount is not known yet. */
    unknown: z.number().int(),
  }),
});
export type AttemptPage = z.infer<typeof AttemptPageSchema>;

/** Price of one model setting, per image or per second of video. */
const PriceSchema = z.object({
  model: z.string(),
  label: z.string(),
  kind: z.enum(['image', 'video']),
  resolution: z.string(),
  /** Per image, or per second of video. */
  unit_price: Money,
  /** Extra per second when audio is on (video only). */
  audio_unit_price: Money.nullable(),
  /** Video lengths the model accepts, in seconds. */
  durations_s: z.array(z.number()).nullable(),
});
export type Price = z.infer<typeof PriceSchema>;

const PriceListSchema = z.object({
  currency: z.literal('USD'),
  as_of: isoDateTime,
  items: z.array(PriceSchema),
});
export type PriceList = z.infer<typeof PriceListSchema>;

export interface AttemptFilter {
  from?: string;
  to?: string;
  model?: string;
  creative_id?: string;
  cursor?: string | null;
  /** Rows a page holds (API default 50, at most 200). */
  limit?: number;
}

const qs = (f: AttemptFilter): string => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

/** A figure an admin copies from the provider console (API PR 83): the balance shown, or funds added since. */
export interface BalanceEntry { kind: 'SNAPSHOT' | 'TOP_UP'; amount: string; note: string | null }
const BalanceEntryRead = z.object({ id: z.string(), kind: z.enum(['SNAPSHOT', 'TOP_UP']), amount: z.string() }).passthrough();

/* ---------- Billing alerts, allocation and forecasts (API #122) ---------- */

/** LOW_BALANCE, STALE_SNAPSHOT, RECHARGE_NEEDED, UNCONFIRMED_USAGE. Read as text, so a new kind still shows. */
export const ALERT_KINDS = ['LOW_BALANCE', 'STALE_SNAPSHOT', 'RECHARGE_NEEDED', 'UNCONFIRMED_USAGE'] as const;
const BillingAlertSchema = z.object({
  id: z.string(),
  kind: z.string(),
  opened_at: isoDateTime,
  cleared_at: isoDateTime.nullable(),
  /** LOW_BALANCE only: what was left when it opened. */
  amount: Money.nullable(),
  /** UNCONFIRMED_USAGE only: generations unconfirmed when it opened. */
  count: z.number().int().nullable(),
});
export type BillingAlert = z.infer<typeof BillingAlertSchema> & Record<string, unknown>;
/** Open alerts first, then the most recently cleared (at most 50). */
const BillingAlertListSchema = z.object({ items: z.array(BillingAlertSchema) });

const AllocationSchema = z.object({
  /** The monthly cap; null when none is set. */
  amount: Money.nullable(),
  period: z.string(),
  period_start: isoDateTime,
  billed: Money,
  reserved: Money,
  /** amount − billed − reserved, never below zero; null with no cap. */
  remaining: Money.nullable(),
  set_by: z.string().nullable(),
  set_at: isoDateTime.nullable(),
});
export type Allocation = z.infer<typeof AllocationSchema>;

export const ForecastFit = z.enum(['FITS', 'MAY_FIT', 'DOES_NOT_FIT']);
export type ForecastFit = z.infer<typeof ForecastFit>;
const ForecastItemSchema = z.object({
  kind: z.enum(['image', 'video']),
  model: z.string(),
  count: z.number().int(),
  status: z.string(),
  /** NO_BALANCE, STALE_BALANCE, VIDEO_NOT_PRICED or MODEL_NOT_ENABLED. */
  reason: z.string().nullable(),
  unit_price: Money.nullable(),
  /** Highest price per attempt: the per-image cap for a token-priced model. */
  unit_price_max: Money.nullable(),
  /** USAGE: this organisation's confirmed generations. PINNED: the checked estimate. */
  price_source: z.string().nullable(),
  price_as_of: isoDateTime.nullable(),
  cost: Money.nullable(),
  cost_max: Money.nullable(),
  /** Usable images of this model alone, at the highest and at the usual price. */
  affordable_min: z.number().int().nullable(),
  affordable_max: z.number().int().nullable(),
});
export type ForecastItem = z.infer<typeof ForecastItemSchema> & Record<string, unknown>;
const ForecastSchema = z.object({
  provider: z.string(),
  status: z.string(),
  reason: z.string().nullable(),
  as_of: isoDateTime,
  balance_as_of: isoDateTime.nullable(),
  available_to_spend: Money.nullable(),
  allocation_remaining: Money.nullable(),
  /** The lower of available_to_spend and allocation_remaining. */
  spendable: Money.nullable(),
  /** Extra attempts counted per usable image ("0.5": one regeneration in two). */
  regeneration_allowance: z.string(),
  total_cost: Money.nullable(),
  total_cost_max: Money.nullable(),
  fit: ForecastFit.nullable(),
  items: z.array(ForecastItemSchema),
});
export type Forecast = z.infer<typeof ForecastSchema>;
export interface ForecastLine { model: string; kind: 'image' | 'video'; count: number }

export const usageApi = {
  balance: (signal?: AbortSignal): Promise<Balance> => http.get('/usage/balance', BalanceSchema, { signal }),
  recordBalance: async (entry: BalanceEntry): Promise<void> => { await http.post('/usage/balance-entries', BalanceEntryRead, entry); },
  attempts: (filter: AttemptFilter, signal?: AbortSignal): Promise<AttemptPage> =>
    http.get(`/usage/attempts${qs(filter)}`, AttemptPageSchema, { signal }),
  prices: (signal?: AbortSignal): Promise<PriceList> => http.get('/usage/prices', PriceListSchema, { signal }),
  alerts: async (signal?: AbortSignal): Promise<BillingAlert[]> => (await http.get('/usage/alerts', BillingAlertListSchema, { signal })).items,
  allocation: (signal?: AbortSignal): Promise<Allocation> => http.get('/usage/allocation', AllocationSchema, { signal }),
  /** An administrator sets the monthly cap; null removes it. */
  setAllocation: async (amount: string | null): Promise<Allocation> =>
    (await requestWithMeta('PUT', '/usage/allocation', AllocationSchema, { body: { amount } })).data,
  /** Read-only: nothing is stored or reserved, so no Idempotency-Key. */
  forecast: (lines: ForecastLine[]): Promise<Forecast> => http.post('/usage/forecasts', ForecastSchema, { items: lines }),
};

/* ---------- Exact money arithmetic ---------- */

const SCALE = 1_000_000n;

/** A decimal string as millionths of a dollar, exactly. */
export function toMicros(amount: string): bigint {
  const [whole, frac = ''] = amount.split('.');
  return BigInt(whole) * SCALE + BigInt((frac + '000000').slice(0, 6));
}

/** Millionths back to a decimal string with at least 2 places. */
export function fromMicros(micros: bigint): string {
  const neg = micros < 0n;
  const abs = neg ? -micros : micros;
  const whole = abs / SCALE;
  let frac = (abs % SCALE).toString().padStart(6, '0').replace(/0+$/, '');
  if (frac.length < 2) frac = frac.padEnd(2, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

export const sumMoney = (amounts: string[]): string => fromMicros(amounts.reduce((t, a) => t + toMicros(a), 0n));

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 });
/** "$0.04". Formats the exact decimal; never rounds a total that was summed exactly. */
export const fmtUsd = (amount: string): string => usd.format(Number(amount));
