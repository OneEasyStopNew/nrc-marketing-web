import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ISO_DATE, TOKEN, useRememberAddress } from './urlState';

/**
 * Every list in Marketing is built for thousands of rows: it shows one page at
 * a time, with filters and a sort, and the server does the cutting. This file
 * keeps that page, page size, sort and filters in the web address, so Back, a
 * refresh and a shared link all return to the same rows.
 *
 * Only choices go in the address (page numbers, sizes, column names, statuses,
 * dates, ids). Never typed search text: it can hold words of a prompt (OR-102).
 */

/** The page sizes a person can choose (agreed 4 Dec 2026). */
export const PAGE_SIZES = [10, 20, 30, 50] as const;
/** The size a list opens with (client review, 16 Dec 2026). The media library opens with 20. */
export const DEFAULT_PAGE_SIZE = 10;

export type SortDirection = 'ascending' | 'descending';
export interface SortEntry<S extends string = string> { sortKey: S; direction: SortDirection }

/** One page of a list as the API returns it: the rows, the total that match, and where the page starts. */
export interface Page<T> { items: T[]; total: number; page: number; page_size: number }

const MAX_PAGE = 1_000_000;

/** The page number in the address: a whole number from 1; anything else is page 1. */
export function readPage(raw: string | null): number {
  if (!raw || !/^\d{1,7}$/.test(raw)) return 1;
  const n = Number(raw);
  return n >= 1 && n <= MAX_PAGE ? n : 1;
}

/** The page size in the address: one of PAGE_SIZES, else DEFAULT_PAGE_SIZE. */
export function readPageSize(raw: string | null): number {
  const n = Number(raw);
  return (PAGE_SIZES as readonly number[]).includes(n) ? n : DEFAULT_PAGE_SIZE;
}

/** A sort written as `column.asc` or `column.desc`, for a column that can be sorted; else the fallback. */
export function readSort<S extends string>(raw: string | null, keys: readonly S[], fallback: SortEntry<S>): SortEntry<S> {
  const m = raw ? /^([\w]{1,40})\.(asc|desc)$/.exec(raw) : null;
  if (!m || !(keys as readonly string[]).includes(m[1])) return fallback;
  return { sortKey: m[1] as S, direction: m[2] === 'asc' ? 'ascending' : 'descending' };
}

export const sortParam = (s: SortEntry): string => `${s.sortKey}.${s.direction === 'ascending' ? 'asc' : 'desc'}`;

/** Cuts already filtered and sorted rows into one page. A page past the end shows the last page. Used by the test API. */
export function pageOf<T>(rows: readonly T[], page: number, pageSize: number): Page<T> {
  const last = Math.max(1, Math.ceil(rows.length / pageSize));
  const p = Math.min(Math.max(1, page), last);
  return { items: rows.slice((p - 1) * pageSize, p * pageSize), total: rows.length, page: p, page_size: pageSize };
}

export interface UrlListOptions<K extends string, S extends string> {
  /** Filter keys kept in the address. */
  filters: readonly K[];
  /** The filter keys that hold a YYYY-MM-DD date. */
  dates?: readonly K[];
  /** The columns the list can be sorted by. */
  sorts: readonly S[];
  defaultSort: SortEntry<S>;
}

export interface UrlList<K extends string, S extends string> {
  filters: Partial<Record<K, string>>;
  page: number;
  pageSize: number;
  sort: SortEntry<S>;
  /** Changes filters and goes back to page 1, in one step; with `resetSort`, back to the default sort too (a tab with its own usual order). */
  setFilters: (patch: Partial<Record<K, string | undefined>>, opts?: { resetSort?: boolean }) => void;
  setPage: (page: number) => void;
  /** Changes the page size and goes back to page 1. */
  setPageSize: (size: number) => void;
  /** Changes the sort and goes back to page 1. No sort means the default. */
  setSort: (sort: SortEntry<S> | undefined) => void;
}

/**
 * A list's page, page size, sort and filters, kept in the address. Every
 * change is one address change (two in a row would undo each other), and the
 * default values are left out so a plain link stays plain.
 */
export function useUrlList<K extends string, S extends string>(o: UrlListOptions<K, S>): UrlList<K, S> {
  useRememberAddress();
  const [params, setParams] = useSearchParams();
  const { filters: keys, dates = [], sorts, defaultSort } = o;
  const signature = [...keys, 'page', 'size', 'sort'].map((k) => params.get(k) ?? '').join('\u0000');

  const read = useMemo(() => {
    const filters: Partial<Record<K, string>> = {};
    for (const k of keys) {
      const v = params.get(k);
      if (v && (dates.includes(k) ? ISO_DATE : TOKEN).test(v)) filters[k] = v;
    }
    return {
      filters,
      page: readPage(params.get('page')),
      pageSize: readPageSize(params.get('size')),
      sort: readSort(params.get('sort'), sorts, defaultSort),
    };
    // `signature` holds every value read here; `params` changes identity on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const update = useCallback((change: (next: URLSearchParams) => void) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      change(next);
      return next;
    }, { replace: true });
  }, [setParams]);

  const defaultSortParam = sortParam(defaultSort);
  return {
    ...read,
    setFilters: useCallback((patch, opts) => update((next) => {
      for (const [k, v] of Object.entries(patch) as [K, string | undefined][]) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      next.delete('page');
      if (opts?.resetSort) next.delete('sort');
    }), [update]),
    setPage: useCallback((page) => update((next) => {
      if (page > 1) next.set('page', String(page));
      else next.delete('page');
    }), [update]),
    setPageSize: useCallback((size) => update((next) => {
      if (size === DEFAULT_PAGE_SIZE) next.delete('size');
      else next.set('size', String(size));
      next.delete('page');
    }), [update]),
    setSort: useCallback((sort) => update((next) => {
      const v = sort ? sortParam(sort) : defaultSortParam;
      if (v === defaultSortParam) next.delete('sort');
      else next.set('sort', v);
      next.delete('page');
    }), [update, defaultSortParam]),
  };
}
