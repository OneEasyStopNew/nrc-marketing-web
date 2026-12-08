// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { LayerProvider } from '@astryxdesign/core/Layer';
import { PageNotice } from './PageNotice';

/**
 * A page notice is the app's usual toast (bottom-right): its main line, Read more for the rest, and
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
  it('shows the main line and keeps the rest behind Read more', async () => {
    render(page());
    expect(await shown()).toBe(true);
    expect(inCard().queryByText(/No ad can be created/)).toBeNull();
    fireEvent.click(inCard().getByRole('button', { name: 'Read more', hidden: true }));
    expect(inCard().getByText(/No ad can be created/)).toBeTruthy();
    fireEvent.click(inCard().getByRole('button', { name: 'Show less', hidden: true }));
    expect(inCard().queryByText(/No ad can be created/)).toBeNull();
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

  it('on a phone sits in the page instead of floating over the buttons at the bottom', async () => {
    // A phone-wide screen: the toast would cover the whole bottom edge, where the page's main button is.
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
    const { getAllByText, getByText, getByRole } = render(page());
    /** The coloured box in the page (an Astryx Banner carries its status). */
    const box = () => document.querySelector('[data-status="info"]');
    expect(await shown()).toBe(false);
    // The banner also says its title to screen readers, so it can be found more than once.
    expect(getAllByText('Ads are switched off here').length).toBeGreaterThan(0);
    expect(box()).not.toBeNull();
    fireEvent.click(getByRole('button', { name: 'Read more' }));
    expect(getByText(/No ad can be created/)).toBeTruthy();
    fireEvent.click(getByRole('button', { name: 'Close' }));
    expect(box()).toBeNull();
  });
});
