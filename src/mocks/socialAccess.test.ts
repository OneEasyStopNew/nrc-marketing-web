// @vitest-environment jsdom
import { assert, describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';

/**
 * The fake social sets and access groups (NRC-31, in API main): they must behave like the API
 * (app/services/social_sets.py), because the Social sets screen is built and tried against them.
 */

// The fake server answers from the local dummy data (src/mocks/data.ts), which is git-ignored.
const data = await loadMockData();
const withData = describe.skipIf(!data?.WORKSPACE);

const tokens: Record<string, string> = {};
const call = async (as: string, method: string, path: string, body?: unknown) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: res.status === 204 ? undefined : ((await res.json()) as unknown) };
};
const fail = (r: { body: unknown }) => S.ErrorBody.parse(r.body);
const sets = async (as = 'admin', q = 'limit=100') => S.SocialSetPage.parse((await call(as, 'GET', `/social-sets?${q}`)).body);
const unique = (base: string) => `${base} ${crypto.randomUUID().slice(0, 6)} (simulation)`;

withData('fake social sets', () => {
  it('lists sets by name, one page at a time, with a cursor for the next page', async () => {
    const all = await sets();
    const names = all.items.map((s) => s.name.toLowerCase());
    expect(names).toEqual([...names].sort());
    const first = await sets('admin', 'limit=1');
    expect(first.items).toHaveLength(1);
    if (all.items.length > 1) {
      assert(first.next_cursor);
      const second = await sets('admin', `limit=1&cursor=${first.next_cursor}`);
      expect(second.items[0]?.id).toBe(all.items[1]?.id);
    }
    expect((await call('admin', 'GET', '/social-sets?limit=10&cursor=not-a-set')).status).toBe(404);
  });

  it('shows an administrator every set with no permission, and a member only the sets their groups grant', async () => {
    const all = await sets();
    expect(all.items.every((s) => s.permission === null)).toBe(true);
    const mine = await sets('publisher');
    expect(mine.items.length).toBeLessThanOrEqual(all.items.length);
    expect(mine.items.every((s) => s.permission === 'view' || s.permission === 'publish')).toBe(true);
  });

  it('creates and renames a set; a name already used is NAME_TAKEN; only administrators may write', async () => {
    const name = unique('Set A');
    const made = await call('admin', 'POST', '/social-sets', { name, description: 'Region (simulation)' });
    expect(made.status).toBe(201);
    const set = S.SocialSetRead.parse(made.body);
    expect(set.account_count).toBe(0);
    const again = await call('admin', 'POST', '/social-sets', { name: name.toUpperCase() });
    expect(again.status).toBe(409);
    expect(fail(again).code).toBe('NAME_TAKEN');
    const renamed = S.SocialSetRead.parse((await call('admin', 'PATCH', `/social-sets/${set.id}`, { name: `${name} renamed` })).body);
    expect(renamed.name).toBe(`${name} renamed`);
    expect(S.SocialSetRead.parse((await call('admin', 'GET', `/social-sets/${set.id}`)).body).name).toBe(`${name} renamed`);
    expect((await call('publisher', 'POST', '/social-sets', { name: unique('No') })).status).toBe(403);
    expect((await call('admin', 'POST', '/social-sets', { name: '' })).status).toBe(422);
  });

  it('moves an account into a set and out of it again', async () => {
    const all = await sets();
    const from = all.items.find((s) => s.account_count > 0);
    assert(from, 'no set with accounts in the dummy data');
    const accounts = S.ChannelAccountPage.parse((await call('admin', 'GET', `/social-sets/${from.id}/accounts?limit=50`)).body);
    const account = accounts.items[0];
    assert(account);
    const to = S.SocialSetRead.parse((await call('admin', 'POST', '/social-sets', { name: unique('Move') })).body);
    const moved = await call('admin', 'PUT', `/social-sets/${to.id}/accounts/${account.id}`);
    expect(moved.status).toBe(200);
    expect(S.SetAccountBinding.parse(moved.body).moved_from).toBe(from.id);
    expect(S.SocialSetRead.parse((await call('admin', 'GET', `/social-sets/${to.id}`)).body).account_count).toBe(1);
    const removed = await call('admin', 'DELETE', `/social-sets/${to.id}/accounts/${account.id}`);
    expect(removed.status).toBe(204);
    expect((await call('admin', 'DELETE', `/social-sets/${to.id}/accounts/${account.id}`)).status).toBe(404);
    // Put it back so the other tests see the seed as it was.
    expect((await call('admin', 'PUT', `/social-sets/${from.id}/accounts/${account.id}`)).status).toBe(200);
  });

  it('keeps the plain list for the older screens', async () => {
    expect(Array.isArray((await call('admin', 'GET', '/social-sets')).body)).toBe(true);
  });
});

withData('fake access groups', () => {
  it('creates a group, adds a member, grants a set, and reads them back', async () => {
    const made = await call('admin', 'POST', '/access-groups', { name: unique('Group') });
    expect(made.status).toBe(201);
    const group = S.AccessGroupRead.parse(made.body);
    const member = await call('admin', 'PUT', `/access-groups/${group.id}/members/sim-publisher`);
    expect(member.status).toBe(200);
    expect(S.GroupMemberRead.parse(member.body).user_sub).toBe('sim-publisher');
    expect((await call('admin', 'PUT', `/access-groups/${group.id}/members/nobody-here`)).status).toBe(404);
    const set = (await sets()).items[0];
    assert(set);
    const grant = S.GroupGrantRead.parse((await call('admin', 'PUT', `/access-groups/${group.id}/grants/${set.id}`, { permission: 'view' })).body);
    expect(grant).toMatchObject({ social_set_id: set.id, social_set_name: set.name, permission: 'view' });
    const detail = S.AccessGroupDetail.parse((await call('admin', 'GET', `/access-groups/${group.id}`)).body);
    expect(detail).toMatchObject({ member_count: 1, grant_count: 1 });
    expect(detail.members[0]?.display_name).toBeTruthy();
    const page = S.AccessGroupPage.parse((await call('admin', 'GET', '/access-groups?limit=100')).body);
    expect(page.items.some((g) => g.id === group.id)).toBe(true);
  });

  it('a grant gives a member the set; revoking or removing takes it away', async () => {
    const group = S.AccessGroupRead.parse((await call('admin', 'POST', '/access-groups', { name: unique('Grant') })).body);
    const set = S.SocialSetRead.parse((await call('admin', 'POST', '/social-sets', { name: unique('Granted') })).body);
    await call('admin', 'PUT', `/access-groups/${group.id}/members/sim-creator`);
    expect((await sets('creator')).items.some((s) => s.id === set.id)).toBe(false);
    await call('admin', 'PUT', `/access-groups/${group.id}/grants/${set.id}`, { permission: 'publish' });
    expect((await sets('creator')).items.find((s) => s.id === set.id)?.permission).toBe('publish');
    expect((await call('admin', 'DELETE', `/access-groups/${group.id}/grants/${set.id}`)).status).toBe(204);
    expect((await sets('creator')).items.some((s) => s.id === set.id)).toBe(false);
    expect((await call('admin', 'DELETE', `/access-groups/${group.id}/members/sim-creator`)).status).toBe(204);
    expect((await call('admin', 'DELETE', `/access-groups/${group.id}/members/sim-creator`)).status).toBe(404);
  });

  it('refuses a duplicate group name, a bad permission and non-administrators', async () => {
    const name = unique('Dup');
    await call('admin', 'POST', '/access-groups', { name });
    expect(fail(await call('admin', 'POST', '/access-groups', { name })).code).toBe('NAME_TAKEN');
    const group = S.AccessGroupRead.parse((await call('admin', 'POST', '/access-groups', { name: unique('Perm') })).body);
    const set = (await sets()).items[0];
    assert(set);
    expect((await call('admin', 'PUT', `/access-groups/${group.id}/grants/${set.id}`, { permission: 'own' })).status).toBe(422);
    expect((await call('publisher', 'GET', '/access-groups?limit=10')).status).toBe(403);
  });
});

withData('fake social limits and history', () => {
  it('reports limits, usage and any overage to an administrator only', async () => {
    const r = await call('admin', 'GET', '/social-limits');
    expect(r.status).toBe(200);
    const l = S.SocialLimitsRead.parse(r.body);
    expect(l.usage.social_sets).toBe((await sets()).items.length);
    for (const o of l.overages) expect(o.over_by).toBe(o.used - o.configured);
    expect((await call('creator', 'GET', '/social-limits')).status).toBe(403);
  });

  it('records each change, newest first, and filters the history by set or group', async () => {
    const name = unique('Set H');
    const set = S.SocialSetRead.parse((await call('admin', 'POST', '/social-sets', { name })).body);
    await call('admin', 'PATCH', `/social-sets/${set.id}`, { description: 'Changed (simulation)' });
    const bySet = S.AccessEventPage.parse((await call('admin', 'GET', `/social-access-events?limit=10&social_set_id=${set.id}`)).body);
    expect(bySet.items.map((e) => e.action)).toEqual(['SET_UPDATED', 'SET_CREATED']);
    expect(bySet.items[1]?.details).toEqual({ name });

    const group = S.AccessGroupRead.parse((await call('admin', 'POST', '/access-groups', { name: unique('Group H') })).body);
    await call('admin', 'PUT', `/access-groups/${group.id}/grants/${set.id}`, { permission: 'view' });
    await call('admin', 'PUT', `/access-groups/${group.id}/grants/${set.id}`, { permission: 'publish' });
    const byGroup = S.AccessEventPage.parse((await call('admin', 'GET', `/social-access-events?limit=10&group_id=${group.id}`)).body);
    expect(byGroup.items.map((e) => e.action)).toEqual(['GRANT_SET', 'GRANT_SET', 'GROUP_CREATED']);
    expect(byGroup.items[0]?.details).toEqual({ permission: 'publish', previous: 'view' });

    const first = S.AccessEventPage.parse((await call('admin', 'GET', '/social-access-events?limit=1')).body);
    assert(first.next_cursor);
    const second = S.AccessEventPage.parse((await call('admin', 'GET', `/social-access-events?limit=1&cursor=${first.next_cursor}`)).body);
    expect(second.items[0]?.id).not.toBe(first.items[0]?.id);
    expect((await call('creator', 'GET', '/social-access-events')).status).toBe(403);
  });
});

withData('fake channel capabilities and publish check', () => {
  const studyOf = () => data!.STUDIES['sim-nrc']?.[0]?.study_id ?? 'none';
  const accounts = async () => S.ChannelAccountPage.parse((await call('admin', 'GET', '/channel-accounts?limit=100')).body).items;

  it('lists one record per network', async () => {
    // NRC-31 (Dinesh's branch) adds X, which the generated Network list does not know yet: read the names only.
    const r = (await call('creator', 'GET', '/channel-capabilities')).body as { items: { network: string; status: string }[] };
    expect(r.items.length).toBeGreaterThan(0);
    expect(new Set(r.items.map((x) => x.network)).size).toBe(r.items.length);
    expect(r.items.find((x) => x.network === 'x')?.status).toBe('waiting_for_platform_approval');
  });

  it('refuses an account in no set, and allows one a group of the publisher may publish to', async () => {
    const all = await accounts();
    const check = async (as: string, accountId: string | undefined) =>
      S.PublishCheckRead.parse((await call(as, 'POST', '/publish-checks', { account_id: accountId, content_type: 'image', study_id: studyOf() })).body);
    // An account taken out of a set is in no set.
    const temp = S.SocialSetRead.parse((await call('admin', 'POST', '/social-sets', { name: unique('Set P') })).body);
    const moved = all.find((a) => a.channel === 'facebook' && a.can_publish);
    assert(moved);
    const home = S.SetAccountBinding.parse((await call('admin', 'PUT', `/social-sets/${temp.id}/accounts/${moved.id}`)).body).moved_from;
    await call('admin', 'DELETE', `/social-sets/${temp.id}/accounts/${moved.id}`);
    expect(await check('publisher', moved.id)).toMatchObject({ allowed: false, reason: 'ACCOUNT_NOT_IN_SET', authorization: null });
    if (home) await call('admin', 'PUT', `/social-sets/${home}/accounts/${moved.id}`);

    const mine = (await sets('publisher')).items.filter((s) => s.permission === 'publish');
    for (const set of mine) {
      const inSet = S.ChannelAccountPage.parse((await call('admin', 'GET', `/social-sets/${set.id}/accounts?limit=100`)).body).items;
      const target = inSet.find((a) => a.can_publish && a.channel === 'facebook');
      if (!target) continue;
      const r = await check('publisher', target.id);
      expect(r.allowed).toBe(true);
      expect(r.authorization?.social_set_id).toBe(set.id);
      break;
    }
    const creator = S.PublishCheckRead.parse((await call('creator', 'POST', '/publish-checks', { account_id: all[0]?.id, content_type: 'image', study_id: studyOf() })).body);
    expect(creator.reason).toBe('ROLE_NOT_ALLOWED');
    expect((await call('admin', 'POST', '/publish-checks', { account_id: 'nope', content_type: 'image', study_id: studyOf() })).status).toBe(404);
  });
});
