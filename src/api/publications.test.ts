import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { isApiError } from './errors';
import * as S from './schemas.gen';
import { newPublicationKey, publicationsApi, PublicationReadSchema } from './publications';
import samples from './__fixtures__/publications.nrc49.json';

/**
 * The publishing calls of NRC-14/NRC-49 (backend PR #52), checked against the backend's own sample
 * responses (contracts/examples/publications.json, copied here unchanged).
 */

const PUB = '3f6a9c2e-1b4d-4e7f-8a0b-2c5d8e1f4a7b';
const CREATIVE = '5d2c8e1a-7b3f-4a6d-9e0c-1b2a3c4d5e6f';
const ACCOUNT = '2c4e6a8b-0d1f-4b3c-9e5d-7f9a1b3c5d7e';

interface Call { url: string; method: string; headers: Record<string, string>; body: unknown }
const calls: Call[] = [];
const reply = (status: number, body: unknown) => {
  const fetchStub = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, method: init?.method ?? 'GET', headers: init?.headers as Record<string, string>,
      body: init?.body ? JSON.parse(init.body as string) : undefined,
    });
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  });
  configureHttp({ fetch: fetchStub, tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing' });
};
beforeEach(() => { calls.length = 0; });

describe('the backend samples', () => {
  // These samples predate #93's batch_id, as today's API does: the app's schema reads them as made on their own.
  it('every publication sample reads with the app schema', () => {
    for (const k of ['publication_scheduled', 'publication_published', 'publication_published_simulated', 'publication_unknown'] as const) {
      expect(PublicationReadSchema.safeParse(samples[k].body).success, k).toBe(true);
    }
    expect(S.PublicationPage.extend({ items: S.PublicationSummary.omit({ batch_id: true }).array() }).safeParse(samples.publications_page.body).success).toBe(true);
    expect(S.PublishingControlsRead.safeParse(samples.publishing_paused.body).success).toBe(true);
  });
});

describe('publicationsApi.create', () => {
  const body: S.PublicationCreate = {
    publish_now: false, scheduled_local_time: '2026-12-10T09:30:00', timezone: 'America/New_York', creative_id: CREATIVE, creative_version: 3,
    approval_id: 'e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b', approval_manifest_hash: '4c1fe8a09b7d3c2e5f6a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0e',
    channel_account_id: ACCOUNT, content_type: 'image', asset_id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  };

  it('posts to /publications with the Idempotency-Key and reads the 202 answer', async () => {
    reply(202, samples.publication_scheduled.body);
    const key = newPublicationKey();
    const p = await publicationsApi.create(body, key);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.test/v1/marketing/publications');
    expect(calls[0].headers['Idempotency-Key']).toBe(key);
    expect(calls[0].body).toEqual(body);
    expect(p.state).toBe('SCHEDULED');
    expect(p.attempts).toHaveLength(1);
  });

  it('makes a new key for each action', () => {
    expect(newPublicationKey()).not.toBe(newPublicationKey());
    expect(newPublicationKey()).toMatch(/^[A-Za-z0-9_-]{8,128}$/);
  });

  it.each([
    ['error_stale_approval', 409, 'PUBLICATION_NOT_ALLOWED'],
    ['error_approval_for_another_account', 409, 'PUBLICATION_NOT_ALLOWED'],
    ['error_ambiguous_local_time', 422, 'SCHEDULE_TIME_INVALID'],
  ] as const)('surfaces %s with its code, details and request id', async (name, status, code) => {
    reply(status, samples[name].body);
    const err = await publicationsApi.create(body, 'key_12345678').catch((e: unknown) => e);
    expect(isApiError(err)).toBe(true);
    if (!isApiError(err)) return;
    expect([err.status, err.code, err.requestId]).toEqual([status, code, samples[name].body.request_id]);
  });

  it('keeps the reason and the stale reasons of an expired approval', async () => {
    reply(409, samples.error_stale_approval.body);
    const err = await publicationsApi.create(body, 'key_12345678').catch((e: unknown) => e);
    expect((err as { details: unknown }).details).toMatchObject({ reason: 'APPROVAL_NOT_FRESH', stale_reasons: ['CONTENT_CHANGED'] });
  });
});

describe('publicationsApi.list', () => {
  it('reads a page and asks for the next older one with before', async () => {
    reply(200, samples.publications_page.body);
    const page = await publicationsApi.list({ state: 'BLOCKED', creativeId: CREATIVE, channelAccountId: ACCOUNT, before: '2026-12-02T10:15:00Z', limit: 2 });
    const u = new URL(calls[0].url);
    expect(u.pathname).toBe('/v1/marketing/publications');
    expect(Object.fromEntries(u.searchParams)).toEqual({ state: 'BLOCKED', creative_id: CREATIVE, channel_account_id: ACCOUNT, before: '2026-12-02T10:15:00Z', limit: '2' });
    expect(page.items).toHaveLength(2);
    expect(page.next_before).toBe('2026-12-02T10:15:00Z');
  });

  it('always asks for a page size: the contract default of 50 when none is given', async () => {
    reply(200, { items: [], next_before: null });
    await publicationsApi.list();
    expect(calls[0].url).toBe('https://api.test/v1/marketing/publications?limit=50');
  });
});

describe('publicationsApi.get', () => {
  it('reads one publication with its attempts', async () => {
    reply(200, samples.publication_unknown.body);
    const p = await publicationsApi.get(samples.publication_unknown.body.publication_id);
    expect(calls[0].method).toBe('GET');
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/publications/${samples.publication_unknown.body.publication_id}`);
    expect(p.state).toBe('UNKNOWN');
    expect(p.attempts[0].failure_code).toBe('PROVIDER_OUTCOME_UNKNOWN');
  });

  it('refuses an id that could change the path', async () => {
    reply(200, samples.publication_unknown.body);
    await expect(publicationsApi.get('../publishing-controls')).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(0);
  });
});

describe('cancel, reschedule and retry carry If-Match', () => {
  it('cancel posts to /cancel with If-Match "<version>"', async () => {
    reply(200, samples.publication_scheduled.body);
    await publicationsApi.cancel(PUB, 1, 'key_12345678');
    expect([calls[0].method, calls[0].url]).toEqual(['POST', `https://api.test/v1/marketing/publications/${PUB}/cancel`]);
    expect(calls[0].headers['If-Match']).toBe('"1"');
    expect(calls[0].headers['Idempotency-Key']).toBe('key_12345678');
  });

  it('reschedule posts the new time to /reschedule with If-Match', async () => {
    reply(200, samples.publication_scheduled.body);
    const body = { publish_now: false, scheduled_local_time: '2026-12-11T10:00:00', timezone: 'America/New_York' };
    await publicationsApi.reschedule(PUB, 4, body, 'key_12345678');
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/publications/${PUB}/reschedule`);
    expect(calls[0].headers['If-Match']).toBe('"4"');
    expect(calls[0].body).toEqual(body);
  });

  it('retry posts to /retry with If-Match and reads the 202 answer', async () => {
    reply(202, samples.publication_scheduled.body);
    await publicationsApi.retry(PUB, 3, 'key_12345678');
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/publications/${PUB}/retry`);
    expect(calls[0].headers['If-Match']).toBe('"3"');
  });

  it('a 409 on cancel keeps the state and the residual risk', async () => {
    reply(409, samples.error_cancel_after_publish.body);
    const err = await publicationsApi.cancel(PUB, 5, 'key_12345678').catch((e: unknown) => e);
    expect(isApiError(err) && err.code).toBe('PUBLICATION_STATE_CONFLICT');
    expect((err as { details: unknown }).details).toMatchObject({ state: 'PUBLISHED' });
  });

  it('keeps the current version of a 412 VERSION_CONFLICT', async () => {
    reply(412, { code: 'VERSION_CONFLICT', message: 'Someone changed it.', request_id: 'req-1', details: { current_version: 6 }, retryable: false });
    const err = await publicationsApi.retry(PUB, 3, 'key_12345678').catch((e: unknown) => e);
    expect(isApiError(err) && [err.status, err.kind, err.code]).toEqual([412, 'stale', 'VERSION_CONFLICT']);
    expect((err as { details: unknown }).details).toEqual({ current_version: 6 });
  });

  it('keeps a 428 when If-Match is missing', async () => {
    reply(428, { code: 'PRECONDITION_REQUIRED', message: 'If-Match missing.', request_id: 'req-2', details: null, retryable: false });
    const err = await publicationsApi.cancel(PUB, 1, 'key_12345678').catch((e: unknown) => e);
    expect(isApiError(err) && err.status).toBe(428);
  });
});

describe('publicationsApi.reconcile', () => {
  it('posts the resolution and the note to /reconcile (no If-Match)', async () => {
    reply(202, samples.publication_published.body);
    const body = { resolution: 'confirmed_not_published' as const, provider_post_id: null, note: 'Checked the Page: the post is not there.' };
    await publicationsApi.reconcile(PUB, body, 'key_12345678');
    expect([calls[0].method, calls[0].url]).toEqual(['POST', `https://api.test/v1/marketing/publications/${PUB}/reconcile`]);
    expect(calls[0].headers['If-Match']).toBeUndefined();
    expect(calls[0].body).toEqual(body);
  });
});

describe('publishing controls', () => {
  it('reads the controls', async () => {
    reply(200, samples.publishing_paused.body);
    const c = await publicationsApi.controls();
    expect(calls[0].url).toBe('https://api.test/v1/marketing/publishing-controls');
    expect(c.tenant_paused).toBe(true);
  });

  it('pause posts the reason', async () => {
    reply(200, samples.publishing_paused.body);
    await publicationsApi.pause('Wrong study phone number on the landing page', 'key_12345678');
    expect([calls[0].method, calls[0].url]).toEqual(['POST', 'https://api.test/v1/marketing/publishing-controls/pause']);
    expect(calls[0].body).toEqual({ reason: 'Wrong study phone number on the landing page' });
  });

  it('resume posts with no body', async () => {
    reply(200, { ...samples.publishing_paused.body, tenant_paused: false, reason: null });
    const c = await publicationsApi.resume('key_12345678');
    expect([calls[0].method, calls[0].url]).toEqual(['POST', 'https://api.test/v1/marketing/publishing-controls/resume']);
    expect(calls[0].body).toBeUndefined();
    expect(c.tenant_paused).toBe(false);
  });
});
