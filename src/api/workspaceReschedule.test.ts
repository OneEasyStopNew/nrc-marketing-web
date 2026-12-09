import { describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { workspaceApi } from './workspace';
import samples from './__fixtures__/publications.nrc49.json';

/** The calendar and planner move a post with the contract's PublicationReschedule body (API main). */
describe('workspaceApi.reschedule', () => {
  it('sends publish_now, scheduled_local_time and timezone, and reads the PublicationRead answer', async () => {
    const sent: unknown[] = [];
    configureHttp({
      fetch: vi.fn((_: RequestInfo | URL, init?: RequestInit) => {
        sent.push(JSON.parse(init?.body as string));
        return Promise.resolve(new Response(JSON.stringify(samples.publication_scheduled.body), { status: 200, headers: { 'content-type': 'application/json' } }));
      }),
      tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing',
    });
    const moved = await workspaceApi.reschedule('pub-1', '2026-12-11T10:00', 'America/New_York');
    expect(sent[0]).toEqual({ publish_now: false, scheduled_local_time: '2026-12-11T10:00:00', timezone: 'America/New_York' });
    expect(moved).toEqual({ publish_at: samples.publication_scheduled.body.scheduled_local_time, timezone: samples.publication_scheduled.body.timezone });
  });
});
