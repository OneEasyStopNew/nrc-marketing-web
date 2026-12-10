// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { LayerProvider } from '@astryxdesign/core/Layer';
import { ToastProvider, useToast, type ToastKind } from './Toast';
import { useEffect } from 'react';

/**
 * Every toast is the page's coloured message box (agreed 8 Dec 2026): green when something is
 * done, blue for information, yellow for a warning, red when something is blocked. No dark frame.
 */
afterEach(cleanup);

const card = () => document.querySelector<HTMLElement>('[data-toast-id]');
let api: ReturnType<typeof useToast>;
function Grab() { const t = useToast(); useEffect(() => { api = t; }); return null; }
const mount = () => render(<LayerProvider><ToastProvider><Grab /></ToastProvider></LayerProvider>);
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 50)); });

describe('toasts', () => {
  it.each<[ToastKind, string]>([
    ['done', 'success'], ['info', 'info'], ['waiting', 'warning'], ['blocked', 'error'],
  ])('a %s toast is the %s coloured box with its title and text', async (kind, status) => {
    mount();
    act(() => api.toast('Version 3 approved', kind, 'A publisher can now schedule it.'));
    await settle();
    expect(card()?.querySelector(`[data-status="${status}"]`)).not.toBeNull();
    expect(within(card()!).getByText('Version 3 approved')).toBeTruthy();
    expect(within(card()!).getByText('A publisher can now schedule it.')).toBeTruthy();
  });

  it('keeps an action such as Undo, and a close button', async () => {
    mount();
    const undo = vi.fn();
    act(() => api.toast('Removed photo.jpg', 'info', undefined, { label: 'Undo', onClick: undo }));
    await settle();
    fireEvent.click(within(card()!).getByRole('button', { name: 'Undo', hidden: true }));
    expect(undo).toHaveBeenCalled();
    expect(within(card()!).getByRole('button', { name: 'Close', hidden: true })).toBeTruthy();
  });
});
