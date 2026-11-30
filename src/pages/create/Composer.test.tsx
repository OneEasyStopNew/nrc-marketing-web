// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Select } from '@/components/ui/Form';
import type { DraftEditor } from './useDraftEditor';
import { Composer } from './Composer';

/**
 * "Create draft" on a new brief with no study chosen. A missing study is a
 * mistake in the form, so the message belongs on the Study field and stays
 * there until a study is chosen; it is not a toast, and no draft is created.
 */

const h = vi.hoisted(() => ({ toast: vi.fn(), create: vi.fn() }));

vi.mock('@/auth/AuthProvider', () => ({
  useSession: () => ({
    context: {
      tenant: { tenant_id: 'tenant-1', name: 'Tenant (test)' },
      languages: ['en'],
      post_formats: [{ channel: 'facebook', post_format: 'feed_image', aspect_ratio: '1:1' }],
      studies: [],
    },
  }),
  useAuth: () => ({ mode: 'cognito', can: () => true }),
}));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: h.toast, apiError: vi.fn() }) }));
vi.mock('@/pages/validation/useValidation', () => ({ useStartValidation: () => ({ start: vi.fn(), startingKind: null }) }));
vi.mock('@/components/UnsavedChangesPrompt', () => ({ UnsavedChangesPrompt: () => null }));
// The two-column shell measures the window; the form inside it is what is tested.
vi.mock('@/components/ui/Misc', async (orig) => ({
  ...(await orig<typeof import('@/components/ui/Misc')>()),
  TwoColumn: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('./parts', async (orig) => ({ ...(await orig<typeof import('./parts')>()), PostPreview: () => null }));
vi.mock('./useDraftChecks', () => ({
  useDraftChecks: () => ({ checks: {}, eligibility: { data: undefined, error: null } }),
  useGeneration: () => ({ asset: { data: undefined }, assetId: null }),
}));
vi.mock('./useDraftEditor', () => ({
  useDraftEditor: (): DraftEditor => ({
    base: null, text: { prompt: 'A brief (test).', caption: '' }, errors: {}, setErrors: vi.fn(), state: { kind: 'unsaved' }, dirty: false,
    setField: vi.fn(), save: vi.fn(), create: h.create, takeServerVersion: vi.fn(), saveMineOnTop: vi.fn(),
  }),
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const studyPicker = (studyId: string) => (error: string | undefined) => (
  <Select label="Study" required value={studyId} error={error} onChange={() => undefined}>
    <option value="" disabled>Choose a study</option>
    <option value="st-a">Study A (test)</option>
  </Select>
);

function show(studyId: string) {
  const ui = (id: string) => (
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter><Composer study={null} initial={null} studyId={id} studyPicker={studyPicker(id)} /></MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(ui(studyId));
  return { choose: (id: string) => view.rerender(ui(id)) };
}

describe('Create draft without a study', () => {
  it('puts the message on the Study field, shows no toast and creates nothing', () => {
    show('');
    expect(screen.queryByText('Choose a study.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));

    expect(screen.getByText('Choose a study.')).toBeTruthy();
    expect(h.toast).not.toHaveBeenCalled();
    expect(h.create).not.toHaveBeenCalled();
  });

  it('drops the message once a study is chosen', () => {
    const view = show('');
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    expect(screen.getByText('Choose a study.')).toBeTruthy();

    view.choose('st-a');

    expect(screen.queryByText('Choose a study.')).toBeNull();
  });

  it('creates the draft when a study is chosen', () => {
    h.create.mockResolvedValue(null);
    show('st-a');

    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));

    expect(h.create).toHaveBeenCalledWith('st-a', { language: 'en', channel: 'facebook', post_format: 'feed_image' });
    expect(screen.queryByText('Choose a study.')).toBeNull();
  });
});
