import { describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { assetsApi } from './assets';

/** The library's Images / Videos switch is answered by the server (GET /media?kind=), so it works at any size. */
describe('assetsApi.media kind', () => {
  const asked: URL[] = [];
  configureHttp({
    fetch: vi.fn((input: RequestInfo | URL) => {
      asked.push(new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url));
      return Promise.resolve(new Response(JSON.stringify({ items: [], next_cursor: null }), { status: 200, headers: { 'content-type': 'application/json' } }));
    }),
    tokens: null, tenantId: null, baseUrl: 'https://api.test/v1/marketing',
  });

  it('asks for one kind only when one is chosen', async () => {
    await assetsApi.media(null, 20, undefined, 'video');
    await assetsApi.media(null, 20);
    expect(asked[0].searchParams.get('kind')).toBe('video');
    expect(asked[1].searchParams.has('kind')).toBe(false);
  });
});
