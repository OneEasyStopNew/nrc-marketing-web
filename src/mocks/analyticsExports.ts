import type { AnalyticsExportRead } from '@/api/analyticsExports';
import { ANALYTICS_ROUTES } from './analytics';
import { json, needCap, needKey, problem, type MetaRequest } from './metaAccounts';

/**
 * Fake analytics exports (Dinesh's API PR #114, docs/analytics.md "Exports"): POST /analytics/exports,
 * GET /analytics/exports/:id and GET /analytics/exports/:id/download. Only the person who asked sees
 * an export; at most 3 queued or running per organisation. Each read moves a build one step
 * (queued, running, ready), so the screen shows every state. The file is built from the fake
 * analytics answers: JSON as #114 describes it, CSV with its columns report, section, item,
 * metric, value. The link is a data: URL, the stand-in for #114's short-lived S3 link.
 */

type Req = MetaRequest;
interface Held { e: AnalyticsExportRead; tenantId: string; sub: string; reads: number; file: string | null }

const MAX_ACTIVE = 3;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const LINK_MS = 5 * 60 * 1000;
const exportsHeld = new Map<string, Held>();
const byKey = new Map<string, string>();

/** For tests: start from no exports. */
export const resetMockExports = (): void => { exportsHeld.clear(); byKey.clear(); };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ZONE = /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/;

function heldFor(req: Req): Held | Response {
  const h = exportsHeld.get(req.params.id ?? '');
  // Someone else's export, or one in another organisation, does not exist for this person.
  if (!h) return problem(404, 'NOT_FOUND', 'Export not found.');
  if (h.tenantId !== req.tenantId || h.sub !== req.user.sub) return problem(404, 'NOT_FOUND', 'Export not found.');
  if (h.e.state === 'ready' && h.e.expires_at && Date.parse(h.e.expires_at) <= Date.now()) h.e = { ...h.e, state: 'expired' };
  return h;
}

async function report(req: Req, name: 'generation' | 'validation' | 'social', f: AnalyticsExportRead['filters']): Promise<unknown> {
  const query = new URLSearchParams({ from_date: f.from_date, to_date: f.to_date, time_zone: f.time_zone });
  if (f.study_id) query.set('study_id', f.study_id);
  const res = await ANALYTICS_ROUTES[`GET /analytics/${name}`]({ ...req, query });
  return res.json();
}

const cell = (v: unknown): string => {
  const s = v == null ? '' : typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** One row per figure: list entries are named by their day, date or index. */
function rows(reportName: string, section: string, value: unknown, item = '', metric = ''): string[][] {
  if (value === null || typeof value !== 'object') return [[reportName, section, item, metric, value as string]];
  if (Array.isArray(value)) {
    return value.flatMap((v, i) => {
      const o = v as Record<string, unknown>;
      const name = typeof o?.day === 'string' ? o.day : typeof o?.date === 'string' ? o.date : String(i);
      return rows(reportName, section, v, item ? `${item}/${name}` : name, metric);
    });
  }
  return Object.entries(value).flatMap(([k, v]) => rows(reportName, section, v, item, metric ? `${metric}.${k}` : k));
}

async function build(req: Req, h: Held): Promise<string> {
  const f = h.e.filters;
  const reports = { generation: await report(req, 'generation', f), validation: await report(req, 'validation', f), social: await report(req, 'social', f) };
  if (h.e.format === 'json') {
    return JSON.stringify({ export: { export_id: h.e.export_id, ...f, study_count: h.e.study_count, includes_spend: h.e.includes_spend, as_of: new Date().toISOString() }, ...reports }, null, 2);
  }
  const out: string[][] = [['report', 'section', 'item', 'metric', 'value'],
    ['export', 'export', '', 'export_id', h.e.export_id], ['export', 'export', '', 'time_zone', f.time_zone], ['export', 'export', '', 'study_id', f.study_id ?? '']];
  for (const [name, body] of Object.entries(reports)) {
    for (const [section, v] of Object.entries(body as Record<string, unknown>)) out.push(...rows(name, section, v));
  }
  return out.map((r) => r.map(cell).join(',')).join('\r\n');
}

function start(req: Req): Response {
  const denied = needCap(req, 'analytics:read') ?? needKey(req);
  if (denied) return denied;
  const tenantId = req.tenantId ?? '';
  const replay = byKey.get(`${tenantId}:${req.user.sub}:${req.idempotencyKey}`);
  if (replay && exportsHeld.has(replay)) return json(202, exportsHeld.get(replay)?.e);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const from = typeof b.from_date === 'string' ? b.from_date : '';
  const to = typeof b.to_date === 'string' ? b.to_date : '';
  const tz = typeof b.time_zone === 'string' ? b.time_zone : '';
  const format = b.format ?? 'csv';
  const studyId = typeof b.study_id === 'string' ? b.study_id : null;
  if (!DATE.test(from) || !DATE.test(to) || to < from || !ZONE.test(tz) || (format !== 'csv' && format !== 'json')) {
    return problem(422, 'VALIDATION_FAILED', 'Some fields need a fix.', { fields: [{ loc: ['body'], msg: 'Send from_date, to_date, time_zone and format csv or json.', type: 'value_error' }] });
  }
  const studies = (req.data.STUDIES[tenantId] ?? []).map((s) => s.study_id);
  if (studyId && !studies.includes(studyId)) return problem(404, 'NOT_FOUND', 'Study not found.');
  const active = [...exportsHeld.values()].filter((h) => h.tenantId === tenantId && (h.e.state === 'queued' || h.e.state === 'running')).length;
  if (active >= MAX_ACTIVE) {
    return json(429, { code: 'ANALYTICS_EXPORT_LIMIT_REACHED', message: 'Too many exports are being prepared. Try again when one is ready.', request_id: `sim-${crypto.randomUUID().slice(0, 8)}`, details: { limit: MAX_ACTIVE }, retryable: true });
  }
  const grant = req.user.grants[tenantId];
  const e: AnalyticsExportRead = {
    export_id: crypto.randomUUID(), state: 'queued', format,
    filters: { from_date: from, to_date: to, time_zone: tz, study_id: studyId },
    study_count: studyId ? 1 : studies.length, includes_spend: !!grant?.capabilities.includes('spend:read'),
    failure_code: null, size_bytes: null, checksum_sha256: null,
    created_at: new Date().toISOString(), started_at: null, completed_at: null, expires_at: null,
  };
  exportsHeld.set(e.export_id, { e, tenantId, sub: req.user.sub, reads: 0, file: null });
  byKey.set(`${tenantId}:${req.user.sub}:${req.idempotencyKey}`, e.export_id);
  return json(202, e);
}

async function read(req: Req): Promise<Response> {
  const denied = needCap(req, 'analytics:read');
  if (denied) return denied;
  const h = heldFor(req);
  if (h instanceof Response) return h;
  h.reads += 1;
  const now = new Date().toISOString();
  if (h.e.state === 'queued') h.e = { ...h.e, state: 'running', started_at: now };
  else if (h.e.state === 'running') {
    h.file = await build(req, h);
    const bytes = new TextEncoder().encode(h.file).length;
    h.e = { ...h.e, state: 'ready', completed_at: now, size_bytes: bytes, checksum_sha256: 'simulation', expires_at: new Date(Date.now() + RETENTION_MS).toISOString() };
  }
  return json(200, h.e);
}

function download(req: Req): Response {
  const denied = needCap(req, 'analytics:read');
  if (denied) return denied;
  const h = heldFor(req);
  if (h instanceof Response) return h;
  if (h.e.state === 'expired') return problem(410, 'ANALYTICS_EXPORT_EXPIRED', 'This export has expired. Request a new one.');
  if (h.e.state !== 'ready' || !h.file) return problem(409, 'ANALYTICS_EXPORT_NOT_READY', 'This export has no file to download.', { state: h.e.state });
  const f = h.e.filters;
  const type = h.e.format === 'json' ? 'application/json' : 'text/csv';
  return json(200, {
    export_id: h.e.export_id, format: h.e.format,
    file_name: `nrc-analytics-${f.from_date}-to-${f.to_date}.${h.e.format}`,
    download_url: `data:${type};charset=utf-8,${encodeURIComponent(h.file)}`,
    download_url_expires_at: new Date(Date.now() + LINK_MS).toISOString(),
    size_bytes: h.e.size_bytes, checksum_sha256: h.e.checksum_sha256, expires_at: h.e.expires_at,
  });
}

export const ANALYTICS_EXPORT_ROUTES: Record<string, (req: MetaRequest) => Response | Promise<Response>> = {
  'POST /analytics/exports': start,
  'GET /analytics/exports/:id': read,
  'GET /analytics/exports/:id/download': download,
};
