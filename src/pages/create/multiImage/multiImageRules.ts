import type { ApprovalManifestRead } from '@/api/approvals';
import type { MediaItem } from '@/api/assets';
import type { MultiImageRule } from '@/api/mediaItems';
import type { BadgeVariant } from '@/components/ui/Badge';
import { translate, type Vars } from '@/i18n/translate';

/**
 * The rules of "Images in this post" (NRC-32, API #100): which library images a draft version may
 * list, how each listed image's check reads, and what keeps the list from being saved. Pure
 * functions, so the step stays thin.
 */

/** Networks that take a study upload as it was uploaded; Instagram needs the draft's own copy (API #100). */
const UPLOADS_AS_IS = new Set(['facebook']);

/**
 * The images on a page of GET /media this version may list, as the API decides it: its own images
 * (generated for this version, or an upload's Instagram copy attached to it) or, on Facebook, an
 * uploaded image of its study. Removed files are left out. GET /media has no draft filter yet, so
 * each page is filtered here.
 */
export function listableImages(items: readonly MediaItem[], draft: { id: string; version: number; study_id: string; channel: string }): MediaItem[] {
  return items.filter((m) => {
    if (m.archived || !m.mime_type.startsWith('image/')) return false;
    const own = (m.origin === 'generated' || m.origin === 'converted') && m.creative_id === draft.id && m.creative_version === draft.version;
    const upload = UPLOADS_AS_IS.has(draft.channel) && m.origin === 'uploaded' && m.study_id === draft.study_id;
    return own || upload;
  });
}

/** One listed image's check, from the approval manifest of the version (one image run per image). */
export interface ImageCheck {
  word: string;
  tone: BadgeVariant;
  /** The run to open for its evidence. */
  runId?: string;
  /** What the manifest says blocks this image, each in the API's words. */
  blockers: string[];
}

export function imageCheck(m: Pick<ApprovalManifestRead, 'manifest' | 'blockers'> | undefined, assetId: string, saved: boolean): ImageCheck | null {
  if (!saved) return { word: 'Not saved', tone: 'neutral', blockers: [] };
  if (!m) return null;
  const blockers = m.blockers.filter((b) => b.asset_id === assetId).map((b) => b.message);
  const run = m.manifest.validation_runs.find((r) => r.input_kind === 'image' && r.asset_id === assetId);
  if (!run) return { word: 'Not checked', tone: 'neutral', blockers };
  const at = { runId: run.validation_run_id, blockers };
  switch (run.outcome) {
    case 'PASS': return { ...at, word: 'Passed', tone: 'done' };
    case 'FAIL': return { ...at, word: 'Failed', tone: 'blocked' };
    case 'NEEDS_REVIEW': return { ...at, word: 'Needs review', tone: 'waiting' };
    default: return { ...at, word: 'Checking', tone: 'brand' };
  }
}

/** Why the list can't be saved as it is; null when it can. */
export function listProblem(order: readonly string[], rule: MultiImageRule, t: (text: string, vars?: Vars) => string = (s, v) => translate('en', s, v)): string | null {
  // The API keeps a list once set (2 or more); it has no way to empty it again.
  if (order.length < rule.min) return t('Choose at least {n} images.', { n: rule.min });
  if (order.length > rule.max) return t('Choose at most {n} images.', { n: rule.max });
  return null;
}

export const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((id, i) => id === b[i]);

/** The network's name for the line that says several images are not available there. */
const NETWORK_NAME: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', threads: 'Threads', linkedin: 'LinkedIn', x: 'X' };
export const networkName = (n: string): string => NETWORK_NAME[n] ?? n;
