import { z } from 'zod';
import { stagingLabel } from '@/lib/utils';
import { http } from './http';
import * as S from './schemas.gen';

/**
 * GET /me and GET /context, as published by the backend (NRC-1 / NRC-2, see
 * docs/contracts/session.md). The wire shapes are converted here into the
 * models the screens use, so only this file knows the API's field names.
 * Responses are checked against the schemas in src/api/schemas.gen.ts,
 * generated from the backend's openapi.json, and the types come from them.
 */

/**
 * Capabilities the server grants within a tenant (e.g. "creative:write"). The
 * UI only uses them to show or hide; the API decides.
 */
export type Capability = S.Capability;

/* ---------- Models used by the screens ---------- */

export interface TenantMembership {
  tenant_id: string;
  name: string;
}

export interface Me {
  /** Cognito `sub`. */
  user_id: string;
  username: string;
  /** From the ID token (the access token carries no name or email). */
  display_name: string;
  email?: string;
  /** Tenants this user may work in. Empty = signed in but not given access to Marketing. */
  tenants: TenantMembership[];
}

/**
 * Approved, versioned facts about one study (StudySnapshotRead). Read-only in
 * Marketing; never edited or shortened. Closed studies stay readable as history.
 */
export type StudySnapshot = S.StudySnapshotRead;
/**
 * Values for a new post. The backend contract accepts only English, Facebook
 * and feed images today; the extra values are proposed so the UI (and the
 * simulation) can already offer a choice. The real API rejects them until it
 * adds them.
 */
export const LanguageOption = z.union([S.Language, z.literal('es')]);
/** A channel the API names. One this web does not know yet (a new network) is kept as its text, never a failed read. */
export const ChannelOption = S.Channel.or(z.string()) as unknown as z.ZodType<S.Channel, S.Channel>;
export type Language = z.infer<typeof LanguageOption>;
export type Channel = z.infer<typeof ChannelOption>;
export type PostFormatKind = S.PostFormat;
/**
 * has_image comes with Dinesh's API #95 (NRC-14 text posts). An API before it does not send it, so it
 * is read leniently and worked out from the format then: only a text post has no image.
 */
const PostFormatChoice = S.PostFormatOption.extend({ channel: ChannelOption, has_image: z.boolean().optional() })
  .transform((f) => ({ ...f, has_image: f.has_image ?? f.post_format !== 'text' }));
export type PostFormat = z.infer<typeof PostFormatChoice>;

/** The post formats Create post can make today, including a Facebook text post. A video Reel (short_video, API #110) is not offered until it is built. */
const COMPOSABLE_FORMATS: readonly string[] = ['feed_image', 'story_image', 'text'];
/**
 * The formats /context offers, keeping only the ones Create post can make on a channel this web
 * knows. A new format or channel in the list is left out, so it never fails the whole context.
 */
const PostFormatChoices = z.array(z.unknown()).transform((items) => items.flatMap((item) => {
  const f = PostFormatChoice.safeParse(item);
  return f.success && COMPOSABLE_FORMATS.includes(f.data.post_format) && S.Channel.safeParse(f.data.channel).success ? [f.data] : [];
}));

export interface MarketingContext {
  tenant: TenantMembership;
  /** Display labels, e.g. "Marketing creator". Never used for decisions. */
  roles: S.Role[];
  capabilities: Capability[];
  /** Studies this user may see in this tenant (recruiting and closed). Empty = none configured. */
  studies: StudySnapshot[];
  /** Language codes accepted for new drafts, e.g. ["en"]. */
  languages: Language[];
  post_formats: PostFormat[];
  /** The rule set validation uses in this tenant; null when it has none. */
  active_policy: S.PolicySummary | null;
  /** One-person mode is on in this tenant (NRC-65; an operator turns it on). */
  one_person_mode: boolean;
  /** One-person mode is on and this login holds every capability: it may approve and activate its own work. */
  acts_alone: boolean;
}

/* ---------- Wire shapes ---------- */

/**
 * One-person mode (NRC-65, API PR #89) adds one_person_mode and acts_alone to /context and to each
 * /me membership. An API from before it sends neither: read both as false, so this build can go
 * out before the API without breaking sign-in.
 */
const ONE_PERSON = { one_person_mode: z.boolean().default(false), acts_alone: z.boolean().default(false) };

/** ContextRead, with the proposed languages and channels allowed (see Language). */
export const ContextWireSchema = S.ContextRead.extend({ languages: z.array(LanguageOption), post_formats: PostFormatChoices, ...ONE_PERSON });
export const MeWireSchema = S.MeRead.extend({ memberships: z.array(S.TenantMembershipRead.extend(ONE_PERSON)) });
export type MeWire = z.infer<typeof MeWireSchema>;
export type ContextWire = z.infer<typeof ContextWireSchema>;

/** Display details from the identity provider's ID token. */
export interface Profile {
  name?: string;
  email?: string;
}

/** Error codes the session flow must tell apart. */
export const SESSION_CODES = {
  /** /context: not a member of that tenant, or the role does not allow Marketing. */
  forbidden: 'FORBIDDEN',
} as const;

export const sessionApi = {
  me: async (profile: Profile, signal?: AbortSignal): Promise<Me> => {
    const w = await http.get('/me', MeWireSchema, { signal });
    return {
      user_id: w.sub,
      username: w.username,
      display_name: profile.name || profile.email || w.username,
      email: profile.email,
      tenants: w.memberships.map((m) => ({ tenant_id: m.tenant_id, name: stagingLabel(m.tenant_name) })),
    };
  },

  /** The tenant travels in the X-Tenant-Id header set by setTenant(). */
  context: async (signal?: AbortSignal): Promise<MarketingContext> => {
    const w = await http.get('/context', ContextWireSchema, { signal });
    return {
      tenant: { tenant_id: w.tenant_id, name: stagingLabel(w.tenant_name) },
      roles: w.roles,
      capabilities: w.capabilities,
      studies: w.studies.map((study) => ({ ...study, study_title: stagingLabel(study.study_title) })),
      languages: w.languages,
      post_formats: w.post_formats,
      active_policy: w.active_policy ? { ...w.active_policy, name: stagingLabel(w.active_policy.name) } : null,
      one_person_mode: w.one_person_mode,
      acts_alone: w.acts_alone,
    };
  },
};
