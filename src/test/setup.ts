import { afterEach } from 'vitest';
import { act } from 'react';

/**
 * Page messages are toasts (14 Dec 2026). Three things jsdom does differently from a browser,
 * set right here so tests see what a person sees:
 *
 * 1. Toasts sit in a popover (the top layer). jsdom hides every popover and cannot open one,
 *    so buttons and links in a toast were missing from role queries. Popovers are shown.
 * 2. A toast row opens and closes with a transition, and jsdom never ends a transition, so a
 *    closed toast stayed in the document. Each row's transition is ended as soon as it starts.
 * 3. Astryx's screen-reader live regions keep the last words they announced; they are removed
 *    between tests so one test's message is not found in the next.
 */
if (typeof document !== 'undefined') {
  const style = document.createElement('style');
  style.textContent = '[popover] { display: block; }';
  document.head.appendChild(style);

  // The class a row had when its transition was last ended, so each change is ended once.
  const ended = new WeakMap<Element, string>();
  const endTransitions = () => {
    for (const row of document.querySelectorAll<HTMLElement>('[data-toast-id]')) {
      if (ended.get(row) === row.className) continue;
      ended.set(row, row.className);
      const end = new Event('transitionend', { bubbles: true });
      Object.defineProperty(end, 'propertyName', { value: 'grid-template-rows' });
      row.dispatchEvent(end);
    }
  };
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; endTransitions(); }, 0);
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
}

afterEach(async () => {
  if (typeof document === 'undefined') return;
  // Unmount the test's page first, so its messages close (testing-library's cleanup is idempotent).
  const { cleanup } = await import('@testing-library/react');
  cleanup();
  // Closed toasts leave over a few turns (close, transition ended, removed); wait until all are gone.
  for (let i = 0; i < 20 && document.querySelector('[data-toast-id]'); i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
  // Astryx makes them again when it next announces something.
  for (const region of document.querySelectorAll('[data-astryx-live-region]')) region.remove();
});
