// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { LayerProvider } from '@astryxdesign/core/Layer';
import { PageNotice } from './PageNotice';

/**
 * A page notice is the app's usual toast (bottom-right): its message (a long one cut with Read more), and
 * the toast's own close button. It stays until closed or until the page closes, and comes back when the page opens again.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** The toast area is a popover, which jsdom never opens, so look inside the card itself. */
const card = () => document.querySelector<HTMLElement>('[data-toast-id]');
const inCard = () => within(card()!);
/** jsdom plays no animations: send the "collapse finished" signal a browser sends, so a closed card leaves. */
const finishAnimations = () => document.querySelectorAll('[role="region"] *').forEach((el) => fireEvent.transitionEnd(el, { propertyName: 'grid-template-rows' }));
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 400)); finishAnimations(); await new Promise((r) => setTimeout(r, 50)); });
const shown = async () => { await settle(); return card() !== null; };

const page = (on = true) => (
  <LayerProvider>
    {on && (
      <PageNotice id="ads-off" tone="info" title="Ads are switched off here">
        No ad can be created, started or changed in this environment.
      </PageNotice>
    )}
  </LayerProvider>
);

describe('PageNotice', () => {
  it('shows a short message in full, with no Read more', async () => {
    render(page());
    expect(await shown()).toBe(true);
    expect(inCard().getByText(/No ad can be created/)).toBeTruthy();
    expect(inCard().queryByRole('button', { name: 'Read more', hidden: true })).toBeNull();
  });

  it('keeps the extra lines of a long message behind Read more, never only the button', async () => {
    const long = 'Ads here go to a simulator, not to Meta. Nothing is shown to anyone or paid for. Each run is labelled Simulated, and nothing it does reaches a real account.';
    render(<LayerProvider><PageNotice id="ads-mode" tone="info" title="Ads simulator">{long}</PageNotice></LayerProvider>);
    expect(await shown()).toBe(true);
    expect(inCard().getByText(/Ads here go to a simulator/)).toBeTruthy();
    fireEvent.click(inCard().getByRole('button', { name: 'Read more', hidden: true }));
    expect(inCard().getByRole('button', { name: 'Read less', hidden: true })).toBeTruthy();
  });

  it('keeps the rest behind Read more when the notice has its own short line', async () => {
    render(<LayerProvider><PageNotice id="with-text" tone="info" title="Ads are switched off here" text="Nothing can change here.">No ad can be created, started or changed in this environment.</PageNotice></LayerProvider>);
    expect(await shown()).toBe(true);
    expect(inCard().queryByText(/No ad can be created/)).toBeNull();
    fireEvent.click(inCard().getByRole('button', { name: 'Read more', hidden: true }));
    expect(inCard().getByText(/No ad can be created/)).toBeTruthy();
  });

  it('stays until the person closes it', async () => {
    render(page());
    expect(await shown()).toBe(true);
    await settle();
    expect(await shown()).toBe(true);
    fireEvent.click(inCard().getByRole('button', { name: /dismiss|close/i, hidden: true }));
    expect(await shown()).toBe(false);
  });

  it('goes when the page closes and comes back when it opens again', async () => {
    const { rerender } = render(page(true));
    expect(await shown()).toBe(true);
    rerender(page(false));
    expect(await shown()).toBe(false);
    rerender(page(true));
    expect(await shown()).toBe(true);
  });
});
