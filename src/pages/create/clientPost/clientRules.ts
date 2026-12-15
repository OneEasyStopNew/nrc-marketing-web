import type { ClientCreative, ClientMedia, ClientReport, ClientVersion, ComponentKind, CorrectionProposal, ReportComponent } from '@/api/clientCreatives';
import type * as S from '@/api/schemas.gen';
import type { BadgeVariant } from '@/components/ui/Badge';

/**
 * The words and states of Check an existing post (NRC-41 on NRC-40), kept out of the screens so
 * they can be tested on their own. A report is never called an approval, and a pass with
 * something unassessed or blocked is never shown as a plain pass.
 */

/** What each part of a report checks, in the order the backend runs them. */
export const COMPONENT_WORD: Record<ComponentKind, string> = {
  caption: 'Caption',
  image: 'Images',
  video: 'Video',
  disclosures: 'Required disclosures',
  cross_media: 'Caption and media agree',
};

const inProgress = (s: S.ExecutionState): boolean => s === 'QUEUED' || s === 'RUNNING' || s === 'WAITING_PROVIDER' || s === 'CANCEL_REQUESTED';

/** One report part, or one image's own check inside it (media_checks, API #99), as a word and a colour. */
export function componentLook(c: Pick<ReportComponent, 'status' | 'outcome'> & { coverage_gaps?: readonly unknown[] }): { label: string; variant: BadgeVariant } {
  switch (c.status) {
    case 'PENDING': return { label: 'Waiting', variant: 'waiting' };
    case 'EXTRACTION_FAILED': return { label: 'Could not be read', variant: 'blocked' };
    case 'RULES_MISSING': return { label: 'No rules to check against', variant: 'blocked' };
    case 'NOT_AVAILABLE': return { label: 'Not available yet', variant: 'waiting' };
    case 'NOT_APPLICABLE': return { label: 'Not needed', variant: 'neutral' };
    case 'COMPLETED':
      if (c.outcome === 'FAIL') return { label: 'Failed', variant: 'blocked' };
      if (c.outcome === 'NEEDS_REVIEW') return { label: 'Needs review', variant: 'waiting' };
      if (c.outcome === 'PASS') return c.coverage_gaps?.length ? { label: 'Partly assessed', variant: 'waiting' } : { label: 'Passed', variant: 'done' };
      return { label: 'No result', variant: 'neutral' };
  }
}

/** What keeps the post from being ready, in plain words; the backend message when the code is new. */
export function blockerWord(b: S.ReportBlocker): string {
  const part = b.component ? COMPONENT_WORD[b.component].toLowerCase() : null;
  switch (b.code) {
    case 'COMPONENT_PENDING': return part ? `The ${part} check is still running.` : b.message;
    case 'COMPONENT_NOT_AVAILABLE': return part ? `The ${part} check is not available yet, so a person must review this part.` : b.message;
    case 'EXTRACTION_FAILED': return part ? `The ${part} could not be read. Replace the file, or ask a person to review it.` : b.message;
    case 'RULES_MISSING': return part ? `There are no policy rules to check the ${part} against.` : b.message;
    case 'STUDY_CONTEXT_MISSING': return 'The study has no approved facts to check against.';
    case 'STORAGE_VERSION_MISSING': return 'A file is missing its stored copy. Upload it again.';
    case 'OUTCOME_FAIL': return 'A required check failed.';
    case 'OUTCOME_NEEDS_REVIEW': return 'A person needs to decide on some findings.';
    default: return b.message;
  }
}

export type Tone = 'info' | 'done' | 'waiting' | 'blocked';
export interface Verdict { tone: Tone; title: string; text: string; blockers: string[] }

/**
 * Where the post stands, in one line. "Ready for a reviewer" only when the report for this exact
 * version says ready_for_approval; never "approved".
 */
export function reportVerdict(creative: Pick<ClientCreative, 'version'>, r: ClientReport | null): Verdict {
  if (!r) return { tone: 'info', title: 'Not checked yet', text: `Check version ${creative.version} to see the findings.`, blockers: [] };
  const blockers = r.blockers.map(blockerWord);
  if (r.creative_version !== creative.version || !r.is_current) {
    return {
      tone: 'waiting', title: 'The post changed after its last check',
      text: `The last check was for version ${r.creative_version}; the post is now version ${creative.version}. Check the new version before using it.`, blockers: [],
    };
  }
  if (inProgress(r.state)) {
    return { tone: 'info', title: 'Checking', text: 'Some parts are still being checked. Results appear here when they finish; you can leave this page.', blockers };
  }
  if (r.state !== 'SUCCEEDED' && r.state !== 'NEEDS_REVIEW') {
    return { tone: 'blocked', title: 'The check could not finish', text: 'Nothing was assessed. Check again; this is not a result about the post.', blockers: [] };
  }
  if (r.ready_for_approval) {
    return { tone: 'done', title: 'Ready for a reviewer', text: `Version ${creative.version} passed every required check. This is not an approval; a reviewer still decides.`, blockers: [] };
  }
  if (r.outcome === 'FAIL') return { tone: 'blocked', title: 'Failed', text: 'Fix what is listed below, then check the new version.', blockers };
  if (r.outcome === 'NEEDS_REVIEW') return { tone: 'waiting', title: 'Needs review', text: 'A person needs to decide on what is listed below.', blockers };
  return { tone: 'waiting', title: 'Not ready yet', text: 'Some parts could not be assessed. A person must review them before the post is used.', blockers };
}

const CHANGE_WORD: Record<S.VersionChange, string> = {
  INITIAL: 'First version',
  CORRECTION_ACCEPTED: 'Accepted a suggested correction',
  MANUAL_REPLACEMENT: 'Changed by hand',
};
export const versionWord = (v: Pick<ClientVersion, 'change'>): string => CHANGE_WORD[v.change];

/** "Caption · 3 images", "No caption · a video". */
export function contentOf(v: Pick<ClientVersion, 'caption' | 'media'>): string {
  const images = v.media.filter((m) => m.kind === 'image').length;
  const videos = v.media.length - images;
  const files = [images && `${images} image${images > 1 ? 's' : ''}`, videos && 'a video'].filter(Boolean).join(' and ');
  return [v.caption ? 'Caption' : 'No caption', files || 'no files'].join(' · ');
}

/** "The image", "Image 2", "The video": a file by its place in the post. */
export function mediaName(m: Pick<ClientMedia, 'kind' | 'position'>, count: number): string {
  if (m.kind === 'video') return 'The video';
  return count > 1 ? `Image ${m.position + 1}` : 'The image';
}

const TARGET_WORD: Record<CorrectionProposal['target'], string> = {
  caption: 'Caption',
  image_overlay: 'Text on the image',
  video_subtitle: 'Video subtitles',
  image_repair: 'Picture repair',
  video_repair: 'Video repair',
};
export const correctionWord = (t: CorrectionProposal['target']): string => TARGET_WORD[t];

/**
 * "Not assessed" lines of a part, each reason once (15 Dec 2026: one sentence printed 8 to 10 times,
 * one copy per rule). The rules a reason covers follow it, so nothing is lost: "… (rules R1, R2)".
 */
export function gapLines(gaps: readonly { reason: string; rule_id?: string | null }[]): string[] {
  const byReason = new Map<string, string[]>();
  for (const g of gaps) {
    const ids = byReason.get(g.reason) ?? [];
    if (g.rule_id && !ids.includes(g.rule_id)) ids.push(g.rule_id);
    byReason.set(g.reason, ids);
  }
  return [...byReason].map(([reason, ids]) =>
    ids.length === 0 ? reason : `${reason.replace(/\.\s*$/, '')} (${ids.length === 1 ? 'rule' : 'rules'} ${ids.join(', ')}).`);
}
