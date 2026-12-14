/**
 * The return address of a Meta login (NRC-13): `?meta_connection=<id>&meta_connect=<outcome>`, and
 * `&reason=` on some failures. Nothing else in the address is read. No part of it is a token.
 */

import { leaveFor } from './newTab';

export type ConnectOutcome = 'select_accounts' | 'reconnected' | 'failed';

export interface ReturnedFromMeta {
  /** Null when the backend sent none (an invalid state goes to /accounts without one). */
  connectionId: string | null;
  outcome: ConnectOutcome;
  /** Only `failed` carries one, for example invalid_state. */
  reason?: string;
}

const isPlainId = (id: string): boolean => /^[A-Za-z0-9_-]{1,64}$/.test(id);

/** Reads the return address of a Meta login. Values that do not look right are dropped. */
export function outcomeFromUrl(search: string): ReturnedFromMeta | null {
  const q = new URLSearchParams(search);
  const outcome = q.get('meta_connect');
  if (outcome !== 'select_accounts' && outcome !== 'reconnected' && outcome !== 'failed') return null;
  const id = q.get('meta_connection');
  const out: ReturnedFromMeta = { connectionId: id && isPlainId(id) ? id : null, outcome };
  const reason = q.get('reason');
  if (outcome === 'failed' && reason && /^[a-z_]{1,40}$/.test(reason)) out.reason = reason;
  return out;
}

/** The same outcome as a clean query string, built only from the values that passed. */
export function outcomeQuery(r: ReturnedFromMeta): string {
  const q = new URLSearchParams();
  if (r.connectionId) q.set('meta_connection', r.connectionId);
  q.set('meta_connect', r.outcome);
  if (r.reason) q.set('reason', r.reason);
  return `?${q.toString()}`;
}

/**
 * Sends the person to a Meta login. Meta is another site, so it opens in the new tab held since
 * the click (lib/newTab.ts); this tab stays on Marketing. The address is used here and never kept.
 * Pass only an address loginTarget (pages/accounts/accountRules) accepted.
 */
export function goToMeta(address: string, tab: Window | null = null, onBack?: () => void): void {
  leaveFor(address, tab, onBack);
}
