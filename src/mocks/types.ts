import type { Capability, Language, PostFormat, StudySnapshot, TenantMembership } from '@/api/session';
import type { CreativeVersion } from '@/api/creatives';
import type { Schemas } from '@/api/schemas.gen';
import type { ValidationRun } from '@/api/validations';
import type { Creative } from '@/api/creatives';
import type { Attempt, Balance, BillingAlert, PriceList } from '@/api/usage';
import type { GenerationModel } from '@/api/generationModels';
import type { ActivityItem, ApprovalRequest, MediaAsset, Member, Publication, SocialAccount, SocialChannel, SocialSet } from '@/api/workspace';

/**
 * Shape of the local dummy data file `src/mocks/data.ts`.
 *
 * data.ts itself is git-ignored: each developer keeps their own dummy data
 * for local testing, and it never reaches the shared repository. Only these
 * types are committed, so the fake API (mocks/api.ts) and data.ts agree.
 */

export interface Grant {
  roles: Schemas['Role'][];
  capabilities: Capability[];
  /** NRC-65: this tenant runs in one-person mode (an operator setting in the real API). */
  one_person_mode?: boolean;
}

export interface DummyUser {
  /** Picked on the simulation sign-in screen. */
  id: string;
  label: string;
  sub: string;
  user_id: string;
  /** Goes in the simulated ID token (the API never returns it). */
  display_name: string;
  email: string;
  /** Roles and capabilities per tenant id. No entry = not a member. */
  grants: Record<string, Grant>;
  /** The identity provider refuses this account at sign-in (it never reaches the API). */
  signInError?: 'disabled' | 'mfa_required';
  /** Left off the sign-in list for people; automated browsers (tests, guide shots) still see it. */
  hidden?: boolean;
}

/** The link-post fields the API added on 4 Dec 2026 (main 473f95c); optional in dummy data, served as null. */
export type BriefFieldName = 'headline' | 'call_to_action' | 'destination_url' | 'site' | 'audience' | 'visual_instructions';

/** A stored draft plus the tenant that owns it (the API never returns tenant_id in the body). */
export interface MockCreative extends Omit<Creative, BriefFieldName | 'current_version'>, Partial<Pick<Creative, BriefFieldName>> {
  tenant_id: string;
  /** Earlier versions, oldest first (served by GET /creatives/{id}/versions). */
  history?: CreativeVersion[];
}

/**
 * A pretend validation rule for simulation. The fake validator applies these
 * to the brief; they are placeholders, never the real IPB or study rules.
 * - `phrases`: each phrase found is a FAIL finding with its text span.
 * - `min_words`: fewer words than `min_words` → UNABLE_TO_ASSESS.
 */
export interface MockRule {
  rule_id: string;
  rule_version: number;
  gate: Schemas['Gate'];
  mandatory: boolean;
  severity: Schemas['Severity'];
  check: { kind: 'phrases'; phrases: string[] } | { kind: 'min_words'; min_words: number };
  explanation: string;
  /** Why the rule could not be assessed (min_words only). */
  unassessed_reason?: string;
  suggested_correction?: string;
  needs_human_decision?: boolean;
  source: Schemas['SourceReference'];
}

/** A stored image. The fake API serves a labelled placeholder picture as its download link. */
export interface MockAsset extends Omit<Schemas['AssetRead'], 'download_url' | 'download_url_expires_at'> {
  tenant_id: string;
}

/** A stored run plus what the API keeps internally. */
export interface MockValidationRun {
  tenant_id: string;
  creative_id: string;
  /** Epoch ms the run started; the fake API moves it from QUEUED to RUNNING to done over a few seconds. */
  started_ms: number;
  /** The run as it reads once finished. */
  final: ValidationRun;
}

/**
 * A one-click text check (NRC-7 text sets, Firoz's unmerged branch): the brief
 * and caption runs of one version, read together. The runs themselves are
 * ordinary MockValidationRuns.
 */
/** The texts a one-click check reads: the brief, the caption (`text`) and the words on the image. */
export type MockTextKind = 'brief' | 'text' | 'image_text';

export interface MockTextSet {
  text_set_id: string;
  tenant_id: string;
  creative_id: string;
  creative_version: number;
  /** The run for each field the version has text for. */
  runs: { input_kind: MockTextKind; validation_run_id: string }[];
  not_provided: MockTextKind[];
}

/** A pretend generation job. The fake API walks it from queued to done over a few seconds. */
export interface MockJob {
  job_id: string;
  tenant_id: string;
  creative_id: string;
  creative_version: number;
  /** Epoch ms the job started. */
  started_ms: number;
  /** The placeholder picture it ends with. */
  asset: MockAsset;
  /** Epoch ms a stop was asked for (POST /jobs/{id}/cancel); the job then never finishes its picture. */
  cancel_requested_ms?: number;
  /** NRC-10: a video job (absent: an image job). */
  kind?: 'video_generation';
  /** The clip's options of a video job. */
  video?: { duration_seconds: number; aspect_ratio: string; audio: boolean };
  /** The finished picture was put on the draft once; a later image (an upload, NRC-18) is never overwritten by it. */
  applied?: boolean;
}

/** What data.ts must export. Later tickets add their collections here. */
type ApprovedRecords = 'approved_claim_records' | 'required_disclosure_records';
type StudyAdded = 'study_title_source' | 'recruitment_starts_at' | 'recruitment_ends_at';
/**
 * A study snapshot in dummy data. The fields the API added on 4 Dec 2026 are optional: the approved
 * wording records are served as [], the recruitment dates as null, the title source as the default.
 */
export type MockStudy = Omit<StudySnapshot, 'facts' | StudyAdded> & Partial<Pick<StudySnapshot, StudyAdded>> & {
  facts: Omit<StudySnapshot['facts'], ApprovedRecords> & Partial<Pick<StudySnapshot['facts'], ApprovedRecords>>;
};
/** A post format in dummy data: link_fields and refused_fields are optional and served as []; mime_type defaults by channel; has_image is false for text only (postFormats.ts). */
type PostFormatAdded = 'link_fields' | 'refused_fields' | 'mime_type' | 'has_image';
export type MockPostFormat = Omit<PostFormat, PostFormatAdded> & Partial<Pick<PostFormat, PostFormatAdded>>;

export interface MockData {
  /** Real files behind sample uploads, by asset id (a local video, so the player works in simulation). */
  SAMPLE_FILES?: Record<string, string>;
  TENANTS: Record<string, TenantMembership>;
  USERS: DummyUser[];
  /** Study snapshots per tenant id. Missing or [] = no studies configured. */
  STUDIES: Record<string, MockStudy[]>;
  /** Language codes accepted for new drafts. */
  LANGUAGES: Language[];
  POST_FORMATS: MockPostFormat[];
  /** Drafts that exist when the page loads (e.g. one already validated, one for a closed study). */
  CREATIVES: MockCreative[];
  /** Placeholder rules the fake validator applies (NRC-19). */
  VALIDATION_RULES: MockRule[];
  /** Runs that exist when the page loads (e.g. the seeded draft's PASS). */
  VALIDATION_RUNS: MockValidationRun[];
  /** Images that exist when the page loads (NRC-23 final preview). */
  ASSETS: MockAsset[];
  /**
   * Workspace collections per tenant id (NRC-18/20/12/13/14 and team), in the
   * proposed shapes from src/api/workspace.ts. Missing tenant = empty.
   */
  WORKSPACE: Record<string, MockWorkspace>;
  /** Policy bundle version the fake validator reports. */
  POLICY_BUNDLE_VERSION: number;
  /**
   * Tenant ids with no active policy (NRC-20 "Policy setup required"). For these,
   * GET /context reports active_policy: null and GET /policies/active answers
   * 404 NOT_FOUND. Optional so data.ts files without it still compile.
   */
  NO_ACTIVE_POLICY_TENANTS?: readonly string[];
  /**
   * Generation usage per tenant id (NRC-44, proposed contract in api/usage.ts).
   * Missing tenant = balance unavailable and no attempts. Optional so data.ts
   * files without it still compile.
   */
  USAGE?: Record<string, MockUsage>;
  /** The provider price list (NRC-44). */
  PRICES?: PriceList;
  /**
   * What a newly connected account of each network can do in simulation
   * (NRC-39). The real capabilities come from the backend per account.
   */
  /** Image models offered for generation (NRC-21). Missing = no model choice: the default is used. */
  GENERATION_MODELS?: GenerationModel[];
  /** Figures each network reported per account (NRC-46); a missing account reports none. */
  SOCIAL_METRICS?: Record<string, { impressions: number | null; engagements: number | null; video_views: number | null }>;
  CHANNEL_CAPABILITIES?: Record<SocialChannel, Pick<SocialAccount, 'formats' | 'caption_max' | 'publish_mode' | 'required_fields' | 'permissions'>>;
  /**
   * Meta ads per tenant id (NRC-55, proposed contract in api/ads.ts). Missing
   * tenant = no ad account connected. Optional so data.ts files without it still compile.
   */
  ADS?: Record<string, MockAds>;
  /** Fixed values for the simulated post review (NRC-12). Missing = the review routes answer 503. */
  REVIEW_SIM?: MockReviewSim;
  /** Approvals and publications that exist before anyone acts, for the simulated publishing (NRC-14, NRC-49). Missing = none. */
  PUBLISH_SIM?: MockPublishSim;
  /** The simulated Meta connect flow (NRC-13). Missing = connect answers 501, like an API where Meta is not set up. */
  META_SIM?: MockMetaSim;
  /** The simulated Threads, TikTok, LinkedIn and YouTube connect flows (NRC-34 to NRC-37). Missing = their connect answers 501. */
  NETWORK_SIM?: MockNetworkSim;
  /** The simulated ads login and ad account of a social set (NRC-51, API PR #55). Missing = the ads connect answers 501. */
  META_ADS_SIM?: MockMetaAdsSim;
}

/** What the simulated approval review needs that the drafts do not hold. Every value is visibly fake. */
export interface MockReviewSim {
  /** How long an approval stays fresh, in hours (the real API's staging default is 24). */
  validity_hours: number;
  /** Starts every fake manifest hash, so none is taken for a real one. */
  hash_prefix: string;
}

/**
 * What the simulated publishing starts with. The fake review cannot approve a post whose checks are
 * still open, so the posts to publish come with an approval already recorded, some of them older
 * than the approval's validity so the expired case can be seen. Every value is visibly fake.
 */
export interface MockPublishSim {
  /** Approved posts. The approval is for the first connected Facebook account. */
  approvals: { creative_id: string; hours_ago: number }[];
  /** Publications already made on those approvals, to show each state. */
  publications: {
    id: string; creative_id: string; hours_ago: number;
    state: 'PUBLISHED' | 'FAILED' | 'BLOCKED' | 'UNKNOWN' | 'SCHEDULED';
    state_code: string | null; state_message: string | null;
  }[];
}

/** One organisation's Meta ads (NRC-52, NRC-54). Every id, name and amount is visibly fake. */
export interface MockAds {
  /** The backend's ADS_MODE: off (every command 501), simulator (runs labelled Simulated) or live. */
  ads_mode: Schemas['AdControlsRead']['ads_mode'];
  /** The social set new runs belong to. */
  social_set_id: string;
  /** Site key to its label: the backend's ADS_SITE_PRESETS (no endpoint lists them). */
  site_presets: Record<string, string>;
  /** Without may_be_spending and operator_action: the fake server works them out when it answers, as API #96 does. */
  runs: Omit<Schemas['AdRunRead'], 'may_be_spending' | 'operator_action'>[];
  study_settings: Schemas['StudyAdSettingsRead'][];
  /** Spend reports of any set with an ad account; days outside `summary.daily` read as not synced. */
  spend: { summary: Schemas['AdSpendSummaryRead']; campaigns: Schemas['AdCampaignRead'][]; ads: Schemas['AdRead'][] };
}

/** One organisation's generation usage. Amounts are visibly fake simulation values. */
export interface MockUsage {
  balance: Balance;
  attempts: OmitKnown<Attempt, never>[];
  /** Billing alerts (API #122). Left out: the open ones are worked out from the balance. */
  alerts?: BillingAlert[];
  /** Who set the monthly allocation, and when (API #122). */
  allocation_set?: { by: string; at: string };
}

/**
 * Omit for row types that also extend Record<string, unknown> (Astryx Table
 * rows): plain Omit would keep only the index signature and lose every field.
 */
type OmitKnown<T, K extends PropertyKey> = { [P in keyof T as string extends P ? never : P extends K ? never : P]: T[P] };

/** One organisation's dummy workspace. Every name is visibly fake. */
export interface MockWorkspace {
  media: OmitKnown<MediaAsset, 'preview_url'>[];
  /** No longer read (the old /rules screen is gone). Optional so older data.ts files still compile. */
  rules?: unknown[];
  approvals: (OmitKnown<ApprovalRequest, 'is_own' | 'post_for_ad'> & { post_for_ad?: boolean })[];
  /** Brand or region groups of accounts (NRC-31/NRC-39). */
  social_sets: SocialSet[];
  accounts: SocialAccount[];
  publications: Publication[];
  /**
   * The version of each sample post, by publication id, that moving or cancelling it raises
   * (If-Match). Left out: every post starts at version 2. Optional so older data.ts files compile.
   */
  publication_versions?: Record<string, number>;
  members: Member[];
  activity: ActivityItem[];
  /**
   * Rulebook versions for policy administration (NRC-20 on the NRC-4 contract,
   * api/policyAdmin.ts). Optional so data.ts files without it still compile.
   */
  policy_bundles?: MockPolicyBundle[];
  /** Policy source files and the clauses read from them (NRC-20 on NRC-4). Optional. */
  policy_sources?: MockPolicySource[];
  /** Policy file uploads in progress or done. Filled by the fake API; not seeded. */
  policy_uploads?: Schemas['PolicyUploadRead'][];
  /** Picture uploads (NRC-18 on NRC-3). Filled by the fake API; not seeded. */
  media_uploads?: MockMediaUpload[];
  /** Meta logins and what the connected-accounts list holds beyond a social account (NRC-13). Filled by the fake API; not seeded. */
  channel_meta?: MockChannelMeta;
  /** The ad account of each social set, by set id (NRC-51). Filled by the fake API; not seeded. */
  ad_accounts?: Record<string, Schemas['SocialSetAdAccountRead']>;
  /** What the real social set read has beyond a SocialSet, by set id (NRC-31). Filled by the fake API; not seeded. */
  social_set_info?: Record<string, { description: string | null; created_by: string; created_at: string; updated_at: string }>;
  /** Access groups (NRC-31). Made by the fake API from the sets' group names the first time; not seeded. */
  access_groups?: MockAccessGroup[];
  /** History of sets, groups, grants and accounts (NRC-31), newest last. Written by the fake API. */
  access_events?: Schemas['AccessEventRead'][];
  /** The organisation's social limits; null = none. Defaults in the fake API when absent. */
  social_limits?: Schemas['SocialLimits'];
}

/** One access group: who is in it and which sets it may view or publish to. */
export interface MockAccessGroup {
  id: string;
  name: string;
  description: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  members: Schemas['GroupMemberRead'][];
  grants: Omit<Schemas['GroupGrantRead'], 'social_set_name'>[];
}

/** The simulated Meta connect flow: logins by id, and the fields of GET /channel-accounts that a SocialAccount lacks. */
export interface MockChannelMeta {
  connections: MockMetaConnection[];
  extras: Record<string, {
    provider_account_id: string; last_checked_at: string | null; disconnected_at: string | null; missing_permissions?: string[];
    /** A LinkedIn account: an organisation Page or the member's own profile. */
    linkedin_kind?: Schemas['LinkedInAccountKind'];
  }>;
}

export interface MockMetaConnection {
  connection_id: string;
  /** The user who started it; null = any admin can read it (the seeded failed login). */
  started_by: string | null;
  status: Schemas['MetaConnectionRead']['status'];
  error_code: string | null;
  expires_at: string;
  /** Set for a reconnect. */
  account_id: string | null;
  /** The Idempotency-Key that started it, so a retry returns the same login. */
  start_key?: string;
  /** The key and request of the one bind this login allows, so a retry replays it. */
  bound?: { key: string; payload: string; account_ids: string[] };
  /** 'ads' for an ads login (NRC-51): it binds an ad account, never a Page, and the other way round. */
  purpose?: 'ads';
  /** The network of a Threads, TikTok, LinkedIn or YouTube login (NRC-34 to NRC-37); none = Meta. */
  network?: 'threads' | 'tiktok' | 'linkedin' | 'youtube' | 'x';
}

/** Fixed values for the simulated Threads, TikTok, LinkedIn and YouTube logins (NRC-34 to NRC-37). Every value is visibly fake. */
export interface MockNetworkSim {
  /** The profile a simulated Threads login returns. */
  threads: Schemas['ThreadsProfileCandidate'];
  /** The account a simulated TikTok login finds, its provider id, and what its post screen may offer. */
  tiktok: { provider_account_id: string; candidate: Schemas['TikTokCandidate']; options: Schemas['TikTokCreatorOptions'] };
  /** The Pages (and member profile) a simulated LinkedIn login offers. */
  linkedin: Schemas['LinkedInCandidate'][];
  /** The channels a simulated Google login offers. */
  youtube: Schemas['YouTubeChannelCandidate'][];
  /**
   * The account a simulated X login returns (NRC-71, API PR #97), and the API's X_ACCESS_MODE:
   * 'waiting' connects it as PENDING_APP_REVIEW (no platform access), 'test_only' as TEST_ONLY.
   * Missing = X connect answers 501, like an API where X is not set up.
   */
  x?: { profile: Schemas['XProfileCandidate']; access_mode: 'waiting' | 'test_only' };
  /** A login that already failed (login_cancelled), so the failed outcome can be opened by address for any of them. */
  failed_connection_id: string;
  /** What the capabilities view shows, per network. */
  capability_records: Record<'threads' | 'tiktok' | 'linkedin' | 'youtube', Schemas['CapabilityRecord']>;
  /** The LinkedIn API version the account detail names. */
  linkedin_api_version: string;
}

/** Fixed values for the simulated Meta connect flow (NRC-13). Every value is visibly fake. */
export interface MockMetaSim {
  /** The accounts a simulated Meta login offers. */
  candidates: Schemas['ConnectCandidate'][];
  /** A login that already failed, so the failed outcome can be opened by address. */
  failed_connection_id: string;
  /** What the capabilities view shows, per network. */
  capability_records: Record<'facebook' | 'instagram', Schemas['CapabilityRecord']>;
}

/** Fixed values for the simulated ads login and ad account (NRC-51, API PR #55). Every value is visibly fake. */
export interface MockMetaAdsSim {
  /** The ad accounts a simulated ads login offers. */
  ad_accounts: Schemas['AdAccountFacts'][];
  /** The ads permissions the simulated login grants. */
  permissions: string[];
  /** What the health check lists as ads Meta rejected. */
  rejections: Schemas['RejectedAdRead'][];
  /** An ads login that already failed (no_ad_accounts), so the failed outcome can be opened by address. */
  failed_connection_id: string;
}

/** A picture upload as the fake API keeps it: the upload address is made fresh on each answer. */
export type MockMediaUpload = Omit<Schemas['UploadRead'], 'upload'>;

export interface MockPolicySource {
  source: Schemas['PolicySourceRead'];
  clauses: Schemas['PolicyClauseRead'][];
}

/** One rulebook version with everything its detail screens read. */
export interface MockPolicyBundle {
  detail: Schemas['PolicyBundleDetail'];
  rules: Schemas['PolicyRuleRead'][];
  /** Nodes that are not a rule's own node (exceptions, disclosures, clauses…). */
  nodes: Schemas['PolicyNodeRead'][];
  edges: Schemas['PolicyEdgeRead'][];
  /** What GET /checks answers: problems that block approval or activation. */
  issues: Schemas['PolicyIssueRead'][];
  /** Newest first. */
  audit: Schemas['PolicyAuditRead'][];
}
