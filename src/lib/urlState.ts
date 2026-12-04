import { useCallback, useEffect, useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';

/**
 * A list page's tab and filters live in the web address (?view=decided), so
 * the browser's Back button, a refresh and the links back from a detail page
 * return to exactly what the person had chosen.
 *
 * Only choices go in the address: tab words, statuses, dates and ids. Never
 * typed text such as a search (it can hold words of a prompt), tokens, signed
 * links or patient data (OR-102).
 *
 * A change replaces the address instead of adding a history entry, so Back
 * leaves the page rather than stepping through every tab click.
 */

/** The last address of each list page, by its path, kept in memory for this tab only. */
const lastAddress = new Map<string, string>();

/** Where a link back to a list goes: the list as the person left it, or its default. */
export const listHref = (path: string): string => lastAddress.get(path) ?? path;

/** Forgets the remembered lists, for example on sign-out or an organisation switch. */
export const forgetListAddresses = (): void => lastAddress.clear();

export function useRememberAddress(): void {
  const { pathname, search } = useLocation();
  useEffect(() => {
    lastAddress.set(pathname, pathname + search);
  }, [pathname, search]);
}

/** One choice out of a fixed set, kept in the address under `key`. The default is left out of the address. */
export function useUrlChoice<T extends string>(key: string, fallback: T, allowed: readonly T[]): [T, (v: T) => void] {
  useRememberAddress();
  const [params, setParams] = useSearchParams();
  const raw = params.get(key);
  const value = raw !== null && (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
  const set = useCallback((v: T) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (v === fallback) next.delete(key);
      else next.set(key, v);
      return next;
    }, { replace: true });
  }, [key, fallback, setParams]);
  return [value, set];
}

/** A YYYY-MM-DD date, the only shape a date filter takes from the address. */
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Ids and choice words: letters, digits, dash, underscore, dot and colon, at most 120 characters. */
export const TOKEN = /^[\w.:-]{1,120}$/;

/**
 * Several optional filters kept in the address, one key each. Keys named in
 * `dates` must be YYYY-MM-DD; every other value must look like an id or a
 * choice word. Anything else in the address is ignored.
 */
export function useUrlFilters<K extends string>(keys: readonly K[], dates: readonly K[] = []): [Partial<Record<K, string>>, (patch: Partial<Record<K, string | undefined>>) => void] {
  useRememberAddress();
  const [params, setParams] = useSearchParams();
  const signature = keys.map((k) => params.get(k) ?? '').join('\u0000');
  const value = useMemo(() => {
    const out: Partial<Record<K, string>> = {};
    for (const k of keys) {
      const v = params.get(k);
      if (v && (dates.includes(k) ? ISO_DATE : TOKEN).test(v)) out[k] = v;
    }
    return out;
    // `signature` holds every value read here; `params` changes identity on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  const set = useCallback((patch: Partial<Record<K, string | undefined>>) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [k, v] of Object.entries(patch) as [K, string | undefined][]) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      return next;
    }, { replace: true });
  }, [setParams]);
  return [value, set];
}
