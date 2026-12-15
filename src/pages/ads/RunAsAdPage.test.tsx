// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { http as mock, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { configureHttp } from '@/api/http';
import pubs from '@/api/__fixtures__/publications.nrc49.json';
import creatives from '@/api/__fixtures__/creatives.pr82.json';
import RunAsAdPage from './RunAsAdPage';

/**
 * "Run a post as an ad", the audience ages (API PR #109, NRC-53): Meta reads 65 as "65 and over",
 * so an ad never sends it. The oldest age starts at 64, and a study-range refusal offers the allowed ages.
 */

const BASE = 'http://api.test/v1/marketing';
const POST = pubs.publication_published.body;
// The post's draft, for its study and caption (GET /creatives/{id}; the list sends only ids).
const DRAFT = { ...creatives.creative_edited.body, id: POST.creative_id };

vi.mock('@/auth/AuthProvider', () => ({
  useSession: () => ({ me: { user_id: 'publisher-1' }, context: { tenant: { tenant_id: 'tenant-1', name: 'Synthetic org' }, studies: [{ study_id: creatives.creative_edited.body.study_id, study_title: 'Blood Pressure Study (synthetic)' }] } }),
  useAuth: () => ({ can: () => true, mode: 'cognito' }),
}));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

// The API's own example refusal (contracts/examples/ad_runs.json in API PR #109).
const OUTSIDE_STUDY = {
  code: 'AD_NOT_ALLOWED',
  message: "The ages must be within the study's range: 30 to 50. An ad cannot send 65, which Meta reads as 65 and over.",
  request_id: '5d7f9b1c-3e5a-4c7d-9f1b-3d5f7b9d1e35',
  details: {
    reason: 'AUDIENCE_NOT_ALLOWED', rule: 'AGE_OUTSIDE_STUDY',
    evidence: { age_min: 18, age_max: 64, study_min_age: 30, study_max_age: 50, allowed_min: 30, allowed_max: 50, meta_min: 18, meta_max: 65 },
  },
  retryable: false,
};

const server = setupServer();
const sent: Record<string, unknown>[] = [];
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
  configureHttp({ baseUrl: BASE, fetch: (...a) => fetch(...a), tokens: null, tenantId: null });
});
beforeEach(() => {
  sent.length = 0;
  server.use(
    mock.get(`${BASE}/ad-controls`, () => HttpResponse.json({ ads_mode: 'test', stopped: false, reason: null, changed_by: null, changed_at: null, pause_results: [] })),
    mock.get(`${BASE}/publications/:id`, () => HttpResponse.json(POST)),
    mock.get(`${BASE}/creatives/:id`, () => HttpResponse.json(DRAFT, { headers: { ETag: '"v1"' } })),
    mock.post(`${BASE}/ad-runs`, async ({ request }) => { sent.push(await request.json() as Record<string, unknown>); return HttpResponse.json(OUTSIDE_STUDY, { status: 409 }); }),
  );
});
afterEach(() => { server.resetHandlers(); cleanup(); });
afterAll(() => server.close());

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}><MemoryRouter initialEntries={[`/marketing/ads/new?post=${POST.publication_id}`]}>
      <Routes><Route path="/marketing/ads/new" element={children} /></Routes>
    </MemoryRouter></QueryClientProvider>
  );
  render(<RunAsAdPage />, { wrapper });
}
const box = (name: RegExp) => screen.getByRole<HTMLInputElement>('textbox', { name });
/** Off, either way a button can be: the disabled attribute or aria-disabled (the app's Button keeps it focusable). */
const isOff = (el: HTMLElement) => (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true';
const type = (name: RegExp, value: string) => fireEvent.change(box(name), { target: { value } });

describe('Run a post as an ad: ages', () => {
  it('starts the oldest age at 64, with the reason for 65 in its tooltip and no help text under the label', async () => {
    show();
    expect((await screen.findByRole<HTMLInputElement>('textbox', { name: /Oldest age/ })).value).toBe('64');
    expect(box(/Youngest age/).value).toBe('18');
    // The reason is the text of the (i) tooltip beside the label, not grey help text under it.
    expect(screen.getByText(/Meta reads 65 as 65 and over/).closest('label')).toBeNull();
  });

  it('refuses 65 in either box', async () => {
    show();
    await screen.findByRole('textbox', { name: /Oldest age/ });
    type(/Study site/, 'doral'); type(/Budget a day/, '25');
    expect(isOff(screen.getByRole('button', { name: /Create paused ad/ }))).toBe(false);
    type(/Oldest age/, '65');
    expect(screen.getByText('Enter 18 to 64.')).toBeTruthy();
    expect(isOff(screen.getByRole('button', { name: /Create paused ad/ }))).toBe(true);
    type(/Oldest age/, '64'); type(/Youngest age/, '65');
    expect(screen.getByText('Enter 18 to 64.')).toBeTruthy();
  });

  it("shows the study-range refusal and fills in the study's allowed ages", async () => {
    show();
    await screen.findByRole('textbox', { name: /Oldest age/ });
    type(/Study site/, 'doral'); type(/Budget a day/, '25');
    fireEvent.click(screen.getByRole('button', { name: /Create paused ad/ }));
    expect(await screen.findByText(/The ages must be within the study's range: 30 to 50\./)).toBeTruthy();
    expect((sent[0].audience as Record<string, unknown>).age_max).toBe(64);

    fireEvent.click(screen.getByRole('button', { name: 'Use ages 30 to 50' }));
    expect(box(/Youngest age/).value).toBe('30');
    expect(box(/Oldest age/).value).toBe('50');
    // The refusal toast closes once the ages are fixed (14 Dec 2026).
    await waitFor(() => expect(screen.queryByText(/The ages must be within the study's range/)).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: /Create paused ad/ }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].audience).toMatchObject({ age_min: 30, age_max: 50 });
  });

  it('offers no "Use ages" button for other refusals', async () => {
    server.use(mock.post(`${BASE}/ad-runs`, () => HttpResponse.json({ ...OUTSIDE_STUDY, message: 'This site is not one of the study\'s sites.', details: { reason: 'AUDIENCE_NOT_ALLOWED', rule: 'SITE_NOT_IN_STUDY', evidence: {} } }, { status: 409 })));
    show();
    await screen.findByRole('textbox', { name: /Oldest age/ });
    type(/Study site/, 'doral'); type(/Budget a day/, '25');
    fireEvent.click(screen.getByRole('button', { name: /Create paused ad/ }));
    expect(await screen.findByText(/This site is not one of the study's sites\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Use ages/ })).toBeNull();
  });
});

describe('Run a post as an ad: the post by name', () => {
  it('names the chosen post by its study and version, never by its id (15 Dec 2026)', async () => {
    show();
    expect(await screen.findByText(`Blood Pressure Study (synthetic) · version ${POST.creative_version}`)).toBeTruthy();
    expect(screen.queryByText(new RegExp(POST.creative_id))).toBeNull();
  });
});
