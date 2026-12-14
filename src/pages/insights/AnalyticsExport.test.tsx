// @vitest-environment jsdom
import { useEffect } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { http as mock, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { configureHttp } from '@/api/http';
import samples from '@/api/__fixtures__/analyticsExports.pr114.json';
import { AnalyticsExport } from './AnalyticsExport';

/**
 * The Export dialog on Dashboards against Dinesh's API PR #114, answered with #114's own samples
 * (contracts/examples/analytics_exports.json): the states, a failed build and the API's refusals.
 */

const BASE = 'http://api.test/v1/marketing';
const ID = samples.create.body.export_id;
vi.mock('@/auth/AuthProvider', () => ({
  useSession: () => ({ me: { user_id: 'user-1' }, context: { tenant: { tenant_id: 'tenant-1' }, studies: [] } }),
}));

// jsdom has no modal dialog; Astryx opens its Modal with showModal.
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };

const server = setupServer();
beforeAll(() => { server.listen({ onUnhandledRequest: 'error' }); configureHttp({ baseUrl: BASE, fetch: (...a) => fetch(...a), tokens: null, tenantId: null }); });
afterEach(() => { server.resetHandlers(); cleanup(); });
afterAll(() => server.close());

type Body = Record<string, unknown>;
let started: { status: number; body: unknown };
let current: unknown;
let link: { status: number; body: unknown };
const posts: { body: Body; key: string | null }[] = [];
beforeEach(() => {
  posts.length = 0;
  started = { status: 202, body: samples.create.body };
  current = samples.ready.body;
  link = { status: 200, body: samples.download.body };
  server.use(
    mock.post(`${BASE}/analytics/exports`, async ({ request }) => {
      posts.push({ body: await request.json() as Body, key: request.headers.get('Idempotency-Key') });
      return HttpResponse.json(started.body as Body, { status: started.status });
    }),
    mock.get(`${BASE}/analytics/exports/:id`, () => HttpResponse.json(current as Body)),
    mock.get(`${BASE}/analytics/exports/:id/download`, () => HttpResponse.json(link.body as Body, { status: link.status })),
  );
});

let address = '';
function Where({ seen }: { seen: (search: string) => void }) {
  const { search } = useLocation();
  useEffect(() => seen(search), [search, seen]);
  return null;
}
const remember = (search: string) => { address = search; };
const QUERY = { from_date: '2026-11-01', to_date: '2026-11-30', time_zone: 'Asia/Kolkata' };
function show(search = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/marketing/insights${search}`]}><AnalyticsExport query={QUERY} /><Where seen={remember} /></MemoryRouter>
    </QueryClientProvider>,
  );
}
const open = (name: RegExp | string = 'Export') => fireEvent.click(screen.getByRole('button', { name }));
const dialog = () => screen.getByRole('dialog');

describe('Export on Dashboards (API #114)', () => {
  it('starts a CSV export of the chosen dates with a key, and keeps its id in the address', async () => {
    current = samples.running.body;
    show();
    open();
    expect(dialog().textContent).toContain('All three reports for 2026-11-01 to 2026-11-30, all studies.');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Start export' }));
    await waitFor(() => expect(address).toBe(`?export=${ID}`));
    expect(posts[0].body).toEqual({ ...QUERY, study_id: null, format: 'csv' });
    expect(posts[0].key).toMatch(/^export_[0-9a-f]{32}$/);
    expect(await within(dialog()).findByText('Preparing')).toBeTruthy();
  });

  it('finds the export again from the address, ready, with its size and the download', async () => {
    show(`?export=${ID}`);
    expect(await screen.findByRole('button', { name: 'Export: ready' })).toBeTruthy();
    open('Export: ready');
    expect(await within(dialog()).findByText('Ready')).toBeTruthy();
    expect(dialog().textContent).toContain('47 KB.');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    click.mockRestore();
    // The short-lived link is used at once and never put in the address.
    expect(address).toBe(`?export=${ID}`);
  });

  it('says why a build failed, and lets a new one start', async () => {
    current = samples.failed.body;
    show(`?export=${ID}`);
    open('Export');
    expect(await within(dialog()).findByText('The file could not be saved. Start a new export.')).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Start a new export' }));
    await waitFor(() => expect(address).toBe(''));
    expect(within(dialog()).getByRole('button', { name: 'Start export' })).toBeTruthy();
  });

  it('shows the API\'s words when too many exports are being built', async () => {
    started = { status: 429, body: samples.limit.body };
    show();
    open();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Start export' }));
    expect(await within(dialog()).findByText(samples.limit.body.message)).toBeTruthy();
    expect(address).toBe('');
  });

  it('shows the API\'s words when the file has expired', async () => {
    link = { status: 410, body: samples.expired.body };
    show(`?export=${ID}`);
    open(await screen.findByRole('button', { name: 'Export: ready' }).then(() => 'Export: ready'));
    fireEvent.click(await within(dialog()).findByRole('button', { name: 'Download' }));
    expect(await within(dialog()).findByText(samples.expired.body.message)).toBeTruthy();
  });

  // Vishnu, PR #37 review of #45: a lost response must not queue a second export on Try again.
  describe('one key for an unresolved attempt (API #114 replays a key it has seen)', () => {
    const jobs = new Map<string, Body>();
    let loseNext = false;
    const jobBody = (n: number): Body => ({ ...(samples.create.body as Body), export_id: `${ID.slice(0, -1)}${n.toString(16)}` });
    beforeEach(() => {
      jobs.clear();
      loseNext = false;
      server.use(
        mock.post(`${BASE}/analytics/exports`, async ({ request }) => {
          const key = request.headers.get('Idempotency-Key') ?? '';
          posts.push({ body: await request.json() as Body, key });
          // Same key: the export made the first time, not another one.
          if (!jobs.has(key)) jobs.set(key, jobBody(jobs.size));
          if (loseNext) { loseNext = false; return HttpResponse.error(); }
          return HttpResponse.json(jobs.get(key), { status: 202 });
        }),
      );
      current = samples.running.body;
    });
    const start = () => fireEvent.click(within(dialog()).getByRole('button', { name: 'Start export' }));

    it('sends the same key when the first response is lost, and the retry returns the original export id', async () => {
      loseNext = true;
      show();
      open();
      start();
      expect(await within(dialog()).findByText('Cannot reach NRC Marketing. Check your connection and try again.')).toBeTruthy();
      expect(address).toBe('');
      expect(jobs.size).toBe(1);
      const original = jobs.values().next().value!.export_id;

      start();
      await waitFor(() => expect(address).toBe(`?export=${String(original)}`));
      expect(posts).toHaveLength(2);
      expect(posts[1].key).toBe(posts[0].key);
      expect(jobs.size).toBe(1);
    });

    it('keeps the key through a server error, and sends a new one for a changed format', async () => {
      server.use(mock.post(`${BASE}/analytics/exports`, async ({ request }) => {
        posts.push({ body: await request.json() as Body, key: request.headers.get('Idempotency-Key') });
        return HttpResponse.json({ code: 'INTERNAL', message: 'Something failed.' }, { status: 503 });
      }));
      show();
      open();
      start();
      expect(await within(dialog()).findByText('Something failed.')).toBeTruthy();
      start();
      await waitFor(() => expect(posts).toHaveLength(2));
      expect(posts[1].key).toBe(posts[0].key);

      fireEvent.click(within(dialog()).getByText('JSON'));
      start();
      await waitFor(() => expect(posts).toHaveLength(3));
      expect(posts[2].body.format).toBe('json');
      expect(posts[2].key).not.toBe(posts[0].key);
    });

    it('sends a new key after the API refused the first one, and for a new export after a finished one', async () => {
      current = samples.ready.body;
      started = { status: 429, body: samples.limit.body };
      server.use(mock.post(`${BASE}/analytics/exports`, async ({ request }) => {
        posts.push({ body: await request.json() as Body, key: request.headers.get('Idempotency-Key') });
        return HttpResponse.json(started.body as Body, { status: started.status });
      }));
      show();
      open();
      start();
      expect(await within(dialog()).findByText(samples.limit.body.message)).toBeTruthy();
      started = { status: 202, body: samples.create.body };
      start();
      await waitFor(() => expect(address).toBe(`?export=${ID}`));
      expect(posts[1].key).not.toBe(posts[0].key);

      // The export is made; "New export" starts another on purpose, with its own key.
      fireEvent.click(await within(dialog()).findByRole('button', { name: 'New export' }));
      await waitFor(() => expect(address).toBe(''));
      start();
      await waitFor(() => expect(posts).toHaveLength(3));
      expect(posts[2].key).not.toBe(posts[1].key);
    });
  });
});
