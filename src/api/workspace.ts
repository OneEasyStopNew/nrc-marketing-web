import { z } from 'zod';
import { stagingLabel } from '@/lib/utils';
import { ApiError, isApiError } from './errors';
import { http, requestWithMeta } from './http';
import * as S from './schemas.gen';
// Read like the publications page: a missing batch_id (an API before #93) reads as null.
import { PublicationReadSchema } from './publications';

/**
 * Media, rules, approvals, publications, social accounts and team members.
 *
 * PROPOSED CONTRACTS. None of these endpoints is in contracts/openapi.json yet
 * (NRC-8, NRC-12, NRC-13/14/15 and membership are not built). The shapes here
 * are the frontend's proposal for Dinesh, documented in docs/contracts/workspace.md.
 * In simulation the fake API serves them from the local dummy data; against
 * the real API they answer 405/501 and the pages say "not available yet".
 *
 * Responses are checked against these schemas like every other response, and
 * the types come from them. When the backend publishes these endpoints, they
 * move into openapi.json and the generated schemas replace these.
 *
 * `& Record<string, unknown>` on row types: Astryx Table takes rows of that type.
 */

const newKey = (prefix: string): string => `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
const isoDateTime = z.iso.datetime({ offset: true });
type Row<S extends z.ZodType> = z.infer<S> & Record<string, unknown>;

/* ---------- Drafts list (dashboard and pickers) ---------- */

export const DraftValidation = z.enum(['NOT_RUN', 'PASS', 'FAIL', 'NEEDS_REVIEW', 'STALE', 'RUNNING']);
export type DraftValidation = z.infer<typeof DraftValidation>;
export const ReviewState = z.enum(['NOT_SUBMITTED', 'PENDING', 'APPROVED', 'CHANGES_REQUESTED', 'REJECTED', 'STALE']);
export type ReviewState = z.infer<typeof ReviewState>;

const DraftSummarySchema = z.object({
  id: z.string(),
  study_id: z.string(),
  study_title: z.string().transform(stagingLabel),
  version: z.number().int(),
  prompt_preview: z.string(),
  /** The start of the caption; absent or null while the post has none, and the list then shows the brief. */
  caption_preview: z.string().nullable().optional(),
  updated_at: isoDateTime,
  // Optional until the backend sends it: the list then shows no created date and cannot sort by it.
  created_at: isoDateTime.optional(),
  created_by: z.string(),
  validation: DraftValidation,
  review: ReviewState,
  has_image: z.boolean(),
});
export type DraftSummary = Row<typeof DraftSummarySchema>;

/**
 * A search of the drafts, one page at a time (POST /creatives/search).
 * A POST, not a GET: the search text can hold words of a prompt, and a GET
 * would put it in the web address and in server logs (OR-102).
 */
export const DRAFT_SORTS = ['updated_at', 'created_at', 'prompt_preview'] as const;
export type DraftSort = (typeof DRAFT_SORTS)[number];
export interface DraftQuery {
  /** Only drafts whose latest check is one of these. Empty or left out: any. */
  validation?: DraftValidation[];
  review?: ReviewState[];
  study_id?: string;
  created_by?: string;
  /** YYYY-MM-DD, both ends included, in the organisation's time zone. */
  updated_from?: string;
  updated_to?: string;
  created_from?: string;
  created_to?: string;
  /** Words in the brief, the study name or the person who made it. */
  q?: string;
  sort: DraftSort;
  direction: 'asc' | 'desc';
  /** From 1. */
  page: number;
  /** 10, 20, 30 or 50. */
  page_size: number;
}
const DraftPageSchema = z.object({
  items: z.array(DraftSummarySchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  page_size: z.number().int().positive(),
  /** How many drafts match every filter except `validation`, per check result: the tab and summary counts. */
  counts: z.partialRecord(DraftValidation, z.number().int().nonnegative()),
});
export type DraftPage = z.infer<typeof DraftPageSchema>;

/* ---------- Media library (NRC-18) ---------- */

export const MediaStatus = z.enum(['AVAILABLE', 'PENDING_CHECK', 'BLOCKED', 'EXPIRED']);
export type MediaStatus = z.infer<typeof MediaStatus>;

/**
 * A file in the simulation's own media list, kept only so the sim-only
 * "Remove from library" route and seeded data still work. The real library is
 * MediaItem from GET /media (api/assets.ts); uploads are in api/uploads.ts.
 */
export interface MediaAsset {
  asset_id: string;
  name: string;
  kind: 'image' | 'video';
  origin: 'generated' | 'uploaded' | 'stock';
  mime_type: string;
  width_px: number;
  height_px: number;
  size_bytes: number;
  duration_s: number | null;
  created_at: string;
  created_by: string;
  status: MediaStatus;
  /** Why it is blocked or pending, for the person who must act. */
  status_reason: string | null;
  rights: { source: string; licence: string; expires_at: string | null; people_shown: boolean; consent_on_file: boolean };
  tags: string[];
  used_in: number;
  /** Short-lived link to show the file; never stored. */
  preview_url: string | null;
}

/* ---------- Approvals (NRC-12 / NRC-23 full scope) ---------- */

const ApprovalRequestSchema = z.object({
  approval_id: z.string(),
  creative_id: z.string(),
  creative_version: z.number().int(),
  study_title: z.string().transform(stagingLabel),
  caption: z.string(),
  prompt: z.string(),
  channel_label: z.string(),
  submitted_by: z.string(),
  /** The submitter's name when the tenant has one set (API approval search); null or left out: look it up. */
  submitted_by_name: z.string().nullable().optional(),
  submitted_at: isoDateTime,
  due_at: isoDateTime.nullable(),
  state: ReviewState,
  validation: z.object({
    outcome: z.enum(['PASS', 'FAIL', 'NEEDS_REVIEW']),
    is_current: z.boolean(),
    run_id: z.string(),
    open_findings: z.number().int(),
  }),
  decided_by: z.string().nullable(),
  decided_at: isoDateTime.nullable(),
  reason: z.string().nullable(),
  /** The submitter: governance forbids approving your own work. */
  is_own: z.boolean(),
  /**
   * The latest decision is an approval the reviewer marked "Post for ad" (API #81). Read as false
   * when an API from before #81 leaves it out, so the queue still loads during the rollout.
   */
  post_for_ad: z.boolean().default(false),
});
export type ApprovalRequest = Row<typeof ApprovalRequestSchema>;

/** The review queue, one page at a time (POST /approvals/search; why POST: see DraftQuery). */
export const APPROVAL_SORTS = ['submitted_at', 'due_at', 'creative_id'] as const;
export type ApprovalSort = (typeof APPROVAL_SORTS)[number];
/** A request's check: its outcome, or STALE when it was made for an older version. */
export const ApprovalCheck = z.enum(['PASS', 'FAIL', 'NEEDS_REVIEW', 'STALE']);
export type ApprovalCheck = z.infer<typeof ApprovalCheck>;
export interface ApprovalQuery {
  /** Only requests in one of these states. Empty or left out: any. */
  state?: ReviewState[];
  validation?: ApprovalCheck[];
  /** YYYY-MM-DD, both ends included. */
  submitted_from?: string;
  submitted_to?: string;
  /** Leave out requests the signed-in person submitted (they cannot decide on them). */
  exclude_own?: boolean;
  /** Only requests due before this moment (ISO date and time): the past-due count. */
  due_before?: string;
  /** Only requests decided on or after this day (YYYY-MM-DD). */
  decided_from?: string;
  /** Words in the post id, the caption, the study or the person who submitted it. */
  q?: string;
  sort: ApprovalSort;
  direction: 'asc' | 'desc';
  page: number;
  page_size: number;
}
const ApprovalPageSchema = z.object({
  items: z.array(ApprovalRequestSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  page_size: z.number().int().positive(),
  /** How many requests match every filter except `state`, per state: the tab numbers. */
  counts: z.partialRecord(ReviewState, z.number().int().nonnegative()),
});
export type ApprovalPage = z.infer<typeof ApprovalPageSchema>;

export type Decision = 'APPROVE' | 'REQUEST_CHANGES' | 'REJECT';

/* ---------- Social sets and accounts (NRC-13, NRC-31; eight channels NRC-39) ---------- */

export const AccountState = z.enum(['CONNECTED', 'PERMISSION_MISSING', 'PENDING_APP_REVIEW', 'EXPIRED', 'REVOKED', 'TEST_ONLY', 'DISCONNECTED']);
export type AccountState = z.infer<typeof AccountState>;
/** The eight networks NRC-39 covers. What each account can do comes from the backend, never from this list. */
export const SocialChannel = z.enum(['facebook', 'instagram', 'threads', 'tiktok', 'linkedin', 'youtube', 'pinterest', 'snapchat']);
export type SocialChannel = z.infer<typeof SocialChannel>;
/** Details a network needs before it accepts a post (proposed). */
export const RequiredField = z.enum(['title', 'privacy', 'ai_disclosure']);
export type RequiredField = z.infer<typeof RequiredField>;

/** A brand or region group of accounts, with who may use it and how many accounts it may hold (proposed, NRC-31). */
const SocialSetSchema = z.object({
  social_set_id: z.string(),
  name: z.string(),
  region: z.string(),
  account_limit: z.number().int(),
  account_count: z.number().int(),
  access_groups: z.array(z.string()),
});
export type SocialSet = Row<typeof SocialSetSchema>;

const SocialAccountSchema = z.object({
  account_id: z.string(),
  social_set_id: z.string(),
  channel: SocialChannel,
  name: z.string(),
  handle: z.string(),
  state: AccountState,
  state_reason: z.string().nullable(),
  permissions: z.array(z.string()),
  connected_by: z.string(),
  connected_at: isoDateTime,
  expires_at: isoDateTime.nullable(),
  /** Formats this account can post now, e.g. "Feed image", "Reel", "Short", "Pin". */
  formats: z.array(z.string()),
  /** Longest caption the network accepts, in characters; null when it has no caption. */
  caption_max: z.number().int().nullable(),
  /** API: the backend posts it. MANUAL: no publishing API, so the post is handed off to post by hand. */
  publish_mode: z.enum(['API', 'MANUAL']),
  /** Details this network needs with each post. */
  required_fields: z.array(RequiredField),
});
export type SocialAccount = Row<typeof SocialAccountSchema>;

/* ---------- Publications (NRC-14 / NRC-15) ---------- */

/** MANUAL: handed off to post by hand; never shown as published. */
export const PublicationState = z.enum(['SCHEDULED', 'QUEUED', 'PROCESSING', 'PUBLISHED', 'PARTIAL', 'FAILED', 'BLOCKED', 'CANCELLED', 'UNKNOWN', 'MANUAL']);
export type PublicationState = z.infer<typeof PublicationState>;

const PublicationSchema = z.object({
  publication_id: z.string(),
  creative_id: z.string(),
  creative_version: z.number().int(),
  study_title: z.string().transform(stagingLabel),
  caption: z.string(),
  /** Wall time in `timezone` ("2026-11-12T09:00"), no offset: the backend resolves it, so daylight-saving changes stay right. */
  publish_at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/).nullable(),
  timezone: z.string(),
  state: PublicationState,
  state_reason: z.string().nullable(),
  /**
   * When the network confirmed the post. Asked of the search on 15 Dec 2026: the backend stores it
   * (and GET /publications/{id} returns it) but POST /publications/search does not send it yet.
   */
  published_at: isoDateTime.nullable().optional(),
  created_by: z.string(),
  created_at: isoDateTime,
  channels: z.array(z.object({
    account_id: z.string(),
    channel: SocialChannel,
    account_name: z.string(),
    /** The format this account receives. */
    format: z.string(),
    state: PublicationState,
    permalink: z.string().nullable(),
    error: z.string().nullable(),
  })),
});
export type Publication = Row<typeof PublicationSchema>;

/**
 * The publications, one page at a time (POST /publications/search; why POST: see DraftQuery).
 * The server puts each post in one view: upcoming (scheduled, queued or sending),
 * attention (failed, partly published, blocked, not confirmed, or any account to
 * post by hand) or history (published or cancelled).
 */
export const PUBLICATION_VIEWS = ['upcoming', 'attention', 'history'] as const;
export type PublicationView = (typeof PUBLICATION_VIEWS)[number];
export const PUBLICATION_SORTS = ['publish_at', 'created_at', 'creative_id'] as const;
export type PublicationSort = (typeof PUBLICATION_SORTS)[number];
export interface PublicationQuery {
  /** Only posts in this view. Left out: every view (the calendar). */
  view?: PublicationView;
  state?: PublicationState[];
  /** Posts that go to at least one account on one of these networks. */
  channel?: SocialChannel[];
  /** YYYY-MM-DD of the wall time, both ends included. */
  publish_from?: string;
  publish_to?: string;
  /** Words in the post id, the caption, the study or an account name. */
  q?: string;
  sort: PublicationSort;
  direction: 'asc' | 'desc';
  page: number;
  page_size: number;
}
const PublicationPageSchema = z.object({
  items: z.array(PublicationSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  page_size: z.number().int().positive(),
  /** How many posts match every filter except `view`, per view: the tab numbers. */
  counts: z.partialRecord(z.enum(PUBLICATION_VIEWS), z.number().int().nonnegative()),
  /** How many matching posts fall on each day (YYYY-MM-DD): the calendar marks. */
  by_day: z.record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.number().int().nonnegative()),
});
export type PublicationPage = z.infer<typeof PublicationPageSchema>;

/** What one account receives, with the details its network needs. */
export interface PublicationTarget {
  account_id: string;
  format: string;
  title?: string;
  privacy?: 'public' | 'followers' | 'private';
  ai_disclosure?: boolean;
}

export interface PublicationRequest {
  creative_id: string;
  creative_version: number;
  targets: PublicationTarget[];
  /** null = publish now. Local wall time; the backend resolves it in `timezone`. */
  publish_at: string | null;
  timezone: string;
}

/* ---------- Team (membership:manage) ---------- */

const MemberSchema = z.object({
  user_id: z.string(),
  name: z.string(),
  email: z.string(),
  roles: z.array(z.enum(['creator', 'reviewer', 'policy_admin', 'publisher', 'admin'])),
  status: z.enum(['ACTIVE', 'INVITED', 'SUSPENDED']),
  /** Null when the API does not say (GET /members has no 2-step field yet): never read as "off". */
  mfa: z.boolean().nullable(),
  last_active_at: isoDateTime.nullable(),
});
export type Member = Row<typeof MemberSchema>;

/**
 * GET /members as the API serves it (API PR "members lookup/list", 15 Dec 2026): pages of
 * people with their name, roles and whether they are active. Email, 2FA and last active are not
 * in it (Cognito holds them), so the list shows the name, the roles and the status.
 */
const ROLES = new Set<string>(MemberSchema.shape.roles.element.options);
const MemberReadSchema = z.object({
  user_sub: z.string(),
  display_name: z.string().nullable(),
  roles: z.array(z.string()),
  is_active: z.boolean(),
  created_at: isoDateTime,
});
const MemberPageSchema = z.object({ items: z.array(MemberReadSchema), total: z.number().int().nonnegative() });
// The simulation's fake API still answers the proposed list (Member[]); the real one answers pages.
const MembersAnswer = z.union([z.array(MemberSchema), MemberPageSchema]);
const toMember = (m: z.infer<typeof MemberReadSchema>): Member => ({
  user_id: m.user_sub,
  name: m.display_name ?? m.user_sub,
  email: '',
  roles: m.roles.filter((r): r is Member['roles'][number] => ROLES.has(r)),
  status: m.is_active ? 'ACTIVE' : 'SUSPENDED',
  mfa: null,
  last_active_at: null,
});
/** Pages of 100, up to this many people: enough for Home's counts and the Studies "changed by". */
const MAX_MEMBER_PAGES = 10;

/**
 * People whose name (or id) matches `q`, one page of up to 20, for a pick-by-name box
 * (GET /members?q=, API #142). The simulation answers the whole list, so it is narrowed here.
 */
async function searchMembers(q: string, signal?: AbortSignal): Promise<Member[]> {
  const text = q.trim();
  const answer = await http.get('/members', MembersAnswer, { query: { ...(text ? { q: text } : {}), page: 1, page_size: 20 }, signal });
  if (!Array.isArray(answer)) return answer.items.map(toMember);
  const low = text.toLowerCase();
  return answer.filter((m) => !low || m.name.toLowerCase().includes(low) || m.user_id.toLowerCase().includes(low)).slice(0, 20);
}

async function allMembers(signal?: AbortSignal): Promise<Member[]> {
  const out: Member[] = [];
  for (let page = 1; page <= MAX_MEMBER_PAGES; page += 1) {
    const answer = await http.get('/members', MembersAnswer, { query: { page, page_size: 100 }, signal });
    if (Array.isArray(answer)) return answer;
    out.push(...answer.items.map(toMember));
    if (out.length >= answer.total || answer.items.length === 0) break;
  }
  return out;
}

/**
 * Accounts for Home's "accounts to fix", read from the connected accounts list (GET
 * /channel-accounts, cursor pages) and shaped like the proposed SocialAccount. GET /accounts was
 * a proposal the API never built; /channel-accounts is in API main.
 */
const MAX_ACCOUNT_PAGES = 5;
const ChannelAccountRow = S.ChannelAccountRead.pick({ id: true, channel: true, name: true, handle: true, state: true, state_reason: true, permissions: true, connected_by: true, connected_at: true, expires_at: true });
const ChannelAccountRows = z.object({ items: z.array(ChannelAccountRow), next_cursor: z.string().nullable() });

async function connectedAccounts(signal?: AbortSignal): Promise<SocialAccount[]> {
  const out: SocialAccount[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_ACCOUNT_PAGES; i += 1) {
    const page = await http.get('/channel-accounts', ChannelAccountRows, { query: { cursor, limit: 100 }, signal });
    for (const a of page.items) {
      // A network this list does not know (X) is left out rather than given a wrong channel.
      const row = SocialAccountSchema.safeParse({
        account_id: a.id, social_set_id: '', channel: a.channel, name: a.name, handle: a.handle ?? '',
        state: a.state, state_reason: a.state_reason, permissions: a.permissions, connected_by: a.connected_by,
        connected_at: a.connected_at, expires_at: a.expires_at, formats: [], caption_max: null, publish_mode: 'API', required_fields: [],
      });
      if (row.success) out.push(row.data);
    }
    if (!page.next_cursor) break;
    cursor = page.next_cursor;
  }
  return out;
}

/* ---------- Activity (dashboards) ---------- */

const ActivityItemSchema = z.object({
  id: z.string(),
  at: isoDateTime,
  actor: z.string(),
  action: z.string(),
  // The target starts with the study's name, shown like every other study name.
  target: z.string().transform(stagingLabel),
  href: z.string().nullable(),
});
export type ActivityItem = Row<typeof ActivityItemSchema>;

/**
 * A search of the activity, one page at a time (POST /activity/search; why POST: see DraftQuery).
 * Proposed 3 Dec 2026 (docs/contracts/workspace.md), so Home lists it in pages, not the last 50.
 */
export interface ActivityQuery {
  /** Words in the person, the action or the item. */
  q?: string;
  /** YYYY-MM-DD, both ends included, in the organisation's time zone. */
  from?: string;
  to?: string;
  sort: 'at';
  direction: 'asc' | 'desc';
  page: number;
  /** 10, 20, 30 or 50. */
  page_size: number;
}
const ActivityPageSchema = z.object({
  items: z.array(ActivityItemSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  page_size: z.number().int().positive(),
});
export type ActivityPage = z.infer<typeof ActivityPageSchema>;

/* ---------- Calls ---------- */

/** A 204 No Content answer. */

/** The proposed workspace endpoints. Every response is checked against its schema. */
export interface WorkspaceApi {
  drafts(signal?: AbortSignal): Promise<DraftSummary[]>;
  searchDrafts(query: DraftQuery, signal?: AbortSignal): Promise<DraftPage>;
  activity(signal?: AbortSignal): Promise<ActivityItem[]>;
  searchActivity(query: ActivityQuery, signal?: AbortSignal): Promise<ActivityPage>;
  // The media list is GET /media in api/assets.ts and uploads are in api/uploads.ts (both in the OpenAPI); remove is still a proposal.
  /**
   * Remove a file from the library: a soft delete (API main, POST /assets/{id}/archive). Hidden
   * from GET /media, nothing is deleted, and restoreMedia brings it back. Needs media:archive;
   * a creator may remove only files they added. 409 ASSET_IN_USE while a draft shows it.
   */
  archiveMedia(id: string, reason?: string | null): Promise<S.ArchiveState>;
  /** Put a removed file back in the library (POST /assets/{id}/restore). Safe to repeat. */
  restoreMedia(id: string): Promise<S.ArchiveState>;
  approvals(signal?: AbortSignal): Promise<ApprovalRequest[]>;
  searchApprovals(query: ApprovalQuery, signal?: AbortSignal): Promise<ApprovalPage>;
  accounts(signal?: AbortSignal): Promise<SocialAccount[]>;
  socialSets(signal?: AbortSignal): Promise<SocialSet[]>;
  publications(signal?: AbortSignal): Promise<Publication[]>;
  searchPublications(query: PublicationQuery, signal?: AbortSignal): Promise<PublicationPage>;
  schedule(body: PublicationRequest): Promise<Publication>;
  /**
   * The version of a post and the time it holds, read once when a person opens it to move or
   * cancel it (GET /publications/{id}). The planner rows have no version, so this is the state
   * the person acts on; the change sends this version, never a newer one.
   */
  pinPublication(id: string, signal?: AbortSignal): Promise<PinnedPublication>;
  /** Cancels the version the person saw (If-Match); 412 when it moved on. */
  cancelPublication(id: string, version: number): Promise<void>;
  /** Moves the version the person saw (If-Match); answers the new wall time and the new version. */
  reschedule(id: string, version: number, publishAt: string, timezone: string): Promise<Pick<Publication, 'publish_at' | 'timezone'> & { version: number }>;
  members(signal?: AbortSignal): Promise<Member[]>;
  /** People matching a name, for a pick-by-name box: up to 20. */
  searchMembers(q: string, signal?: AbortSignal): Promise<Member[]>;
  invite(body: { name: string; email: string; roles: Member['roles'] }): Promise<Member>;
  updateRoles(id: string, roles: Member['roles']): Promise<Member>;
}

const id = encodeURIComponent;

/** A post's version and its time, as GET /publications/{id} answered when the person opened it. */
export interface PinnedPublication { version: number; publish_at: string | null; timezone: string | null }

/** True while the pinned read still holds the time the person saw in the row (to the minute, in the same zone). */
export const pinMatchesRow = (row: Pick<Publication, 'publish_at' | 'timezone'>, pin: PinnedPublication): boolean =>
  (row.publish_at ?? '').slice(0, 16) === (pin.publish_at ?? '').slice(0, 16) && (!pin.timezone || pin.timezone === row.timezone);

/** What the planner says when the post moved on since the person opened it. */
export const POST_CHANGED = 'This post changed since you opened it. Reload the page and try again.';

/** True when a move or cancel was refused because the version the person saw is no longer current. */
export const isStaleChange = (e: unknown): boolean => isApiError(e) && (e.status === 412 || e.status === 428);

/**
 * Moving or cancelling a publication names the version it changes (If-Match: 428 without it, 412
 * when it moved on) and carries an Idempotency-Key, as POST /publications/{id}/reschedule and
 * /cancel require. The version is the one pinned when the person opened the post (pinPublication),
 * so a change someone else made in between is refused, never silently overwritten.
 */
async function changePublication<T extends z.ZodType>(publicationId: string, version: number, command: 'reschedule' | 'cancel', schema: T, body?: unknown): Promise<z.output<T>> {
  try {
    return (await requestWithMeta('POST', `/publications/${id(publicationId)}/${command}`, schema, { body, etag: `"${version}"`, idempotencyKey: newKey(command) })).data;
  } catch (e) {
    // Someone changed it after the person opened it: say so plainly, not the header's name.
    if (isStaleChange(e) && isApiError(e)) {
      throw new ApiError(e.status, { code: e.code, message: POST_CHANGED }, { cause: e });
    }
    throw e;
  }
}

export const workspaceApi: WorkspaceApi = {
  drafts: (signal) => http.get('/creatives', z.array(DraftSummarySchema), { signal }),
  searchDrafts: (query, signal) => http.post('/creatives/search', DraftPageSchema, query, { signal }),
  activity: (signal) => http.get('/activity', z.array(ActivityItemSchema), { signal }),
  searchActivity: (query, signal) => http.post('/activity/search', ActivityPageSchema, query, { signal }),

  archiveMedia: (assetId, reason) => http.post(`/assets/${id(assetId)}/archive`, S.ArchiveState, reason?.trim() ? { reason: reason.trim() } : null),
  restoreMedia: (assetId) => http.post(`/assets/${id(assetId)}/restore`, S.ArchiveState),


  approvals: (signal) => http.get('/approvals', z.array(ApprovalRequestSchema), { signal }),
  searchApprovals: (query, signal) => http.post('/approvals/search', ApprovalPageSchema, query, { signal }),

  accounts: connectedAccounts,
  socialSets: (signal) => http.get('/social-sets', z.array(SocialSetSchema), { signal }),

  publications: (signal) => http.get('/publications', z.array(PublicationSchema), { signal }),
  searchPublications: (query, signal) => http.post('/publications/search', PublicationPageSchema, query, { signal }),
  schedule: async (body) => (await requestWithMeta('POST', '/publications', PublicationSchema, { body, idempotencyKey: newKey('publish') })).data,
  pinPublication: async (publicationId, signal) => {
    const p = await http.get(`/publications/${id(publicationId)}`, PublicationReadSchema, { signal });
    return { version: p.version, publish_at: p.scheduled_local_time, timezone: p.timezone };
  },
  // The answer is a PublicationRead, not a planner row; the planner reloads its list after.
  cancelPublication: async (publicationId, version) => { await changePublication(publicationId, version, 'cancel', PublicationReadSchema); },
  // The contract's PublicationReschedule: wall time with seconds, no offset; the answer is a PublicationRead.
  reschedule: async (publicationId, version, publishAt, timezone) => {
    const local = publishAt.length === 16 ? `${publishAt}:00` : publishAt;
    const p = await changePublication(publicationId, version, 'reschedule', PublicationReadSchema, { publish_now: false, scheduled_local_time: local, timezone });
    return { publish_at: p.scheduled_local_time, timezone: p.timezone ?? timezone, version: p.version };
  },

  members: allMembers,
  searchMembers,
  invite: async (body) => (await requestWithMeta('POST', '/members', MemberSchema, { body, idempotencyKey: newKey('invite') })).data,
  updateRoles: (userId, roles) => http.patch(`/members/${id(userId)}`, MemberSchema, { roles }),
};
