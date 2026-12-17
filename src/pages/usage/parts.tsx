import type { ReactElement } from 'react';
import { fmtUsd, type Attempt, type AttemptOutcome, type AttemptStatus } from '@/api/usage';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { plainTx, type Tx } from '@/pages/create/tx';

const STATUS: Record<AttemptStatus, [string, BadgeVariant]> = {
  RESERVED: ['Reserved, not billed yet', 'brand'],
  CONFIRMED: ['Confirmed', 'done'],
  REFUNDED: ['Refunded', 'neutral'],
  FAILED: ['Failed', 'blocked'],
  UNKNOWN: ['Billing unknown', 'waiting'],
};

/** Billing state of one attempt, in words. */
export function AttemptStatusBadge({ value }: { value: AttemptStatus }): ReactElement {
  const [label, variant] = STATUS[value];
  return <Badge variant={variant}>{label}</Badge>;
}

export const OUTCOME_LABEL: Record<AttemptOutcome, string> = {
  USED: 'Used in the post',
  REJECTED_BY_VALIDATION: 'Rejected by validation',
  REPLACED: 'Replaced by a later attempt',
  DISCARDED: 'Discarded by the user',
  NO_OUTPUT: 'No output',
};

/** "Image · 2048 px" or "Video · 1080p · 8 s · with audio". */
export const settingsOf = (a: Pick<Attempt, 'kind' | 'settings'>, t: Tx = plainTx): string => [
  a.kind === 'video' ? t('Video') : t('Image'),
  a.settings.resolution,
  a.settings.count > 1 ? t('{n} images', { n: a.settings.count }) : null,
  a.settings.duration_s != null ? `${a.settings.duration_s} s` : null,
  a.kind === 'video' ? (a.settings.audio ? t('with audio') : t('no audio')) : null,
].filter(Boolean).join(' · ');

/** What the provider billed for one attempt, never a guess presented as a bill. */
export function billedText(a: Pick<Attempt, 'status' | 'confirmed' | 'refunded'>, t: Tx = plainTx): string {
  if (a.status === 'RESERVED') return t('Not billed yet');
  if (a.status === 'UNKNOWN' || a.confirmed == null) return t('Not confirmed');
  return fmtUsd(a.confirmed);
}

/** Where a post's page is: a checked client post (validation only) or an AI draft. */
export const postHref = (a: Pick<Attempt, 'creative_id' | 'workflow'>): string =>
  a.workflow === 'VALIDATION_ONLY' ? `/marketing/create/check/${encodeURIComponent(a.creative_id)}` : `/marketing/create/${encodeURIComponent(a.creative_id)}`;

/* ---------- CSV statement ---------- */

/** One CSV cell: quoted, with formula-leading text neutralised so a spreadsheet never runs it. */
export function csvCell(value: string | number | null): string {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** The statement for the attempts shown: every amount kept in its own labelled column. */
export function attemptsCsv(rows: Attempt[], t: Tx = plainTx): string {
  const head = [t('Date (UTC)'), t('Attempt'), t('Post'), t('Version'), t('Workflow'), t('Model'), t('Settings'), t('Billing status'), t('Estimated USD'), t('Confirmed USD'), t('Refunded USD'), t('Reconciled (UTC)'), t('Outcome')];
  const lines = rows.map((a) => [
    a.created_at, a.attempt_id, a.creative_id, a.creative_version, a.workflow === 'VALIDATION_ONLY' ? t('Validation only (AI fix)') : t('Create with AI'),
    a.model_label, settingsOf(a, t), t(STATUS[a.status][0]), a.estimated, a.confirmed ?? '', a.refunded ?? '', a.reconciled_at ?? '', t(OUTCOME_LABEL[a.outcome]),
  ].map(csvCell).join(','));
  return [head.map(csvCell).join(','), ...lines].join('\r\n');
}
