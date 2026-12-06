// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import { trackScrollEdges } from './scrollFade';

/** A scroll area of the given heights; jsdom does no layout, so the sizes are set by hand. */
function area(clientHeight: number, scrollHeight: number): HTMLElement {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientHeight', { value: clientHeight });
  Object.defineProperty(el, 'scrollHeight', { value: scrollHeight });
  return el;
}

describe('trackScrollEdges', () => {
  // jsdom has no ResizeObserver; these tests move by scroll events only.
  beforeAll(() => {
    globalThis.ResizeObserver ??= class { observe(): void { /* jsdom has no layout */ } unobserve(): void { /* nothing observed */ } disconnect(): void { /* nothing observed */ } } as unknown as typeof ResizeObserver;
  });

  it('marks only the bottom at the top of a long area, both in the middle, only the top at the end', () => {
    const el = area(100, 300);
    const stop = trackScrollEdges(el);
    expect([el.hasAttribute('data-more-above'), el.hasAttribute('data-more-below')]).toEqual([false, true]);
    el.scrollTop = 100; el.dispatchEvent(new Event('scroll'));
    expect([el.hasAttribute('data-more-above'), el.hasAttribute('data-more-below')]).toEqual([true, true]);
    el.scrollTop = 200; el.dispatchEvent(new Event('scroll'));
    expect([el.hasAttribute('data-more-above'), el.hasAttribute('data-more-below')]).toEqual([true, false]);
    stop();
    expect(el.hasAttribute('data-more-above')).toBe(false);
  });

  it('marks nothing when everything fits', () => {
    const el = area(300, 300);
    trackScrollEdges(el);
    expect([el.hasAttribute('data-more-above'), el.hasAttribute('data-more-below')]).toEqual([false, false]);
  });
});
