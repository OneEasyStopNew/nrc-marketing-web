import { afterEach, describe, expect, it } from 'vitest';
import { configureHttp } from './http';
import { workspaceApi } from './workspace';

// Archive and restore are a soft delete on API main (Firoz, 4 Dec 2026): POST /assets/{id}/archive
// and /restore, both answering the file's ArchiveState. DELETE /media/{id} is gone.
const ASSET = '00000000-0000-4000-8000-0000000000a1';
const calls: { method: string; url: string; body: unknown }[] = [];
const answer = (json: unknown): typeof fetch => (input, init) => {
  calls.push({ method: init?.method ?? 'GET', url: input as string, body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined });
  return Promise.resolve(new Response(JSON.stringify(json), { status: 200, headers: { 'content-type': 'application/json' } }));
};

describe('workspaceApi: removing a file from the library', () => {
  afterEach(() => { calls.length = 0; configureHttp({ baseUrl: '', fetch: globalThis.fetch }); });

  it('archives with POST /assets/{id}/archive and the reason', async () => {
    const archived = { archived_at: '2026-12-04T09:00:00Z', archived_by: 'sim-user', reason: '[SYNTHETIC] Duplicate' };
    configureHttp({ baseUrl: '', fetch: answer({ asset_id: ASSET, archived }), tokens: null });
    const out = await workspaceApi.archiveMedia(ASSET, '[SYNTHETIC] Duplicate');
    expect(out.archived?.archived_by).toBe('sim-user');
    expect(calls[0]).toMatchObject({ method: 'POST', url: `/assets/${ASSET}/archive`, body: { reason: '[SYNTHETIC] Duplicate' } });
  });

  it('restores with POST /assets/{id}/restore', async () => {
    configureHttp({ baseUrl: '', fetch: answer({ asset_id: ASSET, archived: null }), tokens: null });
    const out = await workspaceApi.restoreMedia(ASSET);
    expect(out.archived).toBeNull();
    expect(calls[0]).toMatchObject({ method: 'POST', url: `/assets/${ASSET}/restore` });
  });
});
