import type { z } from 'zod';
import { API_BASE_URL, API_PREFIX } from '@/config/env';
import { ApiError, ApiErrorBody } from './errors';

/**
 * The only way the app talks to the Marketing API.
 *
 * - Sends the Cognito access token as a Bearer token. API Gateway's Cognito
 *   authorizer checks it; the API rechecks membership and resource scope.
 * - On 401 it asks the session for one refreshed token and retries once. The
 *   refresh itself is single-flight (see AuthProvider), so a burst of 401s
 *   produces one token request, not a storm. Still 401 → the session ends.
 * - 403 never signs anyone out: it is a permission answer, shown to the user.
 * - Never logs tokens, request bodies or signed URLs.
 * - Every response body is checked against a schema (src/api/schemas.gen.ts,
 *   generated from the backend's OpenAPI) before the app sees it. A body that
 *   does not match fails here as CONTRACT_MISMATCH, next to its cause, instead
 *   of crashing a screen later or showing something wrong.
 */
export interface TokenSource {
  getAccessToken(): string | null;
  /** Resolves to a new access token, or null when the session cannot be renewed. */
  refresh(): Promise<string | null>;
  /** Called when a request is still unauthenticated after a refresh attempt. */
  onUnauthenticated(): void;
}

interface HttpConfig {
  baseUrl: string;
  fetch: typeof fetch;
  tokens: TokenSource | null;
  /** Selected tenant. The server verifies membership; the header only says which one the user chose. */
  tenantId: string | null;
}

const cfg: HttpConfig = {
  baseUrl: API_BASE_URL + API_PREFIX,
  fetch: (...args) => fetch(...args),
  tokens: null,
  tenantId: null,
};

export function configureHttp(patch: Partial<HttpConfig>): void {
  Object.assign(cfg, patch);
}

export const setTenant = (tenantId: string | null): void => configureHttp({ tenantId });

export const TENANT_HEADER = 'X-Tenant-Id';

/** A list is sent as the same parameter once per item (`a=1&a=2`), as FastAPI reads a list. */
type Query = Record<string, string | number | boolean | null | undefined | readonly string[]>;

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  /** ETag of the version being edited (If-Match). */
  etag?: string;
  /** Stable key for one intended operation; reuse it when retrying the same payload. */
  idempotencyKey?: string;
  signal?: AbortSignal;
}

function url(path: string, query?: Query) {
  const qs = new URLSearchParams();
  Object.entries(query ?? {}).forEach(([k, v]) => {
    if (Array.isArray(v)) v.forEach((item: string) => qs.append(k, item));
    else if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  });
  const s = qs.toString();
  return `${cfg.baseUrl}${path}${s ? `?${s}` : ''}`;
}

async function send(method: string, path: string, opts: RequestOptions, token: string | null) {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cfg.tenantId) headers[TENANT_HEADER] = cfg.tenantId;
  if (opts.etag) headers['If-Match'] = opts.etag;
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  try {
    return await cfg.fetch(url(path, opts.query), {
      method,
      headers,
      // Bearer tokens only; no ambient cookies are sent to the API domain.
      credentials: 'omit',
      signal: opts.signal,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ApiError(0);
  }
}

async function read<S extends z.ZodType>(res: Response, schema: S, what: string): Promise<z.output<S>> {
  const isJson = (res.headers.get('content-type') ?? '').includes('json');
  const payload: unknown = res.status !== 204 && isJson ? await res.json().catch(() => undefined) : undefined;
  if (!res.ok) {
    const body = ApiErrorBody.safeParse(payload);
    throw new ApiError(res.status, body.success ? body.data : undefined);
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    // Only field paths and the expected type are kept: never the response's values.
    const where = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || '(body)'}: ${i.message}`).join('; ');
    throw new ApiError(res.status, { code: 'CONTRACT_MISMATCH', message: undefined, request_id: res.headers.get('X-Request-Id') }, {
      kind: 'contract',
      cause: new Error(`${what} did not match its schema. ${where}`, { cause: parsed.error }),
    });
  }
  return parsed.data;
}

/**
 * Sends a file to a signed storage address (an upload's `upload` target). Only
 * the headers the API gave go with it: no token and no tenant header, because
 * the address itself grants access. The address is secret and short-lived, so
 * it is never logged or kept.
 */
export async function sendFile(target: { url: string; method: string; headers: Record<string, string> } & Record<string, unknown>, file: Blob): Promise<void> {
  let res: Response;
  try {
    res = await cfg.fetch(target.url, { method: target.method, headers: target.headers, body: file, credentials: 'omit' });
  } catch {
    throw new ApiError(0);
  }
  if (!res.ok) throw new ApiError(res.status, { code: 'UPLOAD_FAILED', message: 'The file could not be sent. Try again; if it keeps failing, start the upload again.' });
}

/** A response body plus the headers the app acts on. */
export interface ApiResponse<T> {
  data: T;
  /** Version token for If-Match on the next edit. */
  etag: string | null;
  status: number;
}

/** One API call: the body is checked against `schema` and typed from it. */
export async function requestWithMeta<S extends z.ZodType>(method: string, path: string, schema: S, opts: RequestOptions = {}): Promise<ApiResponse<z.output<S>>> {
  const tokens = cfg.tokens;
  let res = await send(method, path, opts, tokens?.getAccessToken() ?? null);
  if (res.status === 401 && tokens) {
    const fresh = await tokens.refresh();
    if (fresh) res = await send(method, path, opts, fresh);
    if (res.status === 401) tokens.onUnauthenticated();
  }
  return { data: await read(res, schema, `${method} ${path}`), etag: res.headers.get('ETag'), status: res.status };
}

export async function request<S extends z.ZodType>(method: string, path: string, schema: S, opts: RequestOptions = {}): Promise<z.output<S>> {
  return (await requestWithMeta(method, path, schema, opts)).data;
}

export const http = {
  get: <S extends z.ZodType>(path: string, schema: S, opts?: RequestOptions): Promise<z.output<S>> => request('GET', path, schema, opts),
  post: <S extends z.ZodType>(path: string, schema: S, body?: unknown, opts?: RequestOptions): Promise<z.output<S>> => request('POST', path, schema, { ...opts, body }),
  patch: <S extends z.ZodType>(path: string, schema: S, body?: unknown, opts?: RequestOptions): Promise<z.output<S>> => request('PATCH', path, schema, { ...opts, body }),
  del: <S extends z.ZodType>(path: string, schema: S, opts?: RequestOptions): Promise<z.output<S>> => request('DELETE', path, schema, opts),
};
