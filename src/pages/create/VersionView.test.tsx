// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { http as mock, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { configureHttp } from '@/api/http';
import { VersionView } from './VersionView';

/**
 * One saved version of a draft, opened from the media library (8 Dec 2026). Media used to link
 * to the draft only, so the draft opened at its latest version and showed that version's image.
 * This page shows the version the image was made for, with that version's own image.
 */

const BASE = 'http://api.test/v1/marketing';
const ID = 'cccccccc-0000-4000-8000-000000000001';
vi.mock('@/auth/AuthProvider', () => ({ useSession: () => ({ context: { tenant: { tenant_id: 'tenant-1' } } }) }));

const creative = {
  headline: null, call_to_action: null, destination_url: null, site: null, audience: null, visual_instructions: null,
  id: ID, study_id: 'ssssssss-0000-4000-8000-000000000001', version: 5, original_prompt: 'Synthetic brief 1',
  current_prompt: 'Synthetic brief 5', caption: 'Synthetic caption 5', image_text: null, language: 'en', channel: 'facebook',
  post_format: 'feed_image', study_snapshot_id: 'snap-0001', study_snapshot_version: 2, asset_id: 'asset-v5', created_by: 'user-1',
  created_at: '2026-11-12T09:00:00Z', updated_at: '2026-11-14T09:30:00Z', validation_runs: [],
};
const version = (n: number, assetId: string | null) => ({
  headline: null, call_to_action: null, destination_url: null, site: null, audience: null, visual_instructions: null,
  image_text: n === 2 ? 'Synthetic words on the image' : null, version: n, current_prompt: `Synthetic brief ${n}`,
  caption: `Synthetic caption ${n}`, study_snapshot_id: 'snap-0001', language: 'en', channel: 'facebook', post_format: 'feed_image',
  asset_id: assetId, created_by: 'user-1', created_by_name: 'Synthetic Person', created_at: `2026-11-1${n}T10:00:00Z`,
});
const asset = (id: string) => ({
  asset_id: id, creative_id: ID, origin: 'generated', mime_type: 'image/png', width_px: 1080, height_px: 1080, size_bytes: 2048,
  checksum_sha256: 'a'.repeat(64), provider: null, model: null, created_at: '2026-11-12T10:00:00Z',
  download_url: `https://img.test/${id}.png`, download_url_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
});

const server = setupServer();
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
  configureHttp({ baseUrl: BASE, fetch: (input, init) => fetch(input, { ...init, signal: undefined }) });
});
afterEach(() => { server.resetHandlers(); cleanup(); });
afterAll(() => server.close());

const run = (id: string, kind: string, n: number, outcome: string) => ({
  validation_run_id: id, input_kind: kind, creative_version: n, state: 'SUCCEEDED', outcome, is_current: false, evaluated_at: '2026-11-12T10:05:00Z',
});

/**
 * The API: the draft is on version 5; versions 1 to 4 are older. Version 3 has no image. With
 * `pr82` it reads an older version with its own checks (Dinesh's PR 82); without it, as an API
 * from before it, it ignores creative_version and answers with the latest version.
 */
function serve({ pr82 = false } = {}) {
  server.use(
    mock.get(`${BASE}/creatives/:id`, ({ request }) => {
      const asked = Number(new URL(request.url).searchParams.get('creative_version') ?? 0);
      if (!pr82 || !asked || asked === 5) return HttpResponse.json(creative, { headers: { ETag: '"5"' } });
      const runs = asked === 2 ? [run('run-v2-brief', 'brief', 2, 'PASS'), run('run-v2-image', 'image', 2, 'FAIL')] : [];
      return HttpResponse.json({ ...creative, ...version(asked, `asset-v${asked}`), version: asked, current_version: 5, validation_runs: runs }, { headers: { ETag: '"5"' } });
    }),
    mock.get(`${BASE}/creatives/:id/versions`, ({ request }) => {
      const cursor = Number(new URL(request.url).searchParams.get('cursor') ?? 6);
      const all = [5, 4, 3, 2, 1].map((n) => version(n, n === 3 ? null : `asset-v${n}`));
      return HttpResponse.json({ items: all.filter((v) => v.version < cursor).slice(0, 1), next_cursor: null });
    }),
    mock.get(`${BASE}/assets/:id`, ({ params }) => HttpResponse.json(asset(String(params.id)))),
  );
}

function open(v: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/marketing/create/${ID}/versions/${v}`]}>
        <Routes>
          <Route path="/marketing/create/:creativeId/versions/:version" element={<VersionView />} />
          <Route path="/marketing/create/:creativeId" element={<p>The draft at its latest version</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('VersionView', () => {
  it('shows the image of the version that was opened, not the latest one', async () => {
    serve();
    open('2');
    const img = await screen.findByRole('img', { name: /version 2/i });
    expect(img.getAttribute('src')).toBe('https://img.test/asset-v2.png');
    expect(screen.queryByRole('img', { name: /version 5/i })).toBeNull();
  });

  it("shows that version's own text", async () => {
    serve();
    open('2');
    expect(await screen.findByText('Synthetic brief 2')).toBeTruthy();
    expect(screen.getByText('Synthetic caption 2')).toBeTruthy();
    expect(screen.getByText('Synthetic words on the image')).toBeTruthy();
    expect(screen.queryByText('Synthetic brief 5')).toBeNull();
  });

  it('says it is an older version and leads to the latest one', async () => {
    serve();
    open('2');
    expect(await screen.findByText(/the draft is now on version 5/i)).toBeTruthy();
    const latest = screen.getByRole('link', { name: /open the latest version/i });
    expect(latest.getAttribute('href')).toBe(`/marketing/create/${ID}`);
  });

  it('opens the draft page itself when the version is the latest one', async () => {
    serve();
    open('5');
    expect(await screen.findByText('The draft at its latest version')).toBeTruthy();
  });

  it('says so when no image was made for the version', async () => {
    serve();
    open('3');
    expect(await screen.findByText('No image was made for version 3')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('says so when the version does not exist', async () => {
    serve();
    open('9');
    expect(await screen.findByText('Version not found')).toBeTruthy();
  });

  it("shows that version's own checks, each with a link to its evidence (PR 82)", async () => {
    serve({ pr82: true });
    open('2');
    const evidence = await screen.findAllByRole('link', { name: 'Evidence' });
    expect(evidence.map((a) => a.getAttribute('href'))).toEqual([
      `/marketing/validation/${ID}/run-v2-brief`, `/marketing/validation/${ID}/run-v2-image`,
    ]);
  });

  it('says so when no check was run on the version (PR 82)', async () => {
    serve({ pr82: true });
    open('4');
    expect(await screen.findByText('No checks were run on version 4.')).toBeTruthy();
  });

  it("shows no checks as if they were this version's when the API is from before PR 82", async () => {
    serve();
    open('2');
    expect(await screen.findByText(/check results of earlier versions are not available yet/i)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Evidence' })).toBeNull();
  });

  it('treats a version that is not a number as not found, without asking the API for it', async () => {
    serve();
    open('abc');
    expect(await screen.findByText('Version not found')).toBeTruthy();
  });
});
