import { describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { sessionApi } from './session';
import fx from './__fixtures__/session.nrc65.json';

/**
 * NRC-65/66, one-person mode: /me memberships and /context say whether the tenant runs in
 * one-person mode and whether this login may act alone (API PR #89, contracts/examples/d1.json,
 * copied unchanged). An API from before NRC-65 sends neither; the web then reads both as false,
 * so this build can go out before or after the API.
 */

const reply = (body: unknown) => {
  const fetchStub = vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })));
  configureHttp({ fetch: fetchStub, tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing' });
};
const without = <T extends Record<string, unknown>>(o: T, ...keys: string[]): T =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k))) as T;

describe('sessionApi one-person mode', () => {
  it('reads one_person_mode and acts_alone from /context', async () => {
    reply(fx.context.body);
    expect(await sessionApi.context()).toMatchObject({ one_person_mode: false, acts_alone: false });
    reply({ ...fx.context.body, one_person_mode: true, acts_alone: true });
    expect(await sessionApi.context()).toMatchObject({ one_person_mode: true, acts_alone: true });
  });

  it('reads both as false from an API that does not send them yet', async () => {
    reply(without(fx.context.body, 'one_person_mode', 'acts_alone'));
    expect(await sessionApi.context()).toMatchObject({ one_person_mode: false, acts_alone: false });
  });

  it('still reads /me when its memberships do not carry the new fields', async () => {
    reply({ ...fx.me.body, memberships: fx.me.body.memberships.map((m) => without(m, 'one_person_mode', 'acts_alone')) });
    expect((await sessionApi.me({})).tenants).toHaveLength(fx.me.body.memberships.length);
    reply(fx.me.body);
    expect((await sessionApi.me({})).tenants.map((t) => t.tenant_id)).toEqual(fx.me.body.memberships.map((m) => m.tenant_id));
  });
});
