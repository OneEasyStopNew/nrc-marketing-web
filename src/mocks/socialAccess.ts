import type { Schemas } from '@/api/schemas.gen';
import type { MockAccessGroup, MockWorkspace } from './types';
import { saveWorkspaces } from './server';
import { fields, isApiChannel, json, metaOf, type MetaRequest, needCap, problem, toRead, wsOf } from './metaAccounts';
import nrc31 from '@/api/__fixtures__/channelStates.nrc31.json';

/**
 * Fake social sets and access groups (NRC-31, in API main), following app/services/social_sets.py:
 * an administrator (membership:manage) sees every set and makes every change; anyone else sees the
 * sets their access groups grant, with the strongest permission they hold there. Lists are ordered
 * by name and paged with the last item's id as the cursor. Sets stay in the workspace's
 * social_sets, so the other fake screens see the same ones.
 */

type SetRow = MockWorkspace['social_sets'][number];
const MAX_GROUP_MEMBERS = 500;
const MAX_GROUP_GRANTS = 200;
const RANK: Record<Schemas['SetPermission'], number> = { view: 1, publish: 2 };
/** Visibly a dummy date: when the seeded sets and groups were made. */
const SEED_TIME = '2026-11-01T09:00:00Z';

const now = (): string => new Date().toISOString();
const isAdmin = (req: MetaRequest): boolean => needCap(req, 'membership:manage') === null;
const nameTaken = (name: string): Response => problem(409, 'NAME_TAKEN', 'That name is already used in this tenant.', { name });
const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
const byName = <T extends { name: string; id: string }>(a: T, b: T): number =>
  a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id);

/** The `name` and `description` of a create or update body, checked as the contract does. */
function nameBody(body: unknown, create: boolean): { name?: string; description?: string | null } | Response {
  const b = (body ?? {}) as { name?: unknown; description?: unknown };
  if (create || b.name !== undefined && b.name !== null) {
    if (typeof b.name !== 'string' || b.name.trim() === '' || b.name.length > 120) {
      return fields({ loc: ['body', 'name'], msg: 'Give a name of 1 to 120 characters.', type: 'string_too_short' });
    }
  }
  if (b.description !== undefined && b.description !== null && (typeof b.description !== 'string' || b.description.length > 500)) {
    return fields({ loc: ['body', 'description'], msg: 'Keep the description to 500 characters.', type: 'string_too_long' });
  }
  return {
    ...(typeof b.name === 'string' ? { name: b.name.trim() } : {}),
    ...(b.description !== undefined ? { description: typeof b.description === 'string' && b.description ? b.description : null } : {}),
  };
}

/** One page of rows already sorted, after the row whose id is the cursor. */
function page<T extends { id: string }>(req: MetaRequest, rows: T[]): { items: T[]; next_cursor: string | null } | Response {
  const limit = Math.max(1, Math.min(100, Number(req.query.get('limit')) || 50));
  const cursor = req.query.get('cursor');
  let start = 0;
  if (cursor) {
    const at = rows.findIndex((r) => r.id === cursor);
    if (at < 0) return problem(404, 'NOT_FOUND', 'Unknown cursor.');
    start = at + 1;
  }
  const items = rows.slice(start, start + limit);
  return { items, next_cursor: start + limit < rows.length ? (items.at(-1)?.id ?? null) : null };
}

/**
 * The tenant's access groups. The first time, they are made from the group names the dummy sets
 * list: members with the publisher role go in a group named "Publishers", everyone else (not
 * administrators) in the others; a group publishes to the sets that name it.
 */
function groupsOf(ws: MockWorkspace): MockAccessGroup[] {
  if (ws.access_groups) return ws.access_groups;
  const names = [...new Set((ws.social_sets ?? []).flatMap((s) => s.access_groups))];
  ws.access_groups = names.map((name, i) => {
    const publishers = /publish/i.test(name);
    const members = ws.members
      .filter((m) => m.status === 'ACTIVE' && !m.roles.includes('admin') && m.roles.includes('publisher') === publishers)
      .map((m) => ({ user_sub: m.user_id, display_name: m.name, added_by: 'sim-admin', added_at: SEED_TIME }));
    const grants = (ws.social_sets ?? []).filter((s) => s.access_groups.includes(name))
      .map((s) => ({ social_set_id: s.social_set_id, permission: 'publish' as const, granted_by: 'sim-admin', granted_at: SEED_TIME }));
    return { id: `sim-group-${i + 1}`, name, description: null, created_by: 'sim-admin', created_at: SEED_TIME, updated_at: SEED_TIME, members, grants };
  });
  return ws.access_groups;
}

/** The strongest permission the caller holds on each set, through any of their groups. */
function permissionsOf(req: MetaRequest, ws: MockWorkspace): Map<string, Schemas['SetPermission']> {
  const best = new Map<string, Schemas['SetPermission']>();
  for (const g of groupsOf(ws)) {
    if (!g.members.some((m) => m.user_sub === req.user.user_id)) continue;
    for (const grant of g.grants) {
      const current = best.get(grant.social_set_id);
      if (!current || RANK[grant.permission] > RANK[current]) best.set(grant.social_set_id, grant.permission);
    }
  }
  return best;
}

const accountsIn = (ws: MockWorkspace, setId: string) => ws.accounts.filter((a) => isApiChannel(a) && a.social_set_id === setId);

function setRead(ws: MockWorkspace, s: SetRow, permission: Schemas['SetPermission'] | null): Schemas['SocialSetRead'] {
  const info = ws.social_set_info?.[s.social_set_id];
  return {
    id: s.social_set_id, name: s.name, description: info ? info.description : (s.region || null),
    account_count: accountsIn(ws, s.social_set_id).length, permission,
    created_by: info?.created_by ?? 'sim-admin', created_at: info?.created_at ?? SEED_TIME, updated_at: info?.updated_at ?? SEED_TIME,
  };
}

/** The set, if the caller may see it. */
function visibleSet(req: MetaRequest, id: string): { ws: MockWorkspace; set: SetRow; permission: Schemas['SetPermission'] | null } | null {
  const ws = wsOf(req);
  const set = (ws.social_sets ?? []).find((s) => s.social_set_id === id);
  if (!set) return null;
  const permission = permissionsOf(req, ws).get(id) ?? null;
  return isAdmin(req) || permission ? { ws, set, permission } : null;
}

function groupRead(g: MockAccessGroup): Schemas['AccessGroupRead'] {
  return { id: g.id, name: g.name, description: g.description, member_count: g.members.length, grant_count: g.grants.length, created_by: g.created_by, created_at: g.created_at, updated_at: g.updated_at };
}
function groupDetail(ws: MockWorkspace, g: MockAccessGroup): Schemas['AccessGroupDetail'] {
  const setName = (id: string) => (ws.social_sets ?? []).find((s) => s.social_set_id === id)?.name ?? id;
  const grants = g.grants.map((x) => ({ ...x, social_set_name: setName(x.social_set_id) }))
    .sort((a, b) => a.social_set_name.toLowerCase().localeCompare(b.social_set_name.toLowerCase()));
  return { ...groupRead(g), members: [...g.members].sort((a, b) => a.user_sub.localeCompare(b.user_sub)), grants };
}
const groupOf = (ws: MockWorkspace, id: string): MockAccessGroup | undefined => groupsOf(ws).find((g) => g.id === id);
const groupNotFound = (): Response => problem(404, 'NOT_FOUND', 'Access group not found.');

type EventIds = Partial<Pick<Schemas['AccessEventRead'], 'account_id' | 'social_set_id' | 'group_id' | 'subject_sub'>>;
/** Appends one history entry, as account_access.record_event does (kept oldest first; listed newest first). */
function log(ws: MockWorkspace, req: MetaRequest, action: Schemas['AccessEventAction'], ids: EventIds, details: Record<string, unknown> = {}): void {
  (ws.access_events ??= []).push({
    id: crypto.randomUUID(), occurred_at: now(), actor: req.user.user_id, action,
    account_id: ids.account_id ?? null, social_set_id: ids.social_set_id ?? null, group_id: ids.group_id ?? null, subject_sub: ids.subject_sub ?? null, details,
  });
}

/** Dummy defaults when the workspace sets none: visibly round numbers. */
const DEFAULT_LIMITS: Schemas['SocialLimits'] = { max_connected_accounts: 50, max_social_sets: 20, max_accounts_per_set: 25 };
/** The networks' capability records the simulation carries (META_SIM and NETWORK_SIM). */
const recordsOf = (req: MetaRequest): Partial<Record<string, Schemas['CapabilityRecord']>> =>
  withMultiImage({ ...req.data.META_SIM?.capability_records, ...req.data.NETWORK_SIM?.capability_records });

/** API #100's rule (NRC-32): Instagram carousels and Facebook multi-photo posts take 2 to 10 images. */
const SIM_MULTI_IMAGE: Schemas['FormatRule'] = {
  content_type: 'multi_image', support: 'supported', enabled: true, note: 'Simulation: 2 to 10 images, as API #100.', max_items: 10, min_items: 2,
  mime_types: ['image/jpeg', 'image/png', 'image/svg+xml'], max_bytes: null, min_duration_seconds: null, max_duration_seconds: null, min_aspect_ratio: null, max_aspect_ratio: null,
};
/** The Meta records with #100's multi-image rule when the local data has none. */
function withMultiImage(records: Partial<Record<string, Schemas['CapabilityRecord']>>): Partial<Record<string, Schemas['CapabilityRecord']>> {
  const out = { ...records };
  for (const network of ['facebook', 'instagram'] as const) {
    const r = out[network];
    if (r && !r.formats.some((f) => f.content_type === 'multi_image')) out[network] = { ...r, formats: [...r.formats, SIM_MULTI_IMAGE] };
  }
  return out;
}
/** dispatch_gate.MESSAGES. */
const BLOCK_MESSAGE: Record<Schemas['DispatchBlock'], string> = {
  ACCOUNT_NOT_FOUND: 'The account does not exist in this tenant.',
  ROLE_NOT_ALLOWED: 'The user is no longer an active member with the publisher role.',
  STUDY_NOT_ALLOWED: 'The user no longer has access to this study.',
  ACCOUNT_NOT_IN_SET: 'The account is not in the social set the post was approved for. An admin must put it in a set the user can publish to.',
  GROUP_PERMISSION_MISSING: "None of the user's access groups may publish to this account's social set.",
  ACCOUNT_NOT_PUBLISHABLE: 'The account cannot publish now; see availability.',
  CAPABILITY_CHANGED: 'What this network allows changed after the post was scheduled. Approve and schedule it again.',
  CONTENT_TYPE_NOT_AVAILABLE: 'This content type cannot be published to this account by this app.',
};
const REMEDY: Record<Schemas['LimitName'], string> = {
  max_connected_accounts: 'Disconnect an account you no longer use, or ask for a higher limit.',
  max_social_sets: 'Ask for a higher limit before making another set.',
  max_accounts_per_set: 'Move an account out of this set, or ask for a higher limit.',
};

export const SOCIAL_ACCESS_ROUTES: Record<string, (req: MetaRequest) => Response> = {
  'GET /social-sets': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const ws = wsOf(req);
    // The older proposed screens (Planner, Dashboards) read a plain list; the real contract always asks for a page size.
    if (!req.query.has('limit')) {
      return json(200, (ws.social_sets ?? []).map((s) => ({ ...s, account_count: ws.accounts.filter((a) => a.social_set_id === s.social_set_id).length })));
    }
    const permissions = permissionsOf(req, ws);
    const rows = (ws.social_sets ?? [])
      .filter((s) => isAdmin(req) || permissions.has(s.social_set_id))
      .map((s) => setRead(ws, s, permissions.get(s.social_set_id) ?? null))
      .sort(byName);
    const result = page(req, rows);
    return result instanceof Response ? result : json(200, result);
  },

  'POST /social-sets': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const body = nameBody(req.body, true);
    if (body instanceof Response) return body;
    const ws = wsOf(req);
    ws.social_sets ??= [];
    if (ws.social_sets.some((s) => sameName(s.name, body.name!))) return nameTaken(body.name!);
    const id = `sim-set-${crypto.randomUUID().slice(0, 8)}`;
    const at = now();
    const row: SetRow = { social_set_id: id, name: body.name!, region: body.description ?? '', account_limit: 25, account_count: 0, access_groups: [] };
    ws.social_sets.push(row);
    (ws.social_set_info ??= {})[id] = { description: body.description ?? null, created_by: req.user.user_id, created_at: at, updated_at: at };
    log(ws, req, 'SET_CREATED', { social_set_id: id }, { name: row.name });
    saveWorkspaces();
    return json(201, setRead(ws, row, null));
  },

  'GET /social-sets/:id': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const found = visibleSet(req, req.params.id ?? '');
    return found ? json(200, setRead(found.ws, found.set, found.permission)) : problem(404, 'NOT_FOUND', 'Social set not found.');
  },

  'PATCH /social-sets/:id': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const found = visibleSet(req, req.params.id ?? '');
    if (!found) return problem(404, 'NOT_FOUND', 'Social set not found.');
    const body = nameBody(req.body, false);
    if (body instanceof Response) return body;
    const { ws, set } = found;
    if (body.name && ws.social_sets.some((s) => s !== set && sameName(s.name, body.name!))) return nameTaken(body.name);
    const info = ((ws.social_set_info ??= {})[set.social_set_id] ??= { description: set.region || null, created_by: 'sim-admin', created_at: SEED_TIME, updated_at: SEED_TIME });
    const before = { name: set.name, description: info.description };
    if (body.name) set.name = body.name;
    if (body.description !== undefined) { info.description = body.description; set.region = body.description ?? ''; }
    info.updated_at = now();
    log(ws, req, 'SET_UPDATED', { social_set_id: set.social_set_id }, { before, after: body });
    saveWorkspaces();
    return json(200, setRead(ws, set, found.permission));
  },

  'GET /social-sets/:id/accounts': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const found = visibleSet(req, req.params.id ?? '');
    if (!found) return problem(404, 'NOT_FOUND', 'Social set not found.');
    const meta = metaOf(found.ws);
    const rows = accountsIn(found.ws, found.set.social_set_id).map((a) => toRead(a, meta))
      .sort((a, b) => a.channel.localeCompare(b.channel) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    const result = page(req, rows);
    return result instanceof Response ? result : json(200, result);
  },

  'PUT /social-sets/:id/accounts/:accountId': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const found = visibleSet(req, req.params.id ?? '');
    if (!found) return problem(404, 'NOT_FOUND', 'Social set not found.');
    const { ws, set } = found;
    const account = ws.accounts.find((a) => a.account_id === req.params.accountId && isApiChannel(a));
    if (!account) return problem(404, 'NOT_FOUND', 'Account not found.');
    const from = account.social_set_id || null;
    if (from !== set.social_set_id) {
      const used = accountsIn(ws, set.social_set_id).length;
      if (used + 1 > set.account_limit) {
        return problem(409, 'SOCIAL_LIMIT_REACHED', `The tenant may have at most ${set.account_limit} (max_accounts_per_set).`, {
          limit: 'max_accounts_per_set', configured: set.account_limit, used, requested: 1,
          remedy: 'Move an account out of this set, or ask for a higher limit.', social_set_id: set.social_set_id,
        });
      }
      account.social_set_id = set.social_set_id;
      log(ws, req, from ? 'ACCOUNT_MOVED' : 'ACCOUNT_ADDED', { account_id: account.account_id, social_set_id: set.social_set_id }, from ? { from_social_set_id: from } : {});
      saveWorkspaces();
    }
    return json(200, {
      social_set_id: set.social_set_id, account_id: account.account_id, moved_from: from === set.social_set_id ? null : from,
      added_by: req.user.user_id, added_at: now(),
    } satisfies Schemas['SetAccountBinding']);
  },

  'DELETE /social-sets/:id/accounts/:accountId': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const found = visibleSet(req, req.params.id ?? '');
    if (!found) return problem(404, 'NOT_FOUND', 'Social set not found.');
    const account = found.ws.accounts.find((a) => a.account_id === req.params.accountId && a.social_set_id === found.set.social_set_id);
    if (!account) return problem(404, 'NOT_FOUND', 'That account is not in this social set.');
    // The account stays connected; nobody can publish to it until it is in a set again.
    account.social_set_id = '';
    log(found.ws, req, 'ACCOUNT_REMOVED', { account_id: account.account_id, social_set_id: found.set.social_set_id });
    saveWorkspaces();
    return new Response(null, { status: 204 });
  },

  'GET /access-groups': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const rows = groupsOf(wsOf(req)).map(groupRead).sort(byName);
    const result = page(req, rows);
    return result instanceof Response ? result : json(200, result);
  },

  'POST /access-groups': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const body = nameBody(req.body, true);
    if (body instanceof Response) return body;
    const ws = wsOf(req);
    const groups = groupsOf(ws);
    if (groups.some((g) => sameName(g.name, body.name!))) return nameTaken(body.name!);
    const at = now();
    const group: MockAccessGroup = {
      id: `sim-group-${crypto.randomUUID().slice(0, 8)}`, name: body.name!, description: body.description ?? null,
      created_by: req.user.user_id, created_at: at, updated_at: at, members: [], grants: [],
    };
    groups.push(group);
    log(ws, req, 'GROUP_CREATED', { group_id: group.id }, { name: group.name });
    saveWorkspaces();
    return json(201, groupRead(group));
  },

  'GET /access-groups/:id': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const ws = wsOf(req);
    const group = groupOf(ws, req.params.id ?? '');
    return group ? json(200, groupDetail(ws, group)) : groupNotFound();
  },

  'PATCH /access-groups/:id': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const ws = wsOf(req);
    const group = groupOf(ws, req.params.id ?? '');
    if (!group) return groupNotFound();
    const body = nameBody(req.body, false);
    if (body instanceof Response) return body;
    if (body.name && groupsOf(ws).some((g) => g !== group && sameName(g.name, body.name!))) return nameTaken(body.name);
    const before = { name: group.name, description: group.description };
    if (body.name) group.name = body.name;
    if (body.description !== undefined) group.description = body.description;
    group.updated_at = now();
    log(ws, req, 'GROUP_UPDATED', { group_id: group.id }, { before, after: body });
    saveWorkspaces();
    return json(200, groupRead(group));
  },

  'PUT /access-groups/:id/members/:userSub': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const ws = wsOf(req);
    const group = groupOf(ws, req.params.id ?? '');
    if (!group) return groupNotFound();
    const member = ws.members.find((m) => m.user_id === req.params.userSub && m.status === 'ACTIVE');
    if (!member) return problem(404, 'NOT_FOUND', 'No active member of this tenant has that id.');
    const existing = group.members.find((m) => m.user_sub === member.user_id);
    if (existing) return json(200, existing);
    if (group.members.length >= MAX_GROUP_MEMBERS) return problem(409, 'CONFLICT', `An access group has at most ${MAX_GROUP_MEMBERS} members.`);
    const row = { user_sub: member.user_id, display_name: member.name, added_by: req.user.user_id, added_at: now() };
    group.members.push(row);
    log(ws, req, 'MEMBER_ADDED', { group_id: group.id, subject_sub: member.user_id });
    saveWorkspaces();
    return json(200, row);
  },

  'DELETE /access-groups/:id/members/:userSub': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const ws = wsOf(req);
    const group = groupOf(ws, req.params.id ?? '');
    if (!group) return groupNotFound();
    const at = group.members.findIndex((m) => m.user_sub === req.params.userSub);
    if (at < 0) return problem(404, 'NOT_FOUND', 'That user is not in this access group.');
    const [gone] = group.members.splice(at, 1);
    log(ws, req, 'MEMBER_REMOVED', { group_id: group.id, subject_sub: gone?.user_sub ?? null });
    saveWorkspaces();
    return new Response(null, { status: 204 });
  },

  'PUT /access-groups/:id/grants/:setId': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const ws = wsOf(req);
    const group = groupOf(ws, req.params.id ?? '');
    if (!group) return groupNotFound();
    const set = (ws.social_sets ?? []).find((s) => s.social_set_id === req.params.setId);
    if (!set) return problem(404, 'NOT_FOUND', 'Social set not found.');
    const permission = (req.body as { permission?: unknown } | null)?.permission;
    if (permission !== 'view' && permission !== 'publish') {
      return fields({ loc: ['body', 'permission'], msg: "Choose 'view' or 'publish'.", type: 'enum' });
    }
    let grant = group.grants.find((g) => g.social_set_id === set.social_set_id);
    const previous = grant?.permission ?? null;
    if (previous !== permission) log(ws, req, 'GRANT_SET', { group_id: group.id, social_set_id: set.social_set_id }, { permission, previous });
    if (!grant) {
      if (group.grants.length >= MAX_GROUP_GRANTS) return problem(409, 'CONFLICT', `An access group has at most ${MAX_GROUP_GRANTS} grants.`);
      grant = { social_set_id: set.social_set_id, permission, granted_by: req.user.user_id, granted_at: now() };
      group.grants.push(grant);
    } else if (grant.permission !== permission) {
      Object.assign(grant, { permission, granted_by: req.user.user_id, granted_at: now() });
    }
    saveWorkspaces();
    return json(200, { ...grant, social_set_name: set.name } satisfies Schemas['GroupGrantRead']);
  },

  'DELETE /access-groups/:id/grants/:setId': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const ws = wsOf(req);
    const group = groupOf(ws, req.params.id ?? '');
    if (!group) return groupNotFound();
    const at = group.grants.findIndex((g) => g.social_set_id === req.params.setId);
    if (at < 0) return problem(404, 'NOT_FOUND', 'This access group has no grant on that social set.');
    const [removed] = group.grants.splice(at, 1);
    log(ws, req, 'GRANT_REMOVED', { group_id: group.id, social_set_id: req.params.setId ?? null }, { previous: removed?.permission ?? null });
    saveWorkspaces();
    return new Response(null, { status: 204 });
  },

  'GET /social-limits': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const ws = wsOf(req);
    const limits = ws.social_limits ?? DEFAULT_LIMITS;
    const connected = ws.accounts.filter((a) => isApiChannel(a) && a.state !== 'DISCONNECTED').length;
    const setCount = (ws.social_sets ?? []).length;
    const over = (limit: Schemas['LimitName'], configured: number, used: number, setId: string | null): Schemas['Overage'] =>
      ({ limit, configured, used, over_by: used - configured, social_set_id: setId, remedy: REMEDY[limit] });
    const overages: Schemas['Overage'][] = [];
    if (limits.max_connected_accounts != null && connected > limits.max_connected_accounts) overages.push(over('max_connected_accounts', limits.max_connected_accounts, connected, null));
    if (limits.max_social_sets != null && setCount > limits.max_social_sets) overages.push(over('max_social_sets', limits.max_social_sets, setCount, null));
    const perSet = limits.max_accounts_per_set;
    if (perSet != null) {
      for (const s of ws.social_sets ?? []) {
        const used = accountsIn(ws, s.social_set_id).length;
        if (used > perSet) overages.push(over('max_accounts_per_set', perSet, used, s.social_set_id));
      }
    }
    return json(200, { limits, usage: { connected_accounts: connected, social_sets: setCount }, overages } satisfies Schemas['SocialLimitsRead']);
  },

  'GET /social-access-events': (req) => {
    const denied = needCap(req, 'membership:manage');
    if (denied) return denied;
    const ws = wsOf(req);
    const by = (k: 'account_id' | 'social_set_id' | 'group_id') => req.query.get(k);
    const rows = [...(ws.access_events ?? [])].reverse()
      .filter((e) => (['account_id', 'social_set_id', 'group_id'] as const).every((k) => !by(k) || e[k] === by(k)));
    const result = page(req, rows);
    return result instanceof Response ? result : json(200, result);
  },

  'GET /channel-capabilities': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    // NRC-31 (Dinesh's branch): each channel says whether publishing works, and X is listed waiting for approval.
    const items = Object.values(recordsOf(req)).filter((r): r is Schemas['CapabilityRecord'] => !!r).map((r) => withChannelStatus(r));
    const x = nrc31.registry.items.find((i) => i.network === 'x');
    return json(200, { items: x ? [...items, x] : items });
  },

  /** The composer's preflight, in dispatch_gate.evaluate's order. It reads only and records nothing. */
  'POST /publish-checks': (req) => {
    const denied = needCap(req, 'creative:read');
    if (denied) return denied;
    const b = (req.body ?? {}) as { account_id?: unknown; content_type?: unknown; study_id?: unknown };
    if (typeof b.account_id !== 'string' || typeof b.study_id !== 'string' || typeof b.content_type !== 'string') {
      return fields({ loc: ['body'], msg: 'Send account_id, content_type and study_id.', type: 'missing' });
    }
    const ws = wsOf(req);
    const account = ws.accounts.find((a) => a.account_id === b.account_id && isApiChannel(a));
    if (!account) return problem(404, 'NOT_FOUND', 'Account not found.');
    const blocked = (reason: Schemas['DispatchBlock'], details: Record<string, unknown> = {}) =>
      json(200, { allowed: false, reason, message: BLOCK_MESSAGE[reason], details, authorization: null } satisfies Schemas['PublishCheckRead']);
    if (needCap(req, 'publication:manage')) return blocked('ROLE_NOT_ALLOWED');
    if (!(req.data.STUDIES[req.tenantId ?? ''] ?? []).some((st) => st.study_id === b.study_id)) return blocked('STUDY_NOT_ALLOWED', { study_id: b.study_id });
    const setId = account.social_set_id || null;
    if (!setId) return blocked('ACCOUNT_NOT_IN_SET', { social_set_id: null, expected_social_set_id: null });
    const permission = permissionsOf(req, ws).get(setId) ?? null;
    if (permission !== 'publish') return blocked('GROUP_PERMISSION_MISSING', { social_set_id: setId, permission });
    const record = recordsOf(req)[account.channel];
    const publishable = account.state === 'CONNECTED' || account.state === 'TEST_ONLY';
    if (!record || !publishable || !record.formats.some((f) => f.enabled)) return blocked('ACCOUNT_NOT_PUBLISHABLE', { state: account.state });
    const rule = record.formats.find((f) => f.content_type === b.content_type);
    if (!rule || !rule.enabled || rule.support === 'unsupported') {
      return blocked('CONTENT_TYPE_NOT_AVAILABLE', { content_type: b.content_type, support: rule?.support ?? null, enabled: !!rule?.enabled });
    }
    return json(200, {
      allowed: true, reason: null, message: 'Allowed.', details: {},
      authorization: {
        tenant_id: req.tenantId ?? '', actor_sub: req.user.user_id, account_id: account.account_id, social_set_id: setId, study_id: b.study_id,
        content_type: b.content_type as Schemas['ContentType'], capability_version: record.version, authorized_at: now(),
      },
    } satisfies Schemas['PublishCheckRead']);
  },
};

/** NRC-31: only Facebook and Instagram publish today; the other built connectors are not sending posts yet. */
function withChannelStatus(r: Schemas['CapabilityRecord']): Schemas['CapabilityRecord'] & Record<string, unknown> {
  const ready = r.network === 'facebook' || r.network === 'instagram';
  return {
    ...r,
    status: ready ? 'ready' : 'not_built',
    publishing_available: ready,
    status_reason: ready ? null : 'This app does not send posts to this channel yet.',
    publishable_content_types: ready ? r.formats.filter((f) => f.enabled).map((f) => f.content_type) : [],
  };
}
