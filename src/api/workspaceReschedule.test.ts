import { describe, expect, it, vi } from 'vitest';
import { isApiError } from './errors';
import { configureHttp } from './http';
import { pinMatchesRow, POST_CHANGED, workspaceApi } from './workspace';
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

const paths = (sent: Sent[]) => sent.map((s) => `${s.method} ${new URL(s.url).pathname}`);

/** The version a move or cancel acts on is read when the person opens the post (Vishnu, PR #34). */
describe('workspaceApi.pinPublication', () => {
  it('reads the version and the time the post holds', async () => {
    const sent = fake(() => answer(read));
    const pin = await workspaceApi.pinPublication('pub-1');
    expect(paths(sent)).toEqual(['GET /v1/marketing/publications/pub-1']);
    expect(pin).toEqual({ version: read.version, publish_at: read.scheduled_local_time, timezone: read.timezone });
  });

  it('matches the row the person clicked only while it still holds that time and zone', () => {
    const pin = { version: 3, publish_at: '2026-12-11T10:00:00', timezone: 'America/New_York' };
    expect(pinMatchesRow({ publish_at: '2026-12-11T10:00', timezone: 'America/New_York' }, pin)).toBe(true);
    expect(pinMatchesRow({ publish_at: '2026-12-11T09:00', timezone: 'America/New_York' }, pin)).toBe(false);
    expect(pinMatchesRow({ publish_at: '2026-12-11T10:00', timezone: 'America/Chicago' }, pin)).toBe(false);
  });
});

/** The calendar and planner move a post with the contract's PublicationReschedule body (API main). */
describe('workspaceApi.reschedule', () => {
  it('sends publish_now, scheduled_local_time and timezone, and reads the PublicationRead answer', async () => {
    const sent = fake(() => answer({ ...read, version: 4 }));
    const moved = await workspaceApi.reschedule('pub-1', 3, '2026-12-11T10:00', 'America/New_York');
    expect(sent[0].body).toEqual({ publish_now: false, scheduled_local_time: '2026-12-11T10:00:00', timezone: 'America/New_York' });
    expect(moved).toEqual({ publish_at: read.scheduled_local_time, timezone: read.timezone, version: 4 });
  });

  // Vishnu, PR #34: no fresh read before the change, or a move made in between is silently overwritten.
  it('sends the version it is given as If-Match, with no read first, and an Idempotency-Key', async () => {
    const sent = fake(() => answer(read));
    await workspaceApi.reschedule('pub-1', 3, '2026-12-11T10:00', 'America/New_York');
    expect(paths(sent)).toEqual(['POST /v1/marketing/publications/pub-1/reschedule']);
    expect(sent[0].ifMatch).toBe('"3"');
    expect(sent[0].key).toMatch(/^reschedule_[0-9a-f]{32}$/);
  });

  it('says plainly that the post changed when the version moved on (412)', async () => {
    fake(() => answer({ code: 'VERSION_CONFLICT', message: 'Send If-Match with the version you edited, e.g. If-Match: "3".' }, 412));
    const e = await workspaceApi.reschedule('pub-1', 3, '2026-12-11T10:00', 'America/New_York').catch((x: unknown) => x);
    expect(isApiError(e) && e.status).toBe(412);
    expect(isApiError(e) && e.message).toBe(POST_CHANGED);
  });
});

describe('workspaceApi.cancelPublication', () => {
  it('cancels the version it is given (If-Match), with no read first, and an Idempotency-Key', async () => {
    const sent = fake(() => answer({ ...read, state: 'CANCELLED' }));
    await workspaceApi.cancelPublication('pub-1', 5);
    expect(paths(sent)).toEqual(['POST /v1/marketing/publications/pub-1/cancel']);
    expect(sent[0].ifMatch).toBe('"5"');
    expect(sent[0].key).toMatch(/^cancel_[0-9a-f]{32}$/);
  });

  it('says plainly that the post changed when it was refused for the version (428 or 412)', async () => {
    fake(() => answer({ code: 'PRECONDITION_REQUIRED', message: 'Send If-Match.' }, 428));
    const e = await workspaceApi.cancelPublication('pub-1', 5).catch((x: unknown) => x);
    expect(isApiError(e) && e.message).toBe(POST_CHANGED);
  });
});
