import { isApiError } from '@/api/errors';
import { coveredAccounts, type ApprovalHistory, type ApprovalRead } from '@/api/approvals';
import type { BatchRefusal, PublicationBatchCreate } from '@/api/publicationBatches';
import type { PublicationCreate, PublicationReschedule, PublicationSummary } from '@/api/publications';
import type * as S from '@/api/schemas.gen';
import type { BadgeVariant } from '@/components/ui/Badge';
import { staleWord } from '@/pages/approvals/reviewRules';
import { plainReason, type WhenShown } from './pubList';
import { translate, type Vars } from '@/i18n/translate';

/** The `t` of useT(); English when none is given, so the rules and their tests read as before. */
type Say = (text: string, vars?: Vars) => string;
const english: Say = (text, vars) => translate('en', text, vars);

/**
 * The words and rules of publishing one approved post (NRC-14, NRC-49): what the publish form
 * sends, how a publication's status reads, which actions its state allows and what each
 * refusal says. Pure functions, so the pages stay thin.
 */

/** The kinds of post in words, the same words as the Connected accounts page. */
const KIND_WORD: Record<S.ContentType, string> = {
  text: 'Text', image: 'Image', multi_image: 'Several images', video: 'Video', short_video: 'Short video', story: 'Story', link: 'Link',
};

/**
 * A publication's post in words a person can scan: its kind, a short id and the version. A long
 * id (a UUID) is cut to its first 8 characters; GET /publications sends no caption or title.
 */
export function publicationName(p: Pick<PublicationSummary, 'creative_id' | 'creative_version' | 'content_type'>, t: Say = english): string {
  return t('{kind} {id} · version {n}', { kind: t(publicationKind(p)), id: shortId(p.creative_id), n: p.creative_version });
}

/** "Image post": the kind of post in words. */
export const publicationKind = (p: Pick<PublicationSummary, 'content_type'>): string => `${KIND_WORD[p.content_type] ?? p.content_type} post`;

/** A long id (a UUID) cut to its first 8 characters; a short id stays whole. */
export const shortId = (id: string): string => (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id) ? id.slice(0, 8) : id);

/** What a person reads when the approval ran out, for a refused request and for a BLOCKED publication alike. */
export const BLOCKED_EXPIRED = 'Blocked: the approval has expired. Nothing was sent to Meta. Get a new approval.';

/**
 * A message from the rules above in the chosen language. A message with a name or a reason inside
 * is matched to its pattern and filled again; a message from the API (or anything unknown) stays as it is.
 */
export function translateMessage(t: Say, m: string): string {
  const exact = t(m);
  if (exact !== m) return exact;
  let r = /^Blocked: the approval no longer covers the post \((.*)\)\. Nothing was sent to Meta\. Get a new approval\.$/.exec(m);
  if (r) return t('Blocked: the approval no longer covers the post ({reasons}). Nothing was sent to Meta. Get a new approval.', { reasons: r[1].split(', ').map((x) => t(x)).join(', ') });
  r = /^Blocked: the account cannot publish now \((.*)\)\. An administrator reconnects it on the Connected accounts page\.$/.exec(m);
  if (r) return t('Blocked: the account cannot publish now ({state}). An administrator reconnects it on the Connected accounts page.', { state: r[1] });
  r = /^Blocked: this network does not take (.*) posts from this app yet\.$/.exec(m);
  if (r) return t('Blocked: this network does not take {type} posts from this app yet.', { type: r[1] });
  r = /^(.*) This post already has a publication\.$/.exec(m);
  if (r) return t('{message} This post already has a publication.', { message: r[1] });
  r = /^Blocked: (.*)\. Nothing was sent to Meta\.$/.exec(m);
  if (r) return t('Blocked: {why}. Nothing was sent to Meta.', { why: t(r[1]) });
  return m;
}

type Shown = Pick<PublicationSummary, 'state' | 'state_code' | 'simulated'>;

/** The status in a word; the colour (tone) never stands alone. */
export function publicationStatus(p: Shown): { word: string; tone: BadgeVariant } {
  if (p.state === 'PUBLISHED' && p.simulated) return { word: 'Published in the simulator', tone: 'waiting' };
  const table: Record<S.PublicationState, { word: string; tone: BadgeVariant }> = {
    QUEUED: { word: 'Queued', tone: 'waiting' },
    SCHEDULED: { word: 'Scheduled', tone: 'brand' },
    VALIDATING: { word: 'Checking', tone: 'brand' },
    SUBMITTING: { word: 'Sending to Meta', tone: 'brand' },
    PROCESSING: { word: 'Meta is processing it', tone: 'brand' },
    PUBLISHED: { word: 'Published', tone: 'done' },
    FAILED: { word: 'Failed', tone: 'blocked' },
    CANCELLED: { word: 'Cancelled', tone: 'neutral' },
    BLOCKED: { word: 'Blocked', tone: 'blocked' },
    UNKNOWN: { word: 'Outcome unknown', tone: 'waiting' },
  };
  return table[p.state];
}

const sentence = (s: string): string => s.trim().replace(/\.+$/, '');

/** Why a BLOCKED publication was not sent, in words; null for any other state. */
export function publicationBlocked(p: Pick<PublicationSummary, 'state' | 'state_code' | 'state_message'>): string | null {
  if (p.state !== 'BLOCKED') return null;
  if (p.state_code === 'APPROVAL_NOT_FRESH') return BLOCKED_EXPIRED;
  return `Blocked: ${sentence(p.state_message || 'a check refused to send it')}. Nothing was sent to Meta.`;
}

/** The reason under a row that was not sent ("Why: …"), without repeating the status word; undefined when there is none to give. */
export function publicationWhy(p: Pick<PublicationSummary, 'state' | 'state_code' | 'state_message'>, t: Say = english): string | undefined {
  const said = publicationBlocked(p) ?? (p.state === 'FAILED' || p.state === 'UNKNOWN' ? plainReason(p.state_message ?? '') : '');
  const words = translateMessage(t, said).replace(/^(Blocked|Bloquead[oa]):\s*/, '');
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : undefined;
}

/** When a publication went out, is set to, or was due. "As soon as possible" only while it still waits to go. */
export function publicationWhen(p: Pick<PublicationSummary, 'state' | 'published_at' | 'scheduled_local_time' | 'timezone' | 'dispatch_at'>): WhenShown {
  if (p.published_at) return { kind: 'published', at: p.published_at };
  if (p.scheduled_local_time) return { kind: 'planned', time: p.scheduled_local_time.replace('T', ' ').slice(0, 16), zone: p.timezone ?? '' };
  if (p.state === 'PUBLISHED') return { kind: 'unknown' };
  if (p.state === 'CANCELLED') return { kind: 'not-sent' };
  if (p.state === 'FAILED' || p.state === 'BLOCKED' || p.state === 'UNKNOWN') return { kind: 'due', at: p.dispatch_at };
  return { kind: 'asap' };
}

/** What a person can do with a publication in its state (the backend decides again). */
export function actionsFor(p: Pick<PublicationSummary, 'state'>): { retry: boolean; reconcile: boolean; cancel: boolean; reschedule: boolean } {
  const waiting = p.state === 'QUEUED' || p.state === 'SCHEDULED';
  const stopped = p.state === 'FAILED' || p.state === 'BLOCKED';
  // Nothing has been sent while it is still being checked, so it can be withdrawn too (the backend's CANCELLABLE).
  const checking = p.state === 'VALIDATING';
  return { retry: stopped, reconcile: p.state === 'UNKNOWN', cancel: waiting || stopped || checking, reschedule: waiting };
}

export type Publishable =
  | { ok: true; approval: ApprovalRead }
  | { ok: false; reason: 'EXPIRED' | 'NOT_APPROVED' }
  | { ok: false; reason: 'CHANGED'; stale: S.StaleReason[] };

/** The effective approval of a post, if it can be published now. It is the newest decision in the history. */
export function publishableApproval(h: ApprovalHistory): Publishable {
  const e = h.effective;
  if (e.state === 'APPROVED' && e.fresh) {
    const approval = h.items.find((a) => a.approval_id === e.approval_id);
    if (approval?.decision === 'APPROVE') return { ok: true, approval };
    return { ok: false, reason: 'NOT_APPROVED' };
  }
  if (e.state === 'STALE' || e.state === 'APPROVED') {
    return e.stale_reasons.includes('EXPIRED') && e.stale_reasons.length === 1
      ? { ok: false, reason: 'EXPIRED' }
      : { ok: false, reason: 'CHANGED', stale: e.stale_reasons };
  }
  return { ok: false, reason: 'NOT_APPROVED' };
}

/** The time zones offered for a set time (IANA names, as the API takes them). */
export const TIMEZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Asia/Kolkata', 'UTC'];

/** The person's own zone when it is one of those offered, else New York. */
export function defaultZone(): string {
  try {
    const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return TIMEZONES.includes(own) ? own : 'America/New_York';
  } catch {
    return 'America/New_York';
  }
}

/** When to send: now, or a wall-clock time in a time zone (the zone decides the real moment). */
export type When = { when: 'now' } | { when: 'later'; localTime: string; timezone: string };

/** "2026-12-10T09:30" from the date-time input becomes the wall-clock time the API takes, with seconds and no offset. */
const wall = (t: string): string => (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(t) ? `${t}:00` : t);

export function scheduleProblem(w: When): string | null {
  if (w.when === 'now') return null;
  if (!w.localTime) return 'Choose the date and time.';
  if (!w.timezone) return 'Choose the time zone.';
  return null;
}

export function buildReschedule(w: When): PublicationReschedule {
  return w.when === 'now' ? { publish_now: true } : { publish_now: false, scheduled_local_time: wall(w.localTime), timezone: w.timezone };
}

/**
 * What kind of post an approval is: a text post format (API #95) is text; several images when its
 * manifest lists them (NRC-32, API #100); else an image post when it has an image, else text.
 */
export function contentTypeOf(m: { placement?: { post_format: string } | null; asset?: { asset_id: string } | null; assets?: { asset_id: string }[] | null }): 'multi_image' | 'image' | 'text' {
  if (m.placement?.post_format === 'text') return 'text';
  if ((m.assets?.length ?? 0) > 1) return 'multi_image';
  return m.asset ? 'image' : 'text';
}

/** "Image post", "Text post", or "3 images" for a multi-image post. */
export function kindOfPost(m: { asset?: { asset_id: string } | null; assets?: { asset_id: string }[] | null }, t: Say = english): string {
  const kind = contentTypeOf(m);
  return kind === 'multi_image' ? t('{n} images', { n: m.assets?.length ?? 0 }) : kind === 'image' ? t('Image post') : t('Text post');
}

/**
 * The request for one approved post. The approval covers one account, so that is the account it
 * goes to. A text post (API #95) goes out as text with no asset_id; an image post with its image.
 */
export function buildCreate(a: ApprovalRead, w: When): PublicationCreate {
  const accountId = a.manifest.placement.channel_account_id;
  if (!accountId) throw new Error('The approval names no channel account.');
  return { ...postOf(a, w), channel_account_id: accountId };
}

/** Everything a publish sends but the account(s). */
function postOf(a: ApprovalRead, w: When): Omit<PublicationCreate, 'channel_account_id'> {
  const kind = contentTypeOf(a.manifest);
  const asset = kind === 'image' ? a.manifest.asset?.asset_id : undefined;
  return {
    ...buildReschedule(w),
    // Only a checked client post names its kind (API #99): an API before #99 refuses fields it does not know.
    ...(a.creative_kind === 'client_creative' ? { creative_kind: 'client_creative' as const } : {}),
    creative_id: a.creative_id,
    creative_version: a.creative_version,
    approval_id: a.approval_id,
    approval_manifest_hash: a.manifest_sha256,
    content_type: kind,
    // Several images go out exactly as approved, in that order; anything else is APPROVAL_MISMATCH (#100).
    ...(kind === 'multi_image' ? { asset_ids: a.manifest.assets?.map((x) => x.asset_id) } : asset ? { asset_id: asset } : {}),
  };
}

/** The accounts an approval covers, in the reviewer's order (#93's list, else its one account). */
export const approvedAccounts = (a: ApprovalRead): string[] => coveredAccounts(a.manifest, a.channel_account_ids);

/**
 * One publish to several accounts (#93): the approved accounts, less any the person dropped after
 * a refusal. Throws when none is left, because the API needs at least one.
 */
export function buildBatch(a: ApprovalRead, w: When, dropped: readonly string[] = []): PublicationBatchCreate {
  const accounts = approvedAccounts(a).filter((id) => !dropped.includes(id));
  if (accounts.length === 0) throw new Error('No account is left to send to.');
  return { ...postOf(a, w), channel_account_ids: accounts };
}

/** Why the API refused one account of a batch, in words; the API's own message comes first. */
export function refusalWord(r: Pick<BatchRefusal, 'reason' | 'message'>, t: Say = english): string {
  if (r.reason === 'APPROVAL_NOT_FRESH') return t(BLOCKED_EXPIRED);
  const fallback: Record<string, string> = {
    ACCOUNT_NOT_AVAILABLE: 'This account is not connected, or you cannot publish to it.',
    ACCOUNT_NOT_COVERED: 'The approval does not cover this account.',
    PUBLICATION_EXISTS: 'This version already has a publication on this account.',
    MEDIA_ITEMS_NOT_SUPPORTED: 'Not available: this account does not take several images in one post.',
    ACCOUNT_FORMAT_NOT_SUPPORTED: 'Not available: this account does not take this kind of post.',
  };
  return r.message.trim() || t(fallback[r.reason] || 'This account cannot take the post.');
}

export interface PublishProblem {
  message: string;
  /** The request id to quote to the team. */
  reference?: string;
  /** The approval ran out: the post needs a new approval. */
  expired: boolean;
  /** The publication must be loaded again before trying anything else. */
  reload: boolean;
  /** A publication that already exists for this post (PUBLICATION_EXISTS). */
  existing?: string;
}

/** What to tell the person when a publishing request is refused. A 403 is shown, never a sign-out. */
export function publishProblem(e: unknown): PublishProblem {
  if (!isApiError(e)) return { message: 'That did not work. Try again.', expired: false, reload: false };
  const d = (e.details ?? {}) as { reason?: string; stale_reasons?: S.StaleReason[]; publication_id?: string; residual_risk?: string };
  const base = { reference: e.requestId, expired: false, reload: false };
  if (e.code === 'PUBLICATION_NOT_ALLOWED' && d.reason === 'APPROVAL_NOT_FRESH') {
    const reasons = d.stale_reasons ?? [];
    if (!reasons.length || reasons.includes('EXPIRED')) return { ...base, message: BLOCKED_EXPIRED, expired: true };
    return { ...base, message: `Blocked: the approval no longer covers the post (${reasons.map(staleWord).join(', ')}). Nothing was sent to Meta. Get a new approval.` };
  }
  if (e.code === 'PUBLICATION_NOT_ALLOWED' && d.reason === 'CONTENT_TYPE_MISMATCH') {
    return { ...base, reload: true, message: 'Blocked: the kind of post did not fit the draft (a text post goes out as text, and only a text post does). Nothing was sent to Meta. Reload the page, then try again.' };
  }
  if (e.code === 'PUBLICATION_NOT_ALLOWED' && d.reason === 'CONTENT_TYPE_NOT_APPROVED') {
    // API #117: a feed approval sent as a Story, or the other way round.
    return { ...base, message: 'Blocked: the approval is for another post format (feed or Story). Nothing was sent to Meta. Publish it as the approved format, or get an approval for this one.' };
  }
  switch (e.code) {
    case 'VERSION_CONFLICT':
      return { ...base, reload: true, message: 'Someone changed this publication first, so nothing was done. It has been loaded again: check it, then decide if it still needs you.' };
    case 'PRECONDITION_REQUIRED':
      return { ...base, reload: true, message: 'The page did not have the version of this publication, so nothing was done. It has been loaded again: try once more.' };
    case 'PUBLICATION_STATE_CONFLICT':
      return { ...base, reload: true, message: `${e.message}${d.residual_risk ? ` ${d.residual_risk}` : ''}` };
    case 'PUBLICATION_EXISTS':
      return { ...base, existing: d.publication_id, message: `${e.message} This post already has a publication.` };
    default:
      if (e.status === 428) return { ...base, reload: true, message: 'The page did not have the version of this publication, so nothing was done. It has been loaded again: try once more.' };
      if (e.status === 403) return { ...base, message: 'Your account cannot do this.' };
      return { ...base, message: e.message };
  }
}

/** Reconcile has its own refusal: no Meta id on record means a person must look at the Page. */
export function reconcileProblem(e: unknown): string {
  if (isApiError(e) && e.code === 'RECONCILE_NEEDS_REVIEW') {
    return 'No Meta post id is on record, so it cannot be looked up. Check the Facebook Page yourself, then say what you found.';
  }
  return publishProblem(e).message;
}


const detailText = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * Why the publish check refused this account, with the way forward; null when the post may go.
 * Scheduling runs the same check, so a refusal here would be refused there too.
 */
export function publishCheckWord(r: S.PublishCheckRead): string | null {
  if (r.allowed || !r.reason) return null;
  const d = r.details;
  switch (r.reason) {
    case 'ACCOUNT_NOT_FOUND': return 'Blocked: this account no longer exists in this organisation.';
    case 'ROLE_NOT_ALLOWED': return 'Blocked: your role can no longer publish here. Ask an administrator.';
    case 'STUDY_NOT_ALLOWED': return 'Blocked: you no longer have access to this post\'s study. Ask an administrator.';
    case 'ACCOUNT_NOT_IN_SET': return 'Blocked: this account is in no social set, so nobody can publish to it. An administrator puts it in a set on the Social sets page.';
    case 'GROUP_PERMISSION_MISSING': return d.permission === 'view'
      ? 'Blocked: your access groups can only view this account\'s social set, not publish to it. Ask an administrator to give one of your groups publish on that set.'
      : 'Blocked: none of your access groups may publish to this account\'s social set. Ask an administrator to give one of your groups publish on that set.';
    case 'ACCOUNT_NOT_PUBLISHABLE': return `Blocked: the account cannot publish now${detailText(d.state) ? ` (${detailText(d.state)})` : ''}. An administrator reconnects it on the Connected accounts page.`;
    case 'CAPABILITY_CHANGED': return 'Blocked: what this network allows changed after the post was scheduled. Get it approved and schedule it again.';
    case 'CONTENT_TYPE_NOT_AVAILABLE': return detailText(d.content_type) === 'multi_image'
      ? 'Not available: this network does not take several images in one post from this app yet.'
      : `Blocked: this network does not take ${detailText(d.content_type) || 'these'} posts from this app yet.`;
  }
}
