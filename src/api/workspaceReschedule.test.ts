import { describe, expect, it, vi } from 'vitest';
import { isApiError } from './errors';
import { configureHttp } from './http';
import { workspaceApi } from './workspace';
import samples from './__fixtures__/publications.nrc49.json';

interface Sent { method: string; url: string; body: unknown; ifMatch: string | null; key: string | null }

const read = samples.publication_scheduled.body;
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** A fake fetch: GET /publications/{id} answers the sample PublicationRead; the change answers `change`. */
function fake(change: () => Response): Sent[] {
  const sent: Sent[] = [];
  configureHttp({
    fetch: vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const method = init?.method ?? 'GET';
      const url = input instanceof Request ? input.url : input.toString();
      sent.push({ method, url, body: init?.body ? JSON.parse(init.body as string) : undefined, ifMatch: headers.get('If-Match'), key: headers.get('Idempotency-Key') });
      return Promise.resolve(method === 'GET' ? answer(read) : change());
    }),
    tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing',
  });
  return sent;
}

/** The calendar and planner move a post with the contract's PublicationReschedule body (API main). */
describe('workspaceApi.reschedule', () => {
  it('sends publish_now, scheduled_local_time and timezone, and reads the PublicationRead answer', async () => {
    const sent = fake(() => answer(read));
    const moved = await workspaceApi.reschedule('pub-1', '2026-12-11T10:00', 'America/New_York');
    expect(sent[1].body).toEqual({ publish_now: false, scheduled_local_time: '2026-12-11T10:00:00', timezone: 'America/New_York' });
    expect(moved).toEqual({ publish_at: read.scheduled_local_time, timezone: read.timezone });
  });

  // Staging, 10 Dec 2026: without If-Match the API answered 428 and nothing moved.
  it('reads the version first and sends it as If-Match, with an Idempotency-Key', async () => {
    const sent = fake(() => answer(read));
    await workspaceApi.reschedule('pub-1', '2026-12-11T10:00', 'America/New_York');
    expect(sent.map((s) => `${s.method} ${new URL(s.url).pathname}`)).toEqual([
      'GET /v1/marketing/publications/pub-1',
      'POST /v1/marketing/publications/pub-1/reschedule',
    ]);
    expect(sent[1].ifMatch).toBe(`"${read.version}"`);
    expect(sent[1].key).toMatch(/^reschedule_[0-9a-f]{32}$/);
  });

  it('says plainly that the post changed when the version moved on (412)', async () => {
    fake(() => answer({ code: 'VERSION_CONFLICT', message: 'Send If-Match with the version you edited, e.g. If-Match: "3".' }, 412));
    const e = await workspaceApi.reschedule('pub-1', '2026-12-11T10:00', 'America/New_York').catch((x: unknown) => x);
    expect(isApiError(e) && e.status).toBe(412);
    expect(isApiError(e) && e.message).toBe('This post changed since you opened it. Reload the page and try again.');
  });
});

describe('workspaceApi.cancelPublication', () => {
  it('reads the version first and cancels with If-Match and an Idempotency-Key', async () => {
    const sent = fake(() => answer({ ...read, state: 'CANCELLED' }));
    await workspaceApi.cancelPublication('pub-1');
    expect(sent.map((s) => `${s.method} ${new URL(s.url).pathname}`)).toEqual([
      'GET /v1/marketing/publications/pub-1',
      'POST /v1/marketing/publications/pub-1/cancel',
    ]);
    expect(sent[1].ifMatch).toBe(`"${read.version}"`);
    expect(sent[1].key).toMatch(/^cancel_[0-9a-f]{32}$/);
  });
});
