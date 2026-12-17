import type { ClientCreative, ClientMedia, ClientReport, ClientVersion, ComponentKind, CorrectionProposal, ReportComponent } from '@/api/clientCreatives';
import type * as S from '@/api/schemas.gen';
import type { BadgeVariant } from '@/components/ui/Badge';
import { plainTx, type Tx } from '../tx';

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
export function componentLook(c: Pick<ReportComponent, 'status' | 'outcome'> & { coverage_gaps?: readonly unknown[] }, t: Tx = plainTx): { label: string; variant: BadgeVariant } {
  switch (c.status) {
    case 'PENDING': return { label: t('Waiting'), variant: 'waiting' };
    case 'EXTRACTION_FAILED': return { label: t('Could not be read'), variant: 'blocked' };
    case 'RULES_MISSING': return { label: t('No rules to check against'), variant: 'blocked' };
    case 'NOT_AVAILABLE': return { label: t('Not available yet'), variant: 'waiting' };
    case 'NOT_APPLICABLE': return { label: t('Not needed'), variant: 'neutral' };
    case 'COMPLETED':
      if (c.outcome === 'FAIL') return { label: t('Failed'), variant: 'blocked' };
      if (c.outcome === 'NEEDS_REVIEW') return { label: t('Needs review'), variant: 'waiting' };
      if (c.outcome === 'PASS') return c.coverage_gaps?.length ? { label: t('Partly assessed'), variant: 'waiting' } : { label: t('Passed'), variant: 'done' };
      return { label: t('No result'), variant: 'neutral' };
  }
}

/** What keeps the post from being ready, in plain words; the backend message when the code is new. */
export function blockerWord(b: S.ReportBlocker, t: Tx = plainTx): string {
  const part = b.component ? t(COMPONENT_WORD[b.component]).toLowerCase() : null;
  switch (b.code) {
    case 'COMPONENT_PENDING': return part ? t('The {part} check is still running.', { part }) : b.message;
    case 'COMPONENT_NOT_AVAILABLE': return part ? t('The {part} check is not available yet, so a person must review this part.', { part }) : b.message;
    case 'EXTRACTION_FAILED': return part ? t('The {part} could not be read. Replace the file, or ask a person to review it.', { part }) : b.message;
    case 'RULES_MISSING': return part ? t('There are no policy rules to check the {part} against.', { part }) : b.message;
    case 'STUDY_CONTEXT_MISSING': return t('The study has no approved facts to check against.');
    case 'STORAGE_VERSION_MISSING': return t('A file is missing its stored copy. Upload it again.');
    case 'OUTCOME_FAIL': return t('A required check failed.');
    case 'OUTCOME_NEEDS_REVIEW': return t('A person needs to decide on some findings.');
    default: return b.message;
  }
}

export type Tone = 'info' | 'done' | 'waiting' | 'blocked';
export interface Verdict { tone: Tone; title: string; text: string; blockers: string[] }

/**
 * Where the post stands, in one line. "Ready for a reviewer" only when the report for this exact
 * version says ready_for_approval; never "approved".
 */
export function reportVerdict(creative: Pick<ClientCreative, 'version'>, r: ClientReport | null, t: Tx = plainTx): Verdict {
  if (!r) return { tone: 'info', title: t('Not checked yet'), text: t('Check version {n} to see the findings.', { n: creative.version }), blockers: [] };
  const blockers = r.blockers.map((b) => blockerWord(b, t));
  if (r.creative_version !== creative.version || !r.is_current) {
    return {
      tone: 'waiting', title: t('The post changed after its last check'),
      text: t('The last check was for version {last}; the post is now version {n}. Check the new version before using it.', { last: r.creative_version, n: creative.version }), blockers: [],
    };
  }
  if (inProgress(r.state)) {
    return { tone: 'info', title: t('Checking'), text: t('Some parts are still being checked. Results appear here when they finish; you can leave this page.'), blockers };
  }
  if (r.state !== 'SUCCEEDED' && r.state !== 'NEEDS_REVIEW') {
    return { tone: 'blocked', title: t('The check could not finish'), text: t('Nothing was assessed. Check again; this is not a result about the post.'), blockers: [] };
  }
  if (r.ready_for_approval) {
    return { tone: 'done', title: t('Ready for a reviewer'), text: t('Version {n} passed every required check. This is not an approval; a reviewer still decides.', { n: creative.version }), blockers: [] };
  }
  if (r.outcome === 'FAIL') return { tone: 'blocked', title: t('Failed'), text: t('Fix what is listed below, then check the new version.'), blockers };
  if (r.outcome === 'NEEDS_REVIEW') return { tone: 'waiting', title: t('Needs review'), text: t('A person needs to decide on what is listed below.'), blockers };
  return { tone: 'waiting', title: t('Not ready yet'), text: t('Some parts could not be assessed. A person must review them before the post is used.'), blockers };
}

const CHANGE_WORD: Record<S.VersionChange, string> = {
  INITIAL: 'First version',
  CORRECTION_ACCEPTED: 'Accepted a suggested correction',
  MANUAL_REPLACEMENT: 'Changed by hand',
};
export const versionWord = (v: Pick<ClientVersion, 'change'>, t: Tx = plainTx): string => t(CHANGE_WORD[v.change]);

/** "Caption · 3 images", "No caption · a video". */
export function contentOf(v: Pick<ClientVersion, 'caption' | 'media'>, t: Tx = plainTx): string {
  const images = v.media.filter((m) => m.kind === 'image').length;
  const videos = v.media.length - images;
  const files = [images && t(images > 1 ? '{n} images' : '{n} image', { n: images }), videos && t('a video')].filter(Boolean).join(` ${t('and')} `);
  return [v.caption ? t('Caption') : t('No caption'), files || t('no files')].join(' · ');
}

/** "The image", "Image 2", "The video": a file by its place in the post. */
export function mediaName(m: Pick<ClientMedia, 'kind' | 'position'>, count: number, t: Tx = plainTx): string {
  if (m.kind === 'video') return t('The video');
  return count > 1 ? t('Image {n}', { n: m.position + 1 }) : t('The image');
}

const TARGET_WORD: Record<CorrectionProposal['target'], string> = {
  caption: 'Caption',
  image_overlay: 'Text on the image',
  video_subtitle: 'Video subtitles',
  image_repair: 'Picture repair',
  video_repair: 'Video repair',
};
export const correctionWord = (target: CorrectionProposal['target'], t: Tx = plainTx): string => t(TARGET_WORD[target]);

/**
 * "Not assessed" lines of a part, each reason once (15 Dec 2026: one sentence printed 8 to 10 times,
 * one copy per rule). The rules a reason covers follow it, so nothing is lost: "… (rules R1, R2)".
 */
export function gapLines(gaps: readonly { reason: string; rule_id?: string | null }[], t: Tx = plainTx): string[] {
  const byReason = new Map<string, string[]>();
  for (const g of gaps) {
    const ids = byReason.get(g.reason) ?? [];
    if (g.rule_id && !ids.includes(g.rule_id)) ids.push(g.rule_id);
    byReason.set(g.reason, ids);
  }
  return [...byReason].map(([reason, ids]) =>
    ids.length === 0 ? reason : `${reason.replace(/\.\s*$/, '')} (${t(ids.length === 1 ? 'rule' : 'rules')} ${ids.join(', ')}).`);
}
