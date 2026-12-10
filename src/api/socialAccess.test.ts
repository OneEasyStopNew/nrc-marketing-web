import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { isApiError } from './errors';
import { accessGroupsApi, socialSetsApi } from './socialAccess';
import samples from './__fixtures__/socialAccess.nrc31.json';

/**
 * Social sets and access groups (NRC-31, NRC-58): who may see and publish to which accounts.
 * The answers are the API's own contract examples, so a client that drifts from the contract
 * fails here.
 */

const BASE = 'https://api.test/v1/marketing';
const SET = 'b4f6d8e0-2c3a-4b7d-9f1e-3a5b7d9f1c22';
const GROUP = 'd6b8f0a2-4e5c-4d9f-9b3a-5c7d9f1b3e44';
let calls: { method: string; url: string; body: unknown; headers: Record<string, string> }[] = [];
let answers: { status: number; body?: unknown }[] = [];
const reply = (status: number, body?: unknown) => answers.push({ status, body });

beforeEach(() => {
  calls = [];
  answers = [];
  configureHttp({
    baseUrl: BASE, tenantId: 'tenant-1', tokens: null,
    fetch: vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push({ method: init?.method ?? 'GET', url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined, headers: init?.headers as Record<string, string> });
      const a = answers.shift() ?? { status: 500 };
      return Promise.resolve(a.status === 204 ? new Response(null, { status: 204 }) : new Response(JSON.stringify(a.body), { status: a.status, headers: { 'content-type': 'application/json' } }));
    }),
  });
});

const setRead = samples.social_sets_for_a_publisher.body.items[1];
const groupDetail = samples.access_group_partial_permissions.body;

describe('socialSetsApi', () => {
  it('lists a page of sets with a cursor and limit, sending only the tenant header', async () => {
    reply(200, samples.social_sets_for_a_publisher.body);
    const page = await socialSetsApi.list({ cursor: 'c1', limit: 25 });
    expect(calls[0]).toMatchObject({ method: 'GET', url: `${BASE}/social-sets?cursor=c1&limit=25` });
    expect(calls[0].headers['X-Tenant-Id']).toBe('tenant-1');
    expect(calls[0].headers['Idempotency-Key']).toBeUndefined();
    expect(page.items.map((s) => s.permission)).toEqual(['view', 'publish']);
  });

  it('creates, reads and renames a set', async () => {
    reply(201, setRead); reply(200, setRead); reply(200, setRead);
    await socialSetsApi.create({ name: 'Brand South', description: null });
    await socialSetsApi.get(SET);
    await socialSetsApi.update(SET, { name: 'Brand South 2' });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([`POST ${BASE}/social-sets`, `GET ${BASE}/social-sets/${SET}`, `PATCH ${BASE}/social-sets/${SET}`]);
    expect(calls[0].body).toEqual({ name: 'Brand South', description: null });
    expect(calls[2].body).toEqual({ name: 'Brand South 2' });
  });

  it('lists the accounts of a set, puts an account in (moving it), and takes one out', async () => {
    reply(200, { items: [], next_cursor: null });
    reply(200, samples.account_moved_between_sets.body);
    reply(204);
    await socialSetsApi.accounts(SET, { limit: 50 });
    const moved = await socialSetsApi.addAccount(SET, 'acc-1');
    const removed = await socialSetsApi.removeAccount(SET, 'acc-1');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${BASE}/social-sets/${SET}/accounts?limit=50`, `PUT ${BASE}/social-sets/${SET}/accounts/acc-1`, `DELETE ${BASE}/social-sets/${SET}/accounts/acc-1`,
    ]);
    expect(moved.moved_from).toBe('a3e5c7d9-1b2f-4a6c-8e0d-2f4a6c8e0b11');
    expect(removed).toBeUndefined();
  });

  it('refuses an unsafe id without calling the API', async () => {
    const e = await socialSetsApi.get('../x').catch((x: unknown) => x);
    expect(isApiError(e) && e.status).toBe(404);
    expect(calls).toHaveLength(0);
  });
});

describe('accessGroupsApi', () => {
  it('lists, creates, reads and renames groups', async () => {
    reply(200, { items: [], next_cursor: null });
    reply(201, samples.access_group_empty.body);
    reply(200, groupDetail);
    reply(200, samples.access_group_empty.body);
    await accessGroupsApi.list({ limit: 10 });
    await accessGroupsApi.create({ name: 'Reviewers' });
    const detail = await accessGroupsApi.get(GROUP);
    await accessGroupsApi.update(GROUP, { description: 'Sees every set' });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${BASE}/access-groups?limit=10`, `POST ${BASE}/access-groups`, `GET ${BASE}/access-groups/${GROUP}`, `PATCH ${BASE}/access-groups/${GROUP}`,
    ]);
    expect(detail.grants.map((g) => g.permission)).toEqual(['view', 'publish']);
  });

  it('adds and removes a member by user id', async () => {
    reply(200, groupDetail.members[0]); reply(204);
    await accessGroupsApi.addMember(GROUP, 'user-1');
    await accessGroupsApi.removeMember(GROUP, 'user-1');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([`PUT ${BASE}/access-groups/${GROUP}/members/user-1`, `DELETE ${BASE}/access-groups/${GROUP}/members/user-1`]);
  });

  it('gives view or publish on a set, and takes it away', async () => {
    reply(200, groupDetail.grants[1]); reply(204);
    const g = await accessGroupsApi.grant(GROUP, SET, 'publish');
    await accessGroupsApi.revoke(GROUP, SET);
    expect(calls[0]).toMatchObject({ method: 'PUT', url: `${BASE}/access-groups/${GROUP}/grants/${SET}`, body: { permission: 'publish' } });
    expect(calls[1]).toMatchObject({ method: 'DELETE', url: `${BASE}/access-groups/${GROUP}/grants/${SET}` });
    expect(g.permission).toBe('publish');
  });
});
