/**
 * The return address of a Threads, TikTok, LinkedIn, YouTube or X login (NRC-34 to NRC-37, NRC-71):
 * `?<network>_connection=<id>&<network>_connect=<outcome>`, and `&reason=` on some failures.
 * Nothing else in the address is read. No part of it is a token. Meta logins: lib/metaReturn.ts.
 */

export type Network = 'threads' | 'tiktok' | 'linkedin' | 'youtube' | 'x';
export const NETWORKS: readonly Network[] = ['threads', 'tiktok', 'linkedin', 'youtube', 'x'];

/** What the person does next: confirm the one account found, pick accounts, or pick a channel. */
export type NetworkOutcome = 'confirm_account' | 'select_accounts' | 'select_channel' | 'reconnected' | 'failed';

/** The outcome each network sends when the login found something to bind. */
export const CHOOSE_OUTCOME: Record<Network, NetworkOutcome> = {
  threads: 'confirm_account', tiktok: 'confirm_account', linkedin: 'select_accounts', youtube: 'select_channel', x: 'confirm_account',
};

export interface ReturnedFromNetwork {
  network: Network;
  /** Null when the backend sent none, or one that does not look like an id. */
  connectionId: string | null;
  outcome: NetworkOutcome;
  /** Only `failed` carries one, for example account_mismatch. */
  reason?: string;
}

const isPlainId = (id: string): boolean => /^[A-Za-z0-9_-]{1,64}$/.test(id);

/** Reads the return address of a network login. Values that do not look right are dropped. */
export function networkReturnFromUrl(search: string): ReturnedFromNetwork | null {
  const q = new URLSearchParams(search);
  for (const network of NETWORKS) {
    const outcome = q.get(`${network}_connect`);
    if (outcome !== CHOOSE_OUTCOME[network] && outcome !== 'reconnected' && outcome !== 'failed') continue;
    const id = q.get(`${network}_connection`);
    const out: ReturnedFromNetwork = { network, connectionId: id && isPlainId(id) ? id : null, outcome };
    const reason = q.get('reason');
    if (outcome === 'failed' && reason && /^[a-z_]{1,40}$/.test(reason)) out.reason = reason;
    return out;
  }
  return null;
}

/** The same outcome as a clean query string, built only from the values that passed. */
export function networkReturnQuery(r: ReturnedFromNetwork): string {
  const q = new URLSearchParams();
  if (r.connectionId) q.set(`${r.network}_connection`, r.connectionId);
  q.set(`${r.network}_connect`, r.outcome);
  if (r.reason) q.set('reason', r.reason);
  return `?${q.toString()}`;
}
