// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { http as mock, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { configureHttp } from '@/api/http';
import ex from '@/api/__fixtures__/clientCreatives.nrc40.json';
import { ClientPostPage } from './ClientPostPage';

/**
 * One checked client post (NRC-41) against the backend's own sample responses
 * (contracts/examples/nrc40.json). Every request the page makes must be one listed here.
 */

const BASE = 'http://api.test/v1/marketing';
const created = ex.client_creative_created.body;
const ID = created.id;
const report = ex.report_blocked_image_not_available.body;
const summary = {
  report_id: report.report_id, creative_version: 1, state: report.state, outcome: report.outcome,
  ready_for_approval: false, is_current: true, created_at: report.created_at,
};

const toast = vi.fn();
let caps = new Set(['creative:read', 'creative:write', 'validation:run']);
vi.mock('@/auth/AuthProvider', () => ({
  useSession: () => ({
    me: { user_id: 'creator.demo' },
    context: { tenant: { tenant_id: 'tenant-1', name: 'Synthetic org' }, studies: [{ study_id: created.study_id, study_title: 'Synthetic study' }] },
  }),
  useAuth: () => ({ can: (c: string) => caps.has(c), mode: 'cognito' }),
}));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast }) }));

// jsdom has no modal dialog; Astryx opens its Modal with showModal.
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };

// jsdom has no ResizeObserver; the two-column layout only listens with it.
globalThis.ResizeObserver ??= class { observe(): void { /* not needed in jsdom */ } unobserve(): void { /* not needed in jsdom */ } disconnect(): void { /* not needed in jsdom */ } } as unknown as typeof ResizeObserver;

const server = setupServer();
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
  configureHttp({ baseUrl: BASE, fetch: (...a) => fetch(...a), tokens: null, tenantId: null });
});
afterEach(() => { server.resetHandlers(); cleanup(); toast.mockClear(); });
afterAll(() => server.close());

type Body = Record<string, unknown>;
const sent: { method: string; path: string; body: unknown; key: string | null; ifMatch: string | null }[] = [];
let post: Body = { ...created, content_status: 'BLOCKED', latest_report: summary };
beforeEach(() => {
  caps = new Set(['creative:read', 'creative:write', 'validation:run']);
  sent.length = 0;
  post = { ...created, content_status: 'BLOCKED', latest_report: summary };
  const record = async (request: Request) => {
    const text = await request.text();
    sent.push({
      method: request.method, path: new URL(request.url).pathname, body: text ? JSON.parse(text) : undefined,
      key: request.headers.get('Idempotency-Key'), ifMatch: request.headers.get('If-Match'),
    });
  };
  server.use(
    mock.get(`${BASE}/client-creatives/:id`, () => HttpResponse.json(post, { headers: { ETag: `"${post.version as number}"` } })),
    mock.get(`${BASE}/client-creatives/:id/validation-reports/:rid`, () => HttpResponse.json(report)),
    mock.get(`${BASE}/client-creatives/:id/versions/:n`, () => HttpResponse.json(created.current)),
    mock.get(`${BASE}/client-creatives/:id/correction-proposals`, () => HttpResponse.json(ex.corrections_unavailable.body)),
    mock.get(`${BASE}/client-creatives/:id/regeneration-estimate`, () => HttpResponse.json(ex.regeneration_estimate.body)),
    mock.post(`${BASE}/client-creatives/:id/versions`, async ({ request }) => {
      await record(request);
      return HttpResponse.json({ ...created, version: 2, current: { ...created.current, version: 2 } }, { status: 201, headers: { ETag: '"2"' } });
    }),
    mock.post(`${BASE}/client-creatives/:id/validation-reports`, async ({ request }) => { await record(request); return HttpResponse.json(report, { status: 201 }); }),
    // The image preview; its own tests cover it.
    mock.get(`${BASE}/assets/:id`, () => HttpResponse.json({ code: 'NOT_FOUND', message: 'Not found.', request_id: 'r', details: null, retryable: false }, { status: 404 })),
  );
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}><MemoryRouter initialEntries={[`/marketing/create/check/${ID}`]}>
      <Routes><Route path="/marketing/create/check/:postId" element={children} /></Routes>
    </MemoryRouter></QueryClientProvider>
  );
  render(<ClientPostPage />, { wrapper });
}

describe('a checked client post', () => {
  it('fails with its blockers, and says which parts are not available yet and what they wait for', async () => {
    show();
    expect((await screen.findAllByText('Failed')).length).toBeGreaterThan(0);
    const blockers = await screen.findByRole('list', { name: 'What keeps the post from being ready' });
    expect(within(blockers).getByText(/The images check is not available yet/)).toBeTruthy();
    expect(within(blockers).getByText('A required check failed.')).toBeTruthy();
    const parts = screen.getByRole('list', { name: 'Parts of the check' });
    expect(within(parts).getAllByText('Not available yet').length).toBe(3);
    expect(within(parts).getAllByText(/Waits for NRC-8 image validation/).length).toBeGreaterThan(0);
    expect(within(parts).getByText('Not needed')).toBeTruthy();
  });

  it('shows why suggested corrections are not offered yet', async () => {
    show();
    expect(await screen.findByText(/Correction proposals \(NRC-11\) are not available yet/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Suggest corrections' })).toBeNull();
  });

  it('an edit by hand is saved as the next version with If-Match and an Idempotency-Key', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit by hand' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Caption/ }), { target: { value: 'A research study near you. Taking part is voluntary.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save as version 2' }));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({
      method: 'POST', path: `/v1/marketing/client-creatives/${ID}/versions`, ifMatch: '"1"',
      body: { caption: 'A research study near you. Taking part is voluntary.', note: 'Caption: edited by hand' },
    }));
    expect(sent.at(-1)!.key).toMatch(/^replace_[0-9a-f]{32}$/);
  });

  it('a post never checked offers the check of its current version', async () => {
    post = { ...created, latest_report: null };
    show();
    expect((await screen.findAllByText('Not checked yet')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Check version 1' }));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ method: 'POST', path: `/v1/marketing/client-creatives/${ID}/validation-reports`, body: { version: 1 } }));
  });

  it('paid regeneration says it is not available yet, and nothing can be started', async () => {
    caps.add('generation:run');
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Regenerate (paid)' }));
    const dialog = await screen.findByRole('dialog', { name: /Regenerate the image/ });
    expect(await within(dialog).findByText(/Paid regeneration is not available yet\. Replace the media by hand/)).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Regenerate (paid)' })).toBeNull();
  });

  it('a reader without write access sees no way to change the post', async () => {
    caps = new Set(['creative:read']);
    show();
    expect((await screen.findAllByText('Failed')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Edit by hand' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Replace this file' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Check version/ })).toBeNull();
  });
});
