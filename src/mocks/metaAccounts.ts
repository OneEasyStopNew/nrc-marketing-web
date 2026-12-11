import type { Capability } from '@/api/session';
import type { Schemas } from '@/api/schemas.gen';
import type { SocialAccount } from '@/api/workspace';
import type { DummyUser, MockChannelMeta, MockData, MockMetaConnection, MockWorkspace } from './types';
import { mockServer, saveWorkspaces, workspaceFor } from './server';

/**
 * Fake connected accounts and the Meta connect flow (NRC-13). The accounts are the workspace's
 * social accounts, so the other screens see them too. The list, capabilities and disconnect are
 * shared by every network the API connects (Meta, Threads, TikTok, LinkedIn, YouTube); the
 * Threads, TikTok, LinkedIn and YouTube logins are in networkAccounts.ts. Nothing leaves the app:
 * a "login" is an address back to our own page, and the logins and the extra fields of an
 * account are kept in the workspace (sessionStorage), because the browser reloads when it is
 * sent to that address.
 */

export interface MetaRequest {
  data: MockData;
  user: DummyUser;
  tenantId: string | null;
  idempotencyKey: string | null;
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
}

export const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
export const problem = (status: number, code: string, message: string, details?: unknown): Response =>
  json(status, { code, message, request_id: `sim-${crypto.randomUUID().slice(0, 8)}`, retryable: false, details });
export const notFound = (): Response => problem(404, 'NOT_FOUND', 'This item does not exist or is not available to you.');
export const fields = (...f: { loc: string[]; msg: string; type: string }[]): Response => problem(422, 'VALIDATION_FAILED', 'Some fields need a fix.', { fields: f });

export const needCap = (req: MetaRequest, cap: Capability): Response | null => {
  const grant = req.tenantId ? req.user.grants[req.tenantId] : undefined;
  return grant?.capabilities.includes(cap) ? null : problem(403, 'FORBIDDEN', 'Your role does not allow this here.');
};
export const needKey = (req: MetaRequest): Response | null =>
  req.idempotencyKey && /^[A-Za-z0-9_-]{8,128}$/.test(req.idempotencyKey)
    ? null
    : fields({ loc: ['header', 'Idempotency-Key'], msg: 'Send an Idempotency-Key of 8 to 128 letters, digits, _ or -.', type: 'missing' });

export const wsOf = (req: Pick<MetaRequest, 'data' | 'tenantId'>): MockWorkspace => workspaceFor(req.tenantId ?? '', req.data.WORKSPACE);
export const metaOf = (ws: MockWorkspace): MockChannelMeta => (ws.channel_meta ??= { connections: [], extras: {} });
const isMeta = (a: SocialAccount): boolean => a.channel === 'facebook' || a.channel === 'instagram';

/** The networks the API connects, in the order the list shows them. Pinterest and Snapchat are not among them. */
const API_CHANNELS: readonly Schemas['AccountChannel'][] = ['facebook', 'instagram', 'threads', 'tiktok', 'linkedin', 'youtube', 'x'];
export const isApiChannel = (a: SocialAccount): boolean => (API_CHANNELS as readonly string[]).includes(a.channel);

const AVAILABILITY: Record<SocialAccount['state'], Schemas['Availability']> = {
  CONNECTED: 'available', TEST_ONLY: 'test_only', PENDING_APP_REVIEW: 'app_review_pending', PERMISSION_MISSING: 'scope_missing',
  EXPIRED: 'expired', REVOKED: 'revoked', DISCONNECTED: 'disconnected',
};
const canPublish = (a: SocialAccount): boolean => a.state === 'CONNECTED' || a.state === 'TEST_ONLY';

/** What each network takes in a post, roughly, for the simulation. */
const TAKES: Record<Schemas['AccountChannel'], { text_only: boolean; image: boolean; video: boolean }> = {
  facebook: { text_only: false, image: true, video: false }, instagram: { text_only: false, image: true, video: false },
  threads: { text_only: true, image: true, video: false }, linkedin: { text_only: true, image: true, video: false },
  tiktok: { text_only: false, image: false, video: true }, youtube: { text_only: false, image: false, video: true },
  x: { text_only: true, image: true, video: false },
};

/** One social account in the shape of GET /channel-accounts. */
export function toRead(a: SocialAccount, meta: MockChannelMeta): Schemas['ChannelAccountRead'] {
  const x = meta.extras[a.account_id];
  const channel = a.channel as Schemas['AccountChannel'];
  const takes = TAKES[channel];
  return {
    id: a.account_id, channel, provider_account_id: x?.provider_account_id ?? `sim-provider-${a.account_id}`,
    name: a.name, handle: a.handle || null, state: a.state, state_reason: a.state_reason, can_publish: canPublish(a),
    permissions: a.permissions, missing_permissions: x?.missing_permissions ?? [], connected_by: a.connected_by, connected_at: a.connected_at, expires_at: a.expires_at,
    last_checked_at: x?.last_checked_at ?? null, disconnected_at: x?.disconnected_at ?? null,
    capabilities: {
      version: 'sim-1', text_only: takes.text_only, requires_media: !takes.text_only, image: takes.image, video: takes.video, formats: takes.image ? ['feed_image'] : [],
      image_mime_types: takes.image ? ['image/png', 'image/jpeg'] : [], max_image_bytes: null, min_aspect_ratio: null, max_aspect_ratio: null,
      caption_max_chars: a.caption_max, schedule: true, delete: false,
    },
  };
}

/** The accounts the review and publish screens may pick: not the disconnected ones, in the workspace's own order. */
export function channelAccountsOf(req: Pick<MetaRequest, 'data' | 'tenantId'>): Schemas['ChannelAccountRead'][] {
  const ws = wsOf(req);
  const meta = metaOf(ws);
  return ws.accounts.filter((a) => isApiChannel(a) && a.state !== 'DISCONNECTED').map((a) => toRead(a, meta));
}

/** The extra fields of an account, with their starting values when it has none yet. */
export const extrasOf = (meta: MockChannelMeta, a: SocialAccount): MockChannelMeta['extras'][string] =>
  meta.extras[a.account_id] ?? { provider_account_id: `sim-provider-${a.account_id}`, last_checked_at: null, disconnected_at: null };

const CURSOR = 'sim-cursor-';
/** An account of any network the API connects. */
export const accountOf = (req: MetaRequest, channel?: Schemas['AccountChannel']): { ws: MockWorkspace; account: SocialAccount } | null => {
  const ws = wsOf(req);
  const account = ws.accounts.find((a) => a.account_id === req.params.id && isApiChannel(a) && (!channel || a.channel === channel));
  return account ? { ws, account } : null;
};

/** The answer for a Meta action on an account of another network, as the API gives it. */
function wrongChannel(a: SocialAccount, action: 'check' | 'reconnect' | 'disconnect'): Response {
  if (a.channel === 'tiktok') {
    return problem(409, 'WRONG_CHANNEL', 'This action is for another kind of account.', { channel: 'tiktok', use: `/integrations/tiktok/accounts/${a.account_id}/${action}` });
  }
  return problem(409, 'ACCOUNT_CHANNEL_MISMATCH', "This account is managed through another provider's endpoints.", { channel: a.channel });
}

export const RETURN_PATH = /^(\/[A-Za-z0-9_-]+)*\/?$/;
export const LOGIN_MINUTES = 10;
export const DAYS_90 = 90 * 864e5;

/** The address a simulated login sends the browser to: our own page, with the outcome. */
function loginAddress(prefix: string, connectionId: string, returnPath: string, outcome: string): string {
  const origin = globalThis.location?.origin ?? 'http://localhost';
  return `${origin}${returnPath}?${prefix}_connection=${encodeURIComponent(connectionId)}&${prefix}_connect=${outcome}`;
}

/**
 * Starts a simulated login. `network` is unset for Meta. A reconnect (accountId set) refreshes the
 * account at once, as the real API does when the network calls back.
 */
export function startLogin(req: MetaRequest, accountId: string | null, network?: MockMetaConnection['network']): Response {
  const denied = needCap(req, 'membership:manage') ?? needKey(req);
  if (denied) return denied;
  const configured = network === 'x' ? req.data.NETWORK_SIM?.x : network ? req.data.NETWORK_SIM : req.data.META_SIM;
  const name = network ? { threads: 'Threads', tiktok: 'TikTok', linkedin: 'LinkedIn', youtube: 'YouTube', x: 'X' }[network] : 'Meta';
  if (!configured) return problem(501, 'NOT_IMPLEMENTED', `Connecting ${name} accounts is not configured here yet.`);
  const returnPath = (req.body as { return_path?: unknown } | undefined)?.return_path ?? '/accounts';
  if (typeof returnPath !== 'string' || returnPath.length > 200 || !RETURN_PATH.test(returnPath)) {
    return fields({ loc: ['body', 'return_path'], msg: 'Send a path of this app, with no host.', type: 'string_pattern_mismatch' });
  }
  const ws = wsOf(req);
  const meta = metaOf(ws);
  const choose = { threads: 'confirm_account', tiktok: 'confirm_account', linkedin: 'select_accounts', youtube: 'select_channel', x: 'confirm_account' } as const;
  const outcome = accountId ? 'reconnected' : network ? choose[network] : 'select_accounts';
  let conn = meta.connections.find((c) => c.start_key === req.idempotencyKey && c.started_by === req.user.user_id && c.network === network);
  if (!conn) {
    conn = {
      connection_id: `sim-connection-${crypto.randomUUID().slice(0, 8)}`, started_by: req.user.user_id, status: accountId ? 'COMPLETED' : 'AWAITING_SELECTION',
      error_code: null, expires_at: new Date(Date.now() + LOGIN_MINUTES * 60_000).toISOString(), account_id: accountId, start_key: req.idempotencyKey ?? undefined,
      ...(network ? { network } : {}),
    };
    meta.connections.push(conn);
    if (accountId) {
      const a = ws.accounts.find((x) => x.account_id === accountId)!;
      Object.assign(a, { state: 'CONNECTED', state_reason: null, connected_at: new Date().toISOString(), expires_at: new Date(Date.now() + DAYS_90).toISOString() });
      if (meta.extras[accountId]) meta.extras[accountId].disconnected_at = null;
    }
    saveWorkspaces();
  }
  return json(201, { connection_id: conn.connection_id, authorization_url: loginAddress(network ?? 'meta', conn.connection_id, returnPath, outcome), expires_at: conn.expires_at });
}

/** What a Meta login offers, with what is already connected marked. */
function candidatesOf(req: MetaRequest): Schemas['ConnectCandidate'][] {
  const ws = wsOf(req);
  const meta = metaOf(ws);
  const connected = new Set(ws.accounts.filter((a) => a.state !== 'DISCONNECTED').map((a) => meta.extras[a.account_id]?.provider_account_id));
  return (req.data.META_SIM?.candidates ?? []).map((c) => ({ ...c, already_connected: connected.has(c.provider_account_id) }));
}

/** The provider ids already connected (not disconnected) in this workspace. */
export function connectedProviderIds(req: MetaRequest): Set<string | undefined> {
  const ws = wsOf(req);
  const meta = metaOf(ws);
  return new Set(ws.accounts.filter((a) => a.state !== 'DISCONNECTED').map((a) => meta.extras[a.account_id]?.provider_account_id));
}

/** A login of this network (unset = Meta) that the person may read: only the one who started it. */
export function connectionOf(req: MetaRequest, network?: MockMetaConnection['network']): MockMetaConnection | Response {
  const failedId = network ? req.data.NETWORK_SIM?.failed_connection_id : req.data.META_SIM?.failed_connection_id;
  if (!failedId) return problem(501, 'NOT_IMPLEMENTED', 'Connecting these accounts is not configured here yet.');
  if (req.params.id === failedId) {
    return { connection_id: failedId, started_by: null, status: 'FAILED', error_code: 'login_cancelled', expires_at: new Date(Date.now() + LOGIN_MINUTES * 60_000).toISOString(), account_id: null, network };
  }
  const c = metaOf(wsOf(req)).connections.find((x) => x.connection_id === req.params.id && x.network === network && !x.purpose);
  return c && (c.started_by === null || c.started_by === req.user.user_id) ? c : notFound();
}

/** Adds an account a login found, or returns the one already connected for that provider id. */
export function addAccount(req: MetaRequest, found: {
  channel: Schemas['AccountChannel']; provider_account_id: string; name: string; handle: string | null; missing_permissions: string[];
  linkedin_kind?: Schemas['LinkedInAccountKind']; reason_ok: string; reason_missing: string;
  /** The state when nothing is missing; TEST_ONLY when unset. X waits for platform access (NRC-71). */
  state_ok?: 'TEST_ONLY' | 'PENDING_APP_REVIEW';
}): string {
  const ws = wsOf(req);
  const meta = metaOf(ws);
  const existing = ws.accounts.find((a) => meta.extras[a.account_id]?.provider_account_id === found.provider_account_id && a.state !== 'DISCONNECTED');
  if (existing) return existing.account_id;
  const missing = found.missing_permissions.length > 0;
  const account: SocialAccount = {
    account_id: `sim-acc-${crypto.randomUUID().slice(0, 6)}`, // The older proposed /accounts list does not know X (NRC-71); its fake route leaves X accounts out.
    social_set_id: ws.social_sets?.[0]?.social_set_id ?? 'sim-set-us', channel: found.channel as SocialAccount['channel'],
    name: found.name, handle: found.handle ?? '', state: missing ? 'PERMISSION_MISSING' : found.state_ok ?? 'TEST_ONLY', state_reason: missing ? found.reason_missing : found.reason_ok,
    permissions: missing ? [] : ['sim_publish'], connected_by: req.user.user_id, connected_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + DAYS_90).toISOString(), formats: ['Feed image'], caption_max: found.channel === 'instagram' ? 2200 : null,
    publish_mode: 'API', required_fields: [],
  };
  ws.accounts.push(account);
  meta.extras[account.account_id] = {
    provider_account_id: found.provider_account_id, last_checked_at: null, disconnected_at: null, missing_permissions: found.missing_permissions,
    ...(found.linkedin_kind ? { linkedin_kind: found.linkedin_kind } : {}),
  };
  return account.account_id;
}

function bind(req: MetaRequest): Response {
  const denied = needCap(req, 'membership:manage') ?? needKey(req);
  if (denied) return denied;
  const c = connectionOf(req);
  if (c instanceof Response) return c;
  const ws = wsOf(req);
  const meta = metaOf(ws);
  const payload = JSON.stringify(req.body);
  const list = (ids: string[]) => json(200, { items: ids.map((id) => toRead(ws.accounts.find((a) => a.account_id === id)!, meta)) });
  if (c.bound?.key === req.idempotencyKey) {
    return c.bound.payload === payload ? list(c.bound.account_ids) : problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request.');
  }
  if (c.status !== 'AWAITING_SELECTION') return problem(409, 'CONNECT_SESSION_CLOSED', 'This Meta login can no longer bind accounts; start a new one.', { status: c.status });
  const picked = (req.body as { accounts?: { channel?: string; provider_account_id?: string }[] } | undefined)?.accounts;
  if (!Array.isArray(picked) || picked.length < 1 || picked.length > 50 || picked.some((p) => !/^[0-9]{1,64}$/.test(p.provider_account_id ?? ''))) {
    return fields({ loc: ['body', 'accounts'], msg: 'Pick between 1 and 50 accounts.', type: 'too_short' });
  }
  const offered = candidatesOf(req);
  const chosen: Schemas['ConnectCandidate'][] = [];
  for (const p of picked) {
    const hit = offered.find((o) => o.channel === p.channel && o.provider_account_id === p.provider_account_id);
    if (!hit) return problem(409, 'ACCOUNT_NOT_OFFERED', 'That account was not offered by this Meta login.', { channel: p.channel, account: p.provider_account_id });
    chosen.push(hit);
  }
  const ids = chosen.map((cand) => addAccount(req, {
    channel: cand.channel, provider_account_id: cand.provider_account_id, name: cand.name, handle: cand.handle ?? null, missing_permissions: cand.missing_permissions,
    reason_missing: `Meta did not grant: ${cand.missing_permissions.join(', ')}. Reconnect and allow them; a Page admin must give you the Create content task.`,
    reason_ok: 'The Meta app is in development mode: only accounts with a role on the app can publish.',
  }));
  c.status = 'COMPLETED';
  c.bound = { key: req.idempotencyKey ?? '', payload, account_ids: ids };
  saveWorkspaces();
  return list(ids);
}

const order = (a: Schemas['ChannelAccountRead'], b: Schemas['ChannelAccountRead']): number =>
  API_CHANNELS.indexOf(a.channel) - API_CHANNELS.indexOf(b.channel) || a.name.localeCompare(b.name);

/** Stamps when the account was last checked with its network. */
export function stampChecked(ws: MockWorkspace, a: SocialAccount): void {
  const meta = metaOf(ws);
  meta.extras[a.account_id] = { ...extrasOf(meta, a), last_checked_at: new Date().toISOString() };
  saveWorkspaces();
}

/** Disconnects an account: it stays listed as DISCONNECTED. */
export function disconnectAccount(ws: MockWorkspace, a: SocialAccount): void {
  const meta = metaOf(ws);
  Object.assign(a, { state: 'DISCONNECTED', state_reason: 'Disconnected in Marketing. Connect it again to publish.', permissions: [] });
  meta.extras[a.account_id] = { ...extrasOf(meta, a), disconnected_at: new Date().toISOString() };
  saveWorkspaces();
}

export const META_ROUTES: Record<string, (req: MetaRequest) => Response> = {
  'GET /channel-accounts': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const ws = wsOf(req);
    const meta = metaOf(ws);
    const all = mockServer.hideChannelAccounts ? [] : ws.accounts.filter(isApiChannel).map((a) => toRead(a, meta)).sort(order);
    const cursor = req.query.get('cursor');
    const start = cursor === null ? 0 : cursor.startsWith(CURSOR) && /^\d+$/.test(cursor.slice(CURSOR.length)) ? Number(cursor.slice(CURSOR.length)) : -1;
    if (start < 0 || start > all.length) return notFound();
    const limit = Math.max(1, Math.min(100, Number(req.query.get('limit') ?? 50) || 50));
    const items = all.slice(start, start + limit);
    return json(200, { items, next_cursor: start + limit < all.length ? `${CURSOR}${start + limit}` : null });
  },

  'GET /channel-accounts/:id/capabilities': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const hit = accountOf(req);
    if (!hit) return notFound();
    const { account: a } = hit;
    const records: Partial<Record<string, Schemas['CapabilityRecord']>> = { ...req.data.META_SIM?.capability_records, ...req.data.NETWORK_SIM?.capability_records };
    const record = records[a.channel];
    if (!record) return problem(501, 'NOT_IMPLEMENTED', 'Capabilities are not configured here yet.');
    const takes = TAKES[a.channel as Schemas['AccountChannel']];
    return json(200, {
      account_id: a.account_id, network: a.channel, account_state: a.state, availability: AVAILABILITY[a.state], can_publish: canPublish(a),
      granted_scopes: a.permissions, missing_permissions: metaOf(hit.ws).extras[a.account_id]?.missing_permissions ?? [],
      capability_version: record.version, connected_under_version: record.version, capability_stale: false, social_set_id: a.social_set_id,
      publishable_content_types: canPublish(a) ? [...(takes.text_only ? ['text'] : []), ...(takes.image ? ['image'] : []), ...(takes.video ? ['video'] : [])] : [], record,
    });
  },

  'POST /channel-accounts/:id/check': (req) => {
    const denied = needCap(req, 'membership:manage') ?? needKey(req);
    if (denied) return denied;
    const hit = accountOf(req);
    if (!hit) return notFound();
    if (!isMeta(hit.account)) return wrongChannel(hit.account, 'check');
    stampChecked(hit.ws, hit.account);
    return json(200, toRead(hit.account, metaOf(hit.ws)));
  },

  'POST /channel-accounts/:id/disconnect': (req) => {
    const denied = needCap(req, 'membership:manage') ?? needKey(req);
    if (denied) return denied;
    const hit = accountOf(req);
    if (!hit) return notFound();
    // TikTok revokes its grant on its own address.
    if (hit.account.channel === 'tiktok') return wrongChannel(hit.account, 'disconnect');
    disconnectAccount(hit.ws, hit.account);
    return json(200, toRead(hit.account, metaOf(hit.ws)));
  },

  'POST /channel-accounts/:id/reconnect': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const hit = accountOf(req);
    if (!hit) return notFound();
    return isMeta(hit.account) ? startLogin(req, hit.account.account_id) : wrongChannel(hit.account, 'reconnect');
  },

  'POST /integrations/meta/connect': (req) => startLogin(req, null),

  'GET /integrations/meta/connections/:id': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const c = connectionOf(req);
    if (c instanceof Response) return c;
    return json(200, { connection_id: c.connection_id, status: c.status, error_code: c.error_code, expires_at: c.expires_at, candidates: c.status === 'FAILED' ? [] : candidatesOf(req) });
  },

  'POST /integrations/meta/connections/:id/accounts': bind,
};
