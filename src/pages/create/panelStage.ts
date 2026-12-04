import type { Creative } from '@/api/creatives';
import type { CheckView } from './useDraftChecks';

/**
 * How far the Create post side panel has opened (the "Create post flow" prototype, 3 Dec 2026):
 * no panel before a draft, a saving panel while it is created, then the checks and versions,
 * the cost once the text has passed, and the preview only once an image is being made.
 */
export type PanelStage = 'none' | 'saving' | 'draft' | 'passed' | 'preview';
export type PanelCard = 'preview' | 'cost' | 'checks' | 'versions';

export function panelStage(s: { hasDraft: boolean; creating: boolean; textPassed: boolean; previewOpen: boolean }): PanelStage {
  if (!s.hasDraft) return s.creating ? 'saving' : 'none';
  if (s.previewOpen) return 'preview';
  return s.textPassed ? 'passed' : 'draft';
}

const CARDS: Record<PanelStage, PanelCard[]> = {
  none: [],
  saving: [],
  draft: ['checks', 'versions'],
  passed: ['checks', 'versions', 'cost'],
  preview: ['preview', 'cost', 'checks', 'versions'],
};

/** The panel's cards, top to bottom. */
export const panelCards = (stage: PanelStage): PanelCard[] => CARDS[stage];

/** The brief passed, and the caption and the words on the image too when the version has them. */
export function textPassed(checks: CheckView[], creative: Pick<Creative, 'caption' | 'image_text'>, editing: boolean): boolean {
  if (editing) return false;
  const needed: CheckView['kind'][] = ['brief'];
  if (creative.caption?.trim()) needed.push('text');
  if (creative.image_text?.trim()) needed.push('image_text');
  return needed.every((kind) => checks.some((c) => c.kind === kind && c.variant === 'done'));
}
