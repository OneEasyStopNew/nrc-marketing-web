import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { approvalsApi } from './approvals';
import { publicationsApi } from './publications';
import { mediaItemsApi, mediaItemsProblem, multiImageRule } from './mediaItems';
import fx from './__fixtures__/meta_formats.nrc32.json';

/**
 * The image list of a carousel or multi-photo post (NRC-32, Dinesh's API PR #100), checked against
 * the backend's own sample responses (contracts/examples/meta_formats.json at #100's head 220038e,
 * copied unchanged).
 */

const CID = '7e3a9c5b-1d2f-4e8a-b6c4-0f9e8d7c6b5a';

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

describe('mediaItemsApi', () => {
  it('sets the whole list, in order, against the version the person edited', async () => {
    reply(200, fx.media_items_set.body);
    const ids = fx.media_items_set.body.asset_ids;
    const read = await mediaItemsApi.set(CID, '"2"', ids);
    expect(calls[0].method).toBe('PUT');
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/creatives/${CID}/media-items`);
    expect(calls[0].headers['If-Match']).toBe('"2"');
    expect(calls[0].body).toEqual({ asset_ids: ids });
    expect(read.revision).toBe(1);
    expect(read.asset_ids).toEqual(ids);
  });

  it('reads one version\'s list', async () => {
    reply(200, fx.media_items_set.body);
    await mediaItemsApi.get(CID, 2);
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/creatives/${CID}/media-items?version=2`);
  });

  it('reads a single-image post as an empty list (revision 0)', async () => {
    reply(200, { creative_id: CID, creative_version: 1, revision: 0, asset_ids: [], set_by: null, set_at: null });
    const read = await mediaItemsApi.get(CID);
    expect(calls[0].url).toBe(`https://api.test/v1/marketing/creatives/${CID}/media-items`);
    expect(read.asset_ids).toEqual([]);
  });
});

describe('the multi-image manifest (#100)', () => {
  it('lists the images in order, one image check each, and names the image a blocker is about', async () => {
    reply(200, fx.manifest_carousel_image_not_validated.body);
    const m = await approvalsApi.manifest(CID, { channelAccountId: '6b8d0f2a-4c6e-4a1b-8d3f-5e7a9c1b3d5f' });
    expect(m.manifest.assets?.map((a) => a.asset_id)).toEqual(fx.media_items_set.body.asset_ids);
    expect(m.manifest.validation_runs.filter((r) => r.input_kind === 'image').map((r) => r.asset_id)).toHaveLength(2);
    expect(m.blockers[0]).toMatchObject({ code: 'IMAGE_NOT_VALIDATED', asset_id: '1e0d9c8b-7a6f-4e5d-8c3b-2a1f0e9d8c7b', position: 1 });
  });
});

describe('multi-image publications (#100 samples)', () => {
  it.each(['publication_instagram_carousel_published', 'publication_instagram_carousel_item_processing', 'publication_instagram_carousel_item_failed', 'publication_facebook_multi_photo_published'] as const)('reads %s', async (key) => {
    reply(200, fx[key].body);
    const p = await publicationsApi.get(fx[key].body.publication_id);
    expect(p.content_type).toBe('multi_image');
    expect(p.asset_ids.length).toBeGreaterThan(1);
  });
});

describe('mediaItemsProblem', () => {
  it('says how many images the network takes', async () => {
    reply(409, fx.error_media_items_count.body);
    const e = await mediaItemsApi.set(CID, '"2"', ['a', 'b']).catch((err: unknown) => err);
    expect(mediaItemsProblem(e).message).toBe('Choose 2 to 10 images. Reference req-5b7d9f1a3c4e.');
  });

  it('names the images this version cannot list (404 details.asset_ids)', async () => {
    reply(404, { code: 'NOT_FOUND', message: 'Not found.', request_id: 'r1', details: { asset_ids: ['x1'] }, retryable: false });
    const e = await mediaItemsApi.set(CID, '"2"', ['x1', 'x2']).catch((err: unknown) => err);
    const p = mediaItemsProblem(e, () => 'Image 1');
    expect(p.message).toBe('Image 1 cannot be in this post. Remove it. Reference r1.');
    expect(p.assetIds).toEqual(['x1']);
  });

  it('reloads after someone saved a newer version (412)', async () => {
    reply(412, { code: 'VERSION_CONFLICT', message: 'Stale.', request_id: 'r2', details: { current_version: 3 }, retryable: false });
    const e = await mediaItemsApi.set(CID, '"2"', ['a', 'b']).catch((err: unknown) => err);
    expect(mediaItemsProblem(e).reload).toBe(true);
  });

  it('marks a format that takes one image as not available', async () => {
    reply(409, { code: 'MEDIA_ITEMS_NOT_SUPPORTED', message: 'No.', request_id: 'r3', details: { reason: 'POST_FORMAT' }, retryable: false });
    const e = await mediaItemsApi.set(CID, '"2"', ['a', 'b']).catch((err: unknown) => err);
    expect(mediaItemsProblem(e).message).toMatch(/^Not available/);
  });
});

describe('multiImageRule', () => {
  const formats = (enabled: boolean, support: 'supported' | 'unsupported', min: number | null, max: number | null) => [{
    content_type: 'multi_image' as const, support, enabled, note: null, max_items: max, min_items: min, mime_types: [],
    max_bytes: null, min_duration_seconds: null, max_duration_seconds: null, min_aspect_ratio: null, max_aspect_ratio: null,
  }];

  it('reads the limits of a network that publishes several images now', () => {
    expect(multiImageRule([{ network: 'instagram', formats: formats(true, 'supported', 2, 10) }], 'instagram')).toEqual({ network: 'instagram', min: 2, max: 10 });
  });

  it('is null when the network does not, or not yet', () => {
    expect(multiImageRule([{ network: 'threads', formats: formats(false, 'supported', 2, 20) }], 'threads')).toBeNull();
    expect(multiImageRule([{ network: 'linkedin', formats: formats(true, 'unsupported', 2, 20) }], 'linkedin')).toBeNull();
    expect(multiImageRule([{ network: 'instagram', formats: [] }], 'instagram')).toBeNull();
    expect(multiImageRule(undefined, 'instagram')).toBeNull();
  });
});
