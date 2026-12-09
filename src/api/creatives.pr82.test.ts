import { describe, expect, it, vi } from 'vitest';
import { creativesApi } from './creatives';
import { configureHttp } from './http';
import samples from './__fixtures__/creatives.pr82.json';

/** Reading an older version of a post (Dinesh's API PR #82, merged in a6f4b95), against its own sample answers. */
const sent: string[] = [];
const answer = (body: unknown, status = 200) => {
  sent.length = 0;
  configureHttp({
    fetch: vi.fn((url: string) => {
      sent.push(url);
      return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ETag: '"2"' } }));
    }) as unknown as typeof fetch,
    tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing',
  });
};
const id = samples.creative_detail_checked.body.id;

describe('older versions of a post on API PR #82', () => {
  it('reads the current version with current_version', async () => {
    answer(samples.creative_edited.body);
    const { creative, etag } = await creativesApi.get(id);
    expect(creative.version).toBe(2);
    expect(creative.current_version).toBe(2);
    expect(etag).toBe('"2"');
  });

  it('asks for an older version by creative_version and reads its own checks', async () => {
    // The checked version 1, read after a version 2 was saved: current_version names the newest.
    answer({ ...samples.creative_detail_checked.body, current_version: 2 });
    const v = await creativesApi.getVersion(id, 1);
    expect(sent[0]).toBe(`https://api.test/v1/marketing/creatives/${id}?creative_version=1`);
    expect(v.version).toBe(1);
    expect(v.current_version).toBe(2);
    expect(v.validation_runs?.length).toBe(samples.creative_detail_checked.body.validation_runs.length);
  });

  it('refuses a version the post never had (404)', async () => {
    answer(samples.error_404.body, 404);
    await expect(creativesApi.getVersion(id, 9)).rejects.toMatchObject({ status: 404 });
  });
});
