// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { http as mock, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { configureHttp } from '@/api/http';
import ReadyToPublish from './ReadyToPublish';

/**
 * Gap 1 (8 Dec 2026): a publisher had no way to find an approved post and had to paste
 * /marketing/publications/publish/<id> by hand. This list reads the approved posts from
 * POST /approvals/search (API main; publishers may read it) and opens each one's publish page.
 */

const BASE = 'http://api.test/v1/marketing';
vi.mock('@/auth/AuthProvider', () => ({
  useSession: () => ({ context: { tenant: { tenant_id: 'tenant-1', name: 'Synthetic org' } } }),
  useAuth: () => ({ can: () => true }),
}));

const server = setupServer();
beforeAll(() => { server.listen({ onUnhandledRequest: 'error' }); configureHttp({ baseUrl: BASE, fetch: (...a) => fetch(...a), tokens: null, tenantId: null }); });
afterEach(() => { server.resetHandlers(); cleanup(); });
afterAll(() => server.close());

/** One approved entry as the backend sends it; the values are visibly fake. */
const entry = (n: number, over: Record<string, unknown> = {}) => ({
  approval_id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  creative_id: `${n}63ebf4b-9b5f-455a-97fd-f750029b454b`,
  creative_version: 2,
  study_title: `Synthetic study ${n}`,
  caption: `Synthetic caption ${n} for testing`,
  prompt: `Synthetic brief ${n}`,
  channel_label: 'Facebook · Feed image (1:1)',
  submitted_by: 'Synthetic creator',
  submitted_at: '2026-12-08T10:00:00Z',
  due_at: null,
  state: 'APPROVED',
  validation: { outcome: 'PASS', is_current: true, run_id: 'run-1', open_findings: 0 },
  decided_by: 'Synthetic reviewer',
  decided_at: '2026-12-08T11:00:00Z',
  reason: null,
  is_own: false,
  ...over,
});
const asked: Record<string, unknown>[] = [];

beforeEach(() => {
  asked.length = 0;
  server.use(mock.get(`${BASE}/social-sets`, () => HttpResponse.json({ items: [], next_cursor: null })));
  server.use(mock.post(`${BASE}/approvals/search`, async ({ request }) => {
    const body = await request.json() as Record<string, unknown>;
    asked.push(body);
    if (body.q === 'nothing') return HttpResponse.json({ items: [], total: 0, page: 1, page_size: 20, counts: {} });
    return HttpResponse.json({ items: [entry(1), entry(2, { caption: '' })], total: 2, page: 1, page_size: 20, counts: { APPROVED: 2 } });
  }));
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>
  );
  return render(<ReadyToPublish />, { wrapper });
}

describe('ReadyToPublish', () => {
  it('asks only for approved posts, newest first, 10 to a page', async () => {
    show();
    await screen.findByText('Synthetic brief 1');
    expect(asked[0]).toMatchObject({ state: ['APPROVED'], sort: 'submitted_at', direction: 'desc', page: 1, page_size: 10 });
    expect(asked[0]).not.toHaveProperty('q');
  });

  it('shows each post by its brief, study and placement, with a Publish link to its publish page', async () => {
    show();
    const region = within(await screen.findByRole('region', { name: 'Approved, ready to publish' }));
    await region.findByText('Synthetic brief 1');
    expect(region.getByText('Synthetic study 1')).toBeTruthy();
    expect(region.getAllByText('Feed image').length).toBe(2);
    expect(region.getAllByText('Facebook /').length).toBe(2);
    const publish = region.getByRole('link', { name: 'Publish Synthetic brief 1, version 2' });
    expect(publish.getAttribute('href')).toBe(`/marketing/publications/publish/${entry(1).creative_id}`);
  });

  it('never shows a bare id: a post without a caption has its brief and version', async () => {
    show();
    await screen.findByText('Synthetic brief 2');
    expect(screen.getByText('Version 2')).toBeTruthy();
    expect(screen.queryByText(/263ebf4b/)).toBeNull();
  });

  it('sends the search words and says when nothing matches', async () => {
    show();
    await screen.findByText('Synthetic brief 1');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search approved posts' }), { target: { value: 'nothing' } });
    expect(await screen.findByText('No approved posts match')).toBeTruthy();
    expect(asked.at(-1)).toMatchObject({ q: 'nothing', page: 1 });
  });

  it('says how many are waiting in all', async () => {
    show();
    await screen.findByText('Synthetic brief 1');
    expect(screen.getByText(/of 2 posts/)).toBeTruthy();
  });
});
