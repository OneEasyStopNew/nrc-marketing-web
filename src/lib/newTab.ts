/**
 * Leaving for another site (a network login, agreed 14 Dec 2026) opens a new browser tab, so the
 * Marketing tab stays where it was. Browsers only allow a new tab during the click itself, and the
 * login address arrives later from the API, so the tab is opened empty first and sent on after.
 */

import { AUTH_MODE } from '@/config/env';

/**
 * Call during the click, before any await. Null when the browser refused the tab, and in
 * simulation, where the pretend login is a page of this site and so stays in this tab.
 */
export function holdTab(): Window | null {
  if (AUTH_MODE === 'simulation') return null;
  return window.open('', '_blank') ?? null;
}

/** True when the address is on another site. An address on this site stays in this tab. */
export function isOtherSite(address: string, appOrigin: string): boolean {
  try { return new URL(address).origin !== appOrigin; } catch { return false; }
}

/**
 * Sends the person to `address`: in the held tab when it is another site, in this tab otherwise
 * (or when the browser refused the new tab). The new tab gets no access to this window. The
 * address is used here and never kept. `onBack` runs once when the person returns to this tab.
 */
export function leaveFor(address: string, tab: Window | null, onBack?: () => void): void {
  if (!tab || tab.closed || !isOtherSite(address, window.location.origin)) {
    dropTab(tab);
    window.location.assign(address);
    return;
  }
  tab.opener = null;
  tab.location.replace(address);
  if (onBack) window.addEventListener('focus', onBack, { once: true });
}

/** Closes a held tab that turned out not to be needed (the start failed). */
export function dropTab(tab: Window | null): void {
  if (tab && !tab.closed) tab.close();
}
