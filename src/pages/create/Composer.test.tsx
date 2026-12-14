// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Select } from '@/components/ui/Form';
import type { DraftEditor } from './useDraftEditor';
import { Composer, SAVING_MIN_MS, SCROLL_MS } from './Composer';

/**
 * "Create draft" on a new brief with no study chosen. A missing study is a
 * mistake in the form, so the message belongs on the Study field and stays
 * there until a study is chosen; it is not a toast, and no draft is created.
 */

const h = vi.hoisted(() => ({ toast: vi.fn(), create: vi.fn(), state: { kind: 'unsaved' }, videoOn: false }));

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
vi.mock('@/pages/validation/useValidation', () => ({
  useStartValidation: () => ({ start: vi.fn(), startingKind: null }),
  // No run is read in these tests: nothing is flagged.
  useValidationRun: () => ({ data: undefined, isError: false, refetch: vi.fn() }),
}));
// Video generation (NRC-10) and the words on the image, switched on for the Media tests only.
vi.mock('@/pages/shared/ui', async (orig) => {
  const real = await orig<typeof import('@/pages/shared/ui')>();
  return { ...real, useInDevelopment: (f: Parameters<typeof real.useInDevelopment>[0]) => (h.videoOn && (f === 'videoGeneration' || f === 'imageTextValidation') ? false : real.useInDevelopment(f)) };
});
vi.mock('@/components/UnsavedChangesPrompt', () => ({ UnsavedChangesPrompt: () => null }));
// The two-column shell measures the window; the form inside it is what is tested.
vi.mock('@/components/ui/Misc', async (orig) => ({
  ...(await orig<typeof import('@/components/ui/Misc')>()),
  TwoColumn: ({ children }: { children: ReactNode }) => <div data-testid="two-column">{children}</div>,
}));
vi.mock('./parts', async (orig) => ({ ...(await orig<typeof import('./parts')>()), PostPreview: () => null }));
vi.mock('./useDraftChecks', () => ({
  useDraftChecks: () => ({ checks: {}, eligibility: { data: undefined, error: null } }),
  useGeneration: () => ({ asset: { data: undefined }, assetId: null }),
}));
vi.mock('./useDraftEditor', () => ({
  useDraftEditor: (): DraftEditor => ({
    base: null, text: { prompt: 'A brief (test).', caption: '', imageText: '' }, errors: {}, setErrors: vi.fn(), state: h.state as DraftEditor['state'], dirty: false,
    setField: vi.fn(), save: vi.fn(), create: h.create, takeServerVersion: vi.fn(), saveMineOnTop: vi.fn(), adopt: vi.fn(),
  }),
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); h.state = { kind: 'unsaved' }; h.videoOn = false; });

const studyPicker = (studyId: string) => (error: string | undefined) => (
  <Select label="Study" info="The study this post is about." required value={studyId} error={error} onChange={() => undefined}>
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

describe('The side panel on a new post', () => {
  it('is not there before the draft is created: the form stands alone', () => {
    show('st-a');
    expect(screen.queryByTestId('two-column')).toBeNull();
    expect(document.querySelector('[data-create-panel]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Create draft' })).toBeTruthy();
  });

  it('slides in with the saving effect while the draft is created', () => {
    h.state = { kind: 'saving' };
    show('st-a');
    expect(screen.getByTestId('two-column')).toBeTruthy();
    expect(document.querySelector('[data-create-panel]')?.textContent).toContain('Saving the draft…');
    const button = screen.getByRole('button', { name: 'Creating draft…' });
    expect(button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true').toBe(true);
  });

  it('keeps the saving effect on until it has played, even when the save answers at once', async () => {
    vi.useFakeTimers();
    try {
      h.create.mockResolvedValue({ creative: { id: 'cr-1' } });
      show('st-a');
      fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
      // The save starts at once; the page first scrolls to the top, then the panel opens with the saving effect.
      expect(h.create).toHaveBeenCalled();
      expect(document.querySelector('[data-create-panel]')).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(SCROLL_MS); });
      expect(document.querySelector('[data-create-panel]')?.textContent).toContain('Saving the draft…');
      await act(async () => { await vi.advanceTimersByTimeAsync(SAVING_MIN_MS - 100); });
      expect(document.querySelector('[data-create-panel]')?.textContent).toContain('Saving the draft…');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Media: Image or Video (NRC-10)', () => {
  it('is not offered in a real build while video generation stays hidden (until API #136)', () => {
    show('st-a');
    expect(screen.queryByRole('radiogroup', { name: 'Media' })).toBeNull();
    expect(screen.getByRole('heading', { name: /Image/ })).toBeTruthy();
  });

  it('starts on Image with the text question; Video drops it and step 4 becomes Video', () => {
    h.videoOn = true;
    show('st-a');
    expect(screen.getByRole('radiogroup', { name: 'Media' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Will the image show text?' })).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: 'Video' }));

    expect(screen.queryByRole('radiogroup', { name: 'Will the image show text?' })).toBeNull();
    expect(screen.getByRole('heading', { name: /Video/ })).toBeTruthy();
    expect(screen.getByText('The video is generated from the brief after the draft is created and the brief passes validation.')).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: 'Image' }));
    expect(screen.getByRole('radiogroup', { name: 'Will the image show text?' })).toBeTruthy();
  });
});
