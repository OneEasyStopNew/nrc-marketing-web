import { z } from 'zod';
import { RunKind } from '@/api/validations';

/**
 * Validation runs started in this tab, so the draft can link back to their
 * results. The draft's own `validation_runs` list is used first whenever the
 * API fills it; this covers runs the API does not list there yet.
 *
 * Only ids and version numbers are kept (sessionStorage, this tab only). No
 * text, findings or links are stored.
 */
const RunRefSchema = z.object({
  id: z.string(),
  /** A video run is kept only so the draft can follow the check of its own generated clip. */
  kind: RunKind,
  /** The draft version that was checked. */
  version: z.number().int(),
  /** Image and video runs: the file that was checked. */
  asset_id: z.string().nullable().optional(),
});
export type RunRef = z.infer<typeof RunRefSchema>;

const key = (tenantId: string, creativeId: string): string => `nrc.runs.${tenantId}.${creativeId}`;
const KEEP = 20;

/** Newest first. */
export function knownRuns(tenantId: string, creativeId: string): RunRef[] {
  try {
    // Stored values are checked like any other input (JS-14, JS-59); anything else is ignored.
    const raw: unknown = JSON.parse(sessionStorage.getItem(key(tenantId, creativeId)) ?? '[]');
    const parsed = z.array(RunRefSchema).safeParse(raw);
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/**
 * The last one-click check of a draft (NRC-7 text sets): the text set id, the
 * image run id when the image was checked too, and the version. Ids and a
 * number only, this tab only, so the draft can link back to its results page.
 */
const CheckSetSchema = z.object({
  text: z.string(),
  image: z.string().nullable(),
  version: z.number().int(),
});
export type CheckSetRef = z.infer<typeof CheckSetSchema>;
const setKey = (tenantId: string, creativeId: string): string => `nrc.checks.${tenantId}.${creativeId}`;

export function lastCheckSet(tenantId: string, creativeId: string): CheckSetRef | null {
  try {
    const parsed = CheckSetSchema.safeParse(JSON.parse(sessionStorage.getItem(setKey(tenantId, creativeId)) ?? 'null'));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function rememberCheckSet(tenantId: string, creativeId: string, ref: CheckSetRef): void {
  try {
    sessionStorage.setItem(setKey(tenantId, creativeId), JSON.stringify(ref));
  } catch { /* storage blocked: the results page still opens; only the link back is missing */ }
}

/**
 * The results page of a one-click check. The ids are in the path, not the query:
 * sign-in keeps only the path, so a reload that signs in again returns here.
 */
export const checksPath = (creativeId: string, ref: Pick<CheckSetRef, 'text' | 'image'>): string =>
  `/marketing/validation/${encodeURIComponent(creativeId)}/checks/${encodeURIComponent(ref.text)}${ref.image ? `/${encodeURIComponent(ref.image)}` : ''}`;

export function rememberRun(tenantId: string, creativeId: string, ref: RunRef): void {
  try {
    const rest = knownRuns(tenantId, creativeId).filter((r) => r.id !== ref.id);
    sessionStorage.setItem(key(tenantId, creativeId), JSON.stringify([ref, ...rest].slice(0, KEEP)));
  } catch { /* storage blocked: the results page still opens; only the link back is missing */ }
}
