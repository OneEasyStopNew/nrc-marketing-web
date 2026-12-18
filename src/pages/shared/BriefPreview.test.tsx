// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement, ReactNode } from 'react';
import { BriefPreview } from './BriefPreview';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/api/creatives', () => ({ creativesApi: { get } }));
vi.mock('@/auth/AuthProvider', () => ({ useSession: () => ({ context: { tenant: { tenant_id: 't1' } } }) }));
/** Shows its content at once when opened by a click; jsdom has no popover. */
vi.mock('@astryxdesign/core/HoverCard', () => ({
  HoverCard: ({ children, content, onOpenChange }: { children: ReactNode; content: ReactNode; onOpenChange: (o: boolean) => void }): ReactElement => (
    <div><button type="button" onClick={() => onOpenChange(true)}>point</button>{children}<div>{content}</div></div>
  ),
}));

const show = (preview: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BriefPreview id="c1" preview={preview} /></QueryClientProvider>,
);
afterEach(() => { cleanup(); get.mockReset(); });

const FULL = 'Sample brief about a calm walk in the park with a friend, in soft evening light and quiet colours.';

describe('BriefPreview', () => {
  it('shows a short brief as it is, with nothing to open', () => {
    show('Sample brief.');
    expect(screen.getByText('Sample brief.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('ends a long brief at a whole word and fetches the rest only when pointed at', async () => {
    get.mockResolvedValue({ creative: { current_prompt: FULL } });
    show(FULL.slice(0, 80));
    expect(screen.getByText('Sample brief about a calm walk in the park with a friend, in soft evening light…')).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
    screen.getByRole('button', { name: 'point' }).click();
    await waitFor(() => expect(screen.getByText(FULL)).toBeTruthy());
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('says so when the full brief cannot be loaded', async () => {
    get.mockRejectedValue(new Error('offline'));
    show(FULL.slice(0, 80));
    screen.getByRole('button', { name: 'point' }).click();
    expect(await screen.findByText(/could not be loaded/)).toBeTruthy();
  });
});
