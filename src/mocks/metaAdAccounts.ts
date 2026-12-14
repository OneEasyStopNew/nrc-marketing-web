import type { Schemas } from '@/api/schemas.gen';
import type { DummyUser, MockChannelMeta, MockData, MockMetaConnection, MockWorkspace } from './types';
import { mockServer, saveWorkspaces, workspaceFor } from './server';

/**
 * Fake ads login and ad account of a social set (NRC-51, API PR #55), following the PR's contract
 * and its rules (app/services/meta_ads.py): one ad account per set, every call needs
 * membership:manage, an ads login binds an ad account once and never a Page. Nothing leaves the
 * app: the "Meta login" is an address back to our own page. Logins and ad accounts are kept in the
 * workspace (sessionStorage), because the browser reloads on that address.
 */

interface AdsRequest {
  data: MockData;
  user: DummyUser;
  tenantId: string | null;
  idempotencyKey: string | null;
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const problem = (status: number, code: string, message: string, details?: unknown): Response =>
  json(status, { code, message, request_id: `sim-${crypto.randomUUID().slice(0, 8)}`, retryable: false, details: details ?? null });
const fields = (loc: string[], msg: string): Response => problem(422, 'VALIDATION_FAILED', 'Some fields need a fix.', { fields: [{ loc, msg, type: 'value_error' }] });
const notConfigured = (): Response => problem(501, 'NOT_IMPLEMENTED', 'Connecting a Meta ad account is not configured here yet.');

const needAdmin = (req: AdsRequest): Response | null => {
  const grant = req.tenantId ? req.user.grants[req.tenantId] : undefined;
  return grant?.capabilities.includes('membership:manage') ? null : problem(403, 'FORBIDDEN', 'Your role does not allow this here.');
};
const needKey = (req: AdsRequest): Response | null =>
  req.idempotencyKey && /^[A-Za-z0-9_-]{8,128}$/.test(req.idempotencyKey) ? null : fields(['header', 'Idempotency-Key'], 'Send an Idempotency-Key of 8 to 128 letters, digits, _ or -.');

const wsOf = (req: AdsRequest): MockWorkspace => workspaceFor(req.tenantId ?? '', req.data.WORKSPACE);
const metaOf = (ws: MockWorkspace): MockChannelMeta => (ws.channel_meta ??= { connections: [], extras: {} });
const setOf = (req: AdsRequest): MockWorkspace['social_sets'][number] | undefined => wsOf(req).social_sets?.find((s) => s.social_set_id === req.params.id);

const RETURN_PATH = /^(\/[A-Za-z0-9_-]+)*\/?$/;
const LOGIN_MINUTES = 10;
const DAYS_60 = 60 * 864e5;
const READ = 'ads_read';
const MANAGE = 'ads_management';
const ACTIVE = 1;
const TEST_ONLY_REASON = 'The Meta app is in development mode (simulation): only ad accounts of people with a role on the app can be used.';

/** What Marketing may do with the ad account now, worked out as the API does (meta_ads.capabilities). */
/** The payment block of Prabhu's PR 84, from the simulation tools; absent like an API before PR 84. */
export function withPayment<T extends { ad_account_id: string; spend_cap: number | null; amount_spent: number }>(row: T): T {
  const mode = mockServer.adAccountPayment;
  if (!mode) return row;
  const billing_url = `https://business.facebook.com/billing_hub/payment_settings/?asset_id=${row.ad_account_id}`;
  const near = mode === 'NEAR_CAP';
  const cap = near ? 10000 : row.spend_cap;
  const spent = near ? 8500 : row.amount_spent;
  return {
    ...row,
    payment: {
      state: mode === 'PAYMENT_FAILED' ? 'PAYMENT_FAILED' : 'OK',
      message: mode === 'PAYMENT_FAILED' ? 'Meta could not charge the payment method. Update it in Meta\'s billing settings.' : null,
      spend_cap: cap, amount_spent: spent,
      remaining_before_cap: cap == null ? null : cap - spent,
      cap_used_pct: cap == null ? null : Math.round((spent / cap) * 100),
      near_cap: near, billing_url,
    },
  };
}

function capabilitiesOf(row: Pick<Schemas['SocialSetAdAccountRead'], 'state' | 'permissions' | 'account_status' | 'account_status_name'>): Schemas['AdAccountCapabilities'] {
  const usable = row.state === 'CONNECTED' || row.state === 'TEST_ONLY';
  const reasons: string[] = [];
  if (!usable) reasons.push(`The ad account is ${row.state}.`);
  for (const scope of [READ, MANAGE]) if (!row.permissions.includes(scope)) reasons.push(`Meta did not grant ${scope}.`);
  if (row.account_status !== ACTIVE) reasons.push(`Meta reports the ad account as ${row.account_status_name}; ads will not deliver.`);
  const manage = usable && row.permissions.includes(MANAGE);
  return { read_ads: usable && row.permissions.includes(READ), manage_ads: manage, can_deliver: manage && row.account_status === ACTIVE, reasons };
}

function adsConnectionOf(req: AdsRequest): MockMetaConnection | Response {
  const sim = req.data.META_ADS_SIM;
  if (!sim) return notConfigured();
  const c = metaOf(wsOf(req)).connections.find((x) => x.connection_id === req.params.id && x.purpose === 'ads');
  // Only the administrator who started the login can read it; an organic login is not found here.
  return c?.started_by === req.user.user_id ? c : problem(404, 'NOT_FOUND', 'Meta login not found.');
}

export const META_ADS_ROUTES: Record<string, (req: AdsRequest) => Response> = {
  'POST /integrations/meta/ads/connect': (req) => {
    const denied = needAdmin(req) ?? needKey(req);
    if (denied) return denied;
    if (!req.data.META_ADS_SIM) return notConfigured();
    const returnPath = (req.body as { return_path?: unknown } | undefined)?.return_path ?? '/accounts';
    if (typeof returnPath !== 'string' || returnPath.length > 200 || !RETURN_PATH.test(returnPath)) return fields(['body', 'return_path'], 'Send a path of this app, with no host.');
    const meta = metaOf(wsOf(req));
    let conn = meta.connections.find((c) => c.purpose === 'ads' && c.start_key === req.idempotencyKey && c.started_by === req.user.user_id);
    if (!conn) {
      conn = {
        connection_id: `sim-ads-connection-${crypto.randomUUID().slice(0, 8)}`, started_by: req.user.user_id, status: 'AWAITING_SELECTION', error_code: null,
        expires_at: new Date(Date.now() + LOGIN_MINUTES * 60_000).toISOString(), account_id: null, start_key: req.idempotencyKey ?? undefined, purpose: 'ads',
      };
      meta.connections.push(conn);
      saveWorkspaces();
    }
    const origin = globalThis.location?.origin ?? 'http://localhost';
    const authorization_url = `${origin}${returnPath}?meta_connection=${encodeURIComponent(conn.connection_id)}&meta_connect=select_accounts`;
    return json(201, { connection_id: conn.connection_id, authorization_url, expires_at: conn.expires_at });
  },

  'GET /integrations/meta/ads/connections/:id': (req) => {
    const denied = needAdmin(req);
    if (denied) return denied;
    const sim = req.data.META_ADS_SIM;
    if (sim?.failed_connection_id === req.params.id) {
      return json(200, {
        connection_id: sim.failed_connection_id, status: 'FAILED', error_code: 'no_ad_accounts', expires_at: new Date(Date.now() + LOGIN_MINUTES * 60_000).toISOString(),
        permissions: [READ], missing_permissions: [MANAGE], ad_accounts: [],
      });
    }
    const c = adsConnectionOf(req);
    if (c instanceof Response) return c;
    return json(200, {
      connection_id: c.connection_id, status: c.status, error_code: c.error_code, expires_at: c.expires_at,
      permissions: sim!.permissions, missing_permissions: [READ, MANAGE].filter((p) => !sim!.permissions.includes(p)), ad_accounts: c.status === 'FAILED' ? [] : sim!.ad_accounts,
    });
  },

  'GET /social-sets/:id/ad-account': (req) => {
    const denied = needAdmin(req);
    if (denied) return denied;
    if (!setOf(req)) return problem(404, 'NOT_FOUND', 'Social set not found.');
    const row = wsOf(req).ad_accounts?.[req.params.id];
    return row ? json(200, withPayment(row)) : problem(404, 'NOT_FOUND', 'This social set has no ad account.');
  },

  'PUT /social-sets/:id/ad-account': (req) => {
    const denied = needAdmin(req) ?? needKey(req);
    if (denied) return denied;
    if (!setOf(req)) return problem(404, 'NOT_FOUND', 'Social set not found.');
    const body = (req.body ?? {}) as { connection_id?: unknown; ad_account_id?: unknown };
    if (typeof body.connection_id !== 'string') return fields(['body', 'connection_id'], 'Send the id of a finished ads login.');
    if (typeof body.ad_account_id !== 'string' || !/^[0-9]{1,64}$/.test(body.ad_account_id)) return fields(['body', 'ad_account_id'], 'Send one of the login\'s ad accounts.');
    const c = adsConnectionOf({ ...req, params: { id: body.connection_id } });
    if (c instanceof Response) return c;
    const ws = wsOf(req);
    const payload = JSON.stringify(body);
    if (c.bound?.key === req.idempotencyKey) {
      return c.bound.payload === payload ? json(200, ws.ad_accounts![req.params.id]) : problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request.');
    }
    if (c.status !== 'AWAITING_SELECTION') return problem(409, 'CONNECT_SESSION_CLOSED', 'This Meta login can no longer bind accounts; start a new one.', { status: c.status });
    const facts = req.data.META_ADS_SIM!.ad_accounts.find((a) => a.ad_account_id === body.ad_account_id);
    if (!facts) return problem(409, 'ACCOUNT_NOT_OFFERED', 'That account was not offered by this Meta login.', { ad_account_id: body.ad_account_id });
    const permissions = [...req.data.META_ADS_SIM!.permissions].sort();
    const missing = [READ, MANAGE].filter((p) => !permissions.includes(p));
    const now = new Date().toISOString();
    const base = {
      ...facts, id: `sim-ad-account-${crypto.randomUUID().slice(0, 8)}`, social_set_id: req.params.id,
      state: missing.length ? 'PERMISSION_MISSING' as const : 'TEST_ONLY' as const,
      state_reason: missing.length ? `Meta did not grant: ${missing.join(', ')}. Connect the ad account again and allow them.` : TEST_ONLY_REASON,
      permissions, missing_permissions: missing, connected_by: req.user.user_id, connected_at: now,
      expires_at: new Date(Date.now() + DAYS_60).toISOString(), last_checked_at: now, disconnected_at: null,
    };
    const row: Schemas['SocialSetAdAccountRead'] = { ...base, capabilities: capabilitiesOf(base) };
    (ws.ad_accounts ??= {})[req.params.id] = row;
    c.status = 'COMPLETED';
    c.bound = { key: req.idempotencyKey ?? '', payload, account_ids: [row.id] };
    saveWorkspaces();
    return json(200, row);
  },

  'POST /social-sets/:id/ad-account/check': (req) => {
    const denied = needAdmin(req) ?? needKey(req);
    if (denied) return denied;
    if (!setOf(req)) return problem(404, 'NOT_FOUND', 'Social set not found.');
    const ws = wsOf(req);
    const row = ws.ad_accounts?.[req.params.id];
    if (!row) return problem(404, 'NOT_FOUND', 'This social set has no ad account.');
    if (row.state === 'DISCONNECTED') return json(200, { ad_account: row, checked: false, recent_rejections: [] });
    row.last_checked_at = new Date().toISOString();
    saveWorkspaces();
    const rejections = row.permissions.includes(READ) ? req.data.META_ADS_SIM?.rejections ?? [] : [];
    return json(200, { ad_account: withPayment(row), checked: true, recent_rejections: rejections });
  },

  'POST /social-sets/:id/ad-account/disconnect': (req) => {
    const denied = needAdmin(req) ?? needKey(req);
    if (denied) return denied;
    if (!setOf(req)) return problem(404, 'NOT_FOUND', 'Social set not found.');
    const ws = wsOf(req);
    const row = ws.ad_accounts?.[req.params.id];
    if (!row) return problem(404, 'NOT_FOUND', 'This social set has no ad account.');
    if (row.state !== 'DISCONNECTED') {
      Object.assign(row, { state: 'DISCONNECTED', state_reason: 'Disconnected in Marketing. Connect an ad account again to use ads.', expires_at: null, disconnected_at: new Date().toISOString() });
      row.capabilities = capabilitiesOf(row);
      saveWorkspaces();
    }
    return json(200, row);
  },
};
