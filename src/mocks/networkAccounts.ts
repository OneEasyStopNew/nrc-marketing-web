import type { Schemas } from '@/api/schemas.gen';
import type { MockMetaConnection } from './types';
import { saveWorkspaces } from './server';
import {
  accountOf, addAccount, connectedProviderIds, connectionOf, disconnectAccount, fields, json, metaOf, needCap, needKey, notFound, problem,
  stampChecked, startLogin, toRead, wsOf, type MetaRequest,
} from './metaAccounts';

/**
 * Fake Threads, TikTok, LinkedIn, YouTube and X connect flows (NRC-34 to NRC-37, NRC-71), shaped like the
 * API's contract examples. The list, capabilities and the shared disconnect are in
 * metaAccounts.ts. Each network checks and reconnects on its own address; TikTok also
 * disconnects on its own. Nothing leaves the app.
 */

type Net = NonNullable<MockMetaConnection['network']>;
type Route = (req: MetaRequest) => Response;

/** The connection, if the person may read it and it can still bind; or the answer to give. */
function openConnection(req: MetaRequest, network: Net): MockMetaConnection | Response {
  const denied = needCap(req, 'membership:manage') ?? needKey(req);
  if (denied) return denied;
  return connectionOf(req, network);
}

/** Replays a bind with the same key, or refuses one on a closed login. Null = go ahead. */
function replayOrClosed(req: MetaRequest, c: MockMetaConnection, answer: (ids: string[]) => Response, what: string): Response | null {
  const payload = JSON.stringify(req.body ?? null);
  if (c.bound?.key === req.idempotencyKey) {
    return c.bound.payload === payload ? answer(c.bound.account_ids) : problem(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request.');
  }
  if (c.status !== 'AWAITING_SELECTION') return problem(409, 'CONNECT_SESSION_CLOSED', `This ${what} login can no longer be confirmed; start a new one.`, { status: c.status });
  return null;
}
function close(req: MetaRequest, c: MockMetaConnection, ids: string[]): void {
  c.status = 'COMPLETED';
  c.bound = { key: req.idempotencyKey ?? '', payload: JSON.stringify(req.body ?? null), account_ids: ids };
  saveWorkspaces();
}

const readOf = (req: MetaRequest, id: string) => {
  const ws = wsOf(req);
  return toRead(ws.accounts.find((a) => a.account_id === id)!, metaOf(ws));
};
const tiktokRead = (req: MetaRequest, id: string, checked: boolean): Schemas['TikTokAccountRead'] => {
  const sim = req.data.NETWORK_SIM!;
  const ws = wsOf(req);
  const account = toRead(ws.accounts.find((a) => a.account_id === id)!, metaOf(ws));
  return { account, tiktok: { ...sim.tiktok.options, nickname: account.name, checked_at: checked ? new Date().toISOString() : sim.tiktok.options.checked_at } };
};

/** GET the connection of a network, in that network's shape. */
function readConnection(network: Net): Route {
  return (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const c = connectionOf(req, network);
    if (c instanceof Response) return c;
    const sim = req.data.NETWORK_SIM!;
    const taken = connectedProviderIds(req);
    const open = c.status !== 'FAILED';
    const head = { connection_id: c.connection_id, error_code: c.error_code, expires_at: c.expires_at };
    switch (network) {
      case 'threads':
        return json(200, { ...head, status: c.status, profile: open ? { ...sim.threads, already_connected: taken.has(sim.threads.threads_user_id) } : null });
      case 'tiktok':
        return json(200, {
          ...head, status: c.status === 'AWAITING_SELECTION' ? 'AWAITING_CONFIRMATION' : c.status,
          candidate: open ? { ...sim.tiktok.candidate, already_connected: taken.has(sim.tiktok.provider_account_id) } : null,
        });
      case 'linkedin':
        return json(200, { ...head, status: c.status, candidates: open ? sim.linkedin.map((x) => ({ ...x, already_connected: taken.has(x.provider_account_id) })) : [] });
      case 'youtube':
        return json(200, { ...head, status: c.status, candidates: open ? sim.youtube.map((x) => ({ ...x, already_connected: taken.has(x.channel_id) })) : [] });
      case 'x': {
        const p = sim.x?.profile;
        return json(200, { ...head, status: c.status, profile: open && p ? { ...p, already_connected: taken.has(p.x_user_id) } : null });
      }
    }
  };
}

const confirmThreads: Route = (req) => {
  const c = openConnection(req, 'threads');
  if (c instanceof Response) return c;
  const done = replayOrClosed(req, c, (ids) => json(200, readOf(req, ids[0])), 'Threads');
  if (done) return done;
  const want = (req.body as { threads_user_id?: unknown } | undefined)?.threads_user_id;
  if (typeof want !== 'string' || !want) return fields({ loc: ['body', 'threads_user_id'], msg: 'Send the profile id the login returned.', type: 'missing' });
  const p = req.data.NETWORK_SIM!.threads;
  if (want !== p.threads_user_id) return problem(409, 'ACCOUNT_NOT_OFFERED', 'That Threads profile was not returned by this login.', { channel: 'threads', account: want });
  const id = addAccount(req, {
    channel: 'threads', provider_account_id: p.threads_user_id, name: p.name ?? p.username ?? 'Threads profile', handle: p.username, missing_permissions: p.missing_permissions,
    reason_ok: 'The Threads app is in development mode: only profiles with a role on the app can publish.', reason_missing: `Threads did not grant: ${p.missing_permissions.join(', ')}. Reconnect and allow them.`,
  });
  close(req, c, [id]);
  return json(200, readOf(req, id));
};

/** X (NRC-71, API PR #97): binds only the account the admin saw; it waits for platform access unless the sim is test_only. */
const confirmX: Route = (req) => {
  const c = openConnection(req, 'x');
  if (c instanceof Response) return c;
  const sim = req.data.NETWORK_SIM!.x;
  if (!sim) return problem(501, 'NOT_IMPLEMENTED', 'Connecting X accounts is not configured here yet (waiting for platform access).');
  const done = replayOrClosed(req, c, (ids) => json(200, readOf(req, ids[0])), 'X');
  if (done) return done;
  const want = (req.body as { x_user_id?: unknown } | undefined)?.x_user_id;
  if (typeof want !== 'string' || !/^[0-9]{1,32}$/.test(want)) return fields({ loc: ['body', 'x_user_id'], msg: 'Send the X user id the login returned.', type: 'string_pattern_mismatch' });
  const p = sim.profile;
  if (want !== p.x_user_id) return problem(409, 'ACCOUNT_NOT_OFFERED', 'That X account was not returned by this login.', { channel: 'x', account: want });
  const test = sim.access_mode === 'test_only';
  const id = addAccount(req, {
    channel: 'x', provider_account_id: p.x_user_id, name: p.name ?? p.username, handle: p.username, missing_permissions: p.missing_permissions,
    state_ok: test ? 'TEST_ONLY' : 'PENDING_APP_REVIEW',
    reason_ok: test ? 'Test account: staging publishes to listed X test accounts only.' : "Waiting for platform access: NRC's X app has no X API access yet, so nothing is published to this account until it does.",
    reason_missing: `X did not grant: ${p.missing_permissions.join(', ')}. Reconnect and allow them.`,
  });
  close(req, c, [id]);
  return json(200, readOf(req, id));
};

const confirmTikTok: Route = (req) => {
  const c = openConnection(req, 'tiktok');
  if (c instanceof Response) return c;
  const done = replayOrClosed(req, c, (ids) => json(200, tiktokRead(req, ids[0], false)), 'TikTok');
  if (done) return done;
  const t = req.data.NETWORK_SIM!.tiktok;
  const id = addAccount(req, {
    channel: 'tiktok', provider_account_id: t.provider_account_id, name: t.candidate.nickname ?? t.candidate.username ?? 'TikTok account', handle: t.candidate.username,
    missing_permissions: t.candidate.missing_permissions,
    reason_ok: t.candidate.direct_post.reason ?? 'The TikTok app is not audited: posts are visible to the creator only.', reason_missing: `TikTok did not grant: ${t.candidate.missing_permissions.join(', ')}. Reconnect and allow them.`,
  });
  close(req, c, [id]);
  return json(200, tiktokRead(req, id, false));
};

const bindLinkedIn: Route = (req) => {
  const c = openConnection(req, 'linkedin');
  if (c instanceof Response) return c;
  const list = (ids: string[]) => json(200, { items: ids.map((id) => readOf(req, id)) });
  const done = replayOrClosed(req, c, list, 'LinkedIn');
  if (done) return done;
  const picked = (req.body as { accounts?: { provider_account_id?: unknown }[] } | undefined)?.accounts;
  if (!Array.isArray(picked) || picked.length < 1 || picked.length > 50) return fields({ loc: ['body', 'accounts'], msg: 'Pick between 1 and 50 accounts.', type: 'too_short' });
  const offered = req.data.NETWORK_SIM!.linkedin;
  const chosen: Schemas['LinkedInCandidate'][] = [];
  for (const p of picked) {
    const hit = offered.find((o) => o.provider_account_id === p.provider_account_id);
    if (!hit) return problem(409, 'ACCOUNT_NOT_OFFERED', 'That account was not offered by this LinkedIn login.', { channel: 'linkedin', account: p.provider_account_id });
    chosen.push(hit);
  }
  const ids = chosen.map((x) => addAccount(req, {
    channel: 'linkedin', provider_account_id: x.provider_account_id, name: x.name, handle: x.handle, missing_permissions: x.missing_permissions, linkedin_kind: x.kind,
    reason_ok: 'The LinkedIn app has the development tier only: publish to the test Pages.', reason_missing: 'Your role on this Page cannot post. A Page administrator or content administrator must connect it.',
  }));
  close(req, c, ids);
  return list(ids);
};

const bindYouTube: Route = (req) => {
  const c = openConnection(req, 'youtube');
  if (c instanceof Response) return c;
  const done = replayOrClosed(req, c, (ids) => json(200, readOf(req, ids[0])), 'Google');
  if (done) return done;
  const want = (req.body as { channel_id?: unknown } | undefined)?.channel_id;
  if (typeof want !== 'string' || !want) return fields({ loc: ['body', 'channel_id'], msg: 'Send the channel the person picked.', type: 'missing' });
  const hit = req.data.NETWORK_SIM!.youtube.find((y) => y.channel_id === want);
  if (!hit) return problem(409, 'ACCOUNT_NOT_OFFERED', 'That channel was not offered by this Google login.', { channel: 'youtube', account: want });
  const id = addAccount(req, {
    channel: 'youtube', provider_account_id: hit.channel_id, name: hit.title, handle: hit.handle, missing_permissions: hit.missing_permissions,
    reason_ok: 'The Google app is not verified: uploads are private until it is.', reason_missing: `Google did not grant: ${hit.missing_permissions.join(', ')}. Reconnect and tick every box.`,
  });
  close(req, c, [id]);
  return json(200, readOf(req, id));
};

/** Check, reconnect and (TikTok) disconnect on the network's own address. */
function accountRoutes(network: Net): Record<string, Route> {
  const base = `/integrations/${network}/${network === 'youtube' ? 'channels' : 'accounts'}/:id`;
  const routes: Record<string, Route> = {
    [`POST ${base}/check`]: (req) => {
      const denied = needCap(req, 'membership:manage') ?? needKey(req);
      if (denied) return denied;
      const hit = accountOf(req, network);
      if (!hit) return notFound();
      stampChecked(hit.ws, hit.account);
      return json(200, network === 'tiktok' ? tiktokRead(req, hit.account.account_id, true) : toRead(hit.account, metaOf(hit.ws)));
    },
    [`POST ${base}/reconnect`]: (req) => {
      const denied = needCap(req, 'membership:manage');
      if (denied) return denied;
      const hit = accountOf(req, network);
      return hit ? startLogin(req, hit.account.account_id, network) : notFound();
    },
  };
  if (network === 'tiktok') {
    routes[`POST ${base}/disconnect`] = (req) => {
      const denied = needCap(req, 'membership:manage') ?? needKey(req);
      if (denied) return denied;
      const hit = accountOf(req, 'tiktok');
      if (!hit) return notFound();
      disconnectAccount(hit.ws, hit.account);
      return json(200, toRead(hit.account, metaOf(hit.ws)));
    };
  }
  return routes;
}

const NETS: Net[] = ['threads', 'tiktok', 'linkedin', 'youtube', 'x'];

export const NETWORK_ROUTES: Record<string, Route> = {
  ...Object.fromEntries(NETS.flatMap((n) => [
    [`POST /integrations/${n}/connect`, (req: MetaRequest) => startLogin(req, null, n)],
    [`GET /integrations/${n}/connections/:id`, readConnection(n)],
  ])),
  ...Object.assign({}, ...NETS.map(accountRoutes)) as Record<string, Route>,
  'POST /integrations/threads/connections/:id/confirm': confirmThreads,
  'POST /integrations/tiktok/connections/:id/confirm': confirmTikTok,
  'POST /integrations/x/connections/:id/confirm': confirmX,
  'POST /integrations/linkedin/connections/:id/accounts': bindLinkedIn,
  'POST /integrations/youtube/connections/:id/channel': bindYouTube,

  'GET /integrations/linkedin/accounts/:id': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const hit = accountOf(req, 'linkedin');
    if (!hit) return notFound();
    const meta = metaOf(hit.ws);
    const account = toRead(hit.account, meta);
    const kind = meta.extras[hit.account.account_id]?.linkedin_kind ?? 'organization';
    return json(200, {
      account, kind, author_urn: account.provider_account_id.startsWith('urn:li:') ? account.provider_account_id : `urn:li:organization:${hit.account.account_id}`,
      api_version: req.data.NETWORK_SIM?.linkedin_api_version ?? 'sim', metrics: { post_ids_available: true, organization_statistics: kind === 'organization', member_statistics: false },
      reconcilable: true,
    });
  },
};
