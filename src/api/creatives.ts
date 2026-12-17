import { z } from 'zod';
import { http, requestWithMeta } from './http';
import { isApiError } from './errors';
import * as S from './schemas.gen';
import { ChannelOption, LanguageOption, type Channel, type Language, type PostFormatKind } from './session';
import { InputKind, RunKind, type ValidationInputKind } from './validations';

/**
 * Creative briefs (drafts), per the backend's NRC-2 contract. Responses are
 * checked against the generated schemas (src/api/schemas.gen.ts) and the
 * types come from them. Language and channel also allow the proposed values
 * the simulation offers (see session.ts).
 */

/** Backend limits, in characters (Unicode code points). */
export const PROMPT_MAX = 4000;
export const CAPTION_MAX = 2200;
/** The words on the image: one short line (the Create post design). Dinesh's NRC-2 allows up to 300 characters. */
export const IMAGE_TEXT_MAX = 60;

/** Chosen when the draft is created; fixed afterwards. */
export interface DraftSetup {
  language: Language;
  channel: Channel;
  post_format: PostFormatKind;
}

/** What the user edits on an existing draft. */
export interface BriefText {
  prompt: string;
  /** '' means no caption (sent as null). */
  caption: string;
  /** The words drawn on the image; '' means no text on the image (Dinesh's NRC-2 image_text, null). */
  imageText: string;
}

/**
 * CreativeRead. `version` goes back as If-Match. `validation_runs` lists the
 * runs for this draft when the API fills it; a run with is_current=false is
 * out of date. Whether the image may be generated comes from
 * GET /creatives/{id}/generation-eligibility, never from a local badge.
 */
/**
 * Firoz's NRC-9 adds video checks to the same list. An unknown kind must not break the draft, so
 * every kind is read. The draft's checklist (brief, caption, text on the image, image) stays in
 * `validation_runs`; the checks of a video are kept apart in `video_runs`.
 */
const AnyRunSummary = S.ValidationRunSummary.extend({ input_kind: RunKind });
type AnyRun = z.infer<typeof AnyRunSummary>;
const draftRuns = (runs: AnyRun[]) => runs.flatMap((r) => {
  const kind = InputKind.safeParse(r.input_kind);
  return kind.success ? [{ ...r, input_kind: kind.data }] : [];
});
const videoRuns = (runs: AnyRun[]) => runs.flatMap((r) => (r.input_kind === 'video' ? [{ ...r, input_kind: 'video' as const }] : []));
/** image_text: Dinesh's NRC-2 (pull requests #32 and #35, not merged); absent from today's API. */
const ImageTextField = z.string().nullable().optional();
const CreativeParsed = S.CreativeRead.extend({
  language: LanguageOption, channel: ChannelOption, image_text: ImageTextField, validation_runs: z.array(AnyRunSummary).optional(),
  // Dinesh's PR 82; an API from before it leaves it out (the app reads `version` and the ETag).
  current_version: z.number().int().optional(),
});
export type ValidationRunSummary = ReturnType<typeof draftRuns>[number];
/** A check of a video (NRC-9): the clip generated for the draft, or an uploaded video of its study. */
export type VideoRunSummary = ReturnType<typeof videoRuns>[number];
export type Creative = Omit<z.infer<typeof CreativeParsed>, 'validation_runs'> & {
  validation_runs?: ValidationRunSummary[] | undefined;
  /** The newest video check of the version, when it has one. Absent when the API lists no runs. */
  video_runs?: VideoRunSummary[] | undefined;
};
const CreativeSchema = CreativeParsed.transform((c): Creative => {
  const { validation_runs: runs, ...rest } = c;
  return runs ? { ...rest, validation_runs: draftRuns(runs), video_runs: videoRuns(runs) } : rest;
});
const CreativeVersionSchema = S.CreativeVersionRead.extend({ language: LanguageOption, channel: ChannelOption, image_text: ImageTextField });
const VersionPageSchema = S.CreativeVersionPage.extend({ items: z.array(CreativeVersionSchema) });
export type CreativeVersion = z.infer<typeof CreativeVersionSchema>;
export type ValidationKind = ValidationInputKind;
export type CreativeVersionPage = z.infer<typeof VersionPageSchema>;
export type GenerationEligibility = S.GenerationEligibility;

const ofKind = (c: Creative, kind?: ValidationKind) =>
  (c.validation_runs ?? []).filter((r) => !kind || r.input_kind === kind);

/** The validation run that applies to the current version, if any (optionally of one kind). */
export const currentValidation = (c: Creative, kind?: ValidationKind): ValidationRunSummary | undefined =>
  ofKind(c, kind).find((r) => r.is_current && r.creative_version === c.version);

/** The order the draft's checklist shows its parts in. */
const PART_ORDER: readonly ValidationKind[] = ['brief', 'image_text', 'text', 'image'];

/**
 * The current run of each part of this version (brief, text on the image, caption, image),
 * in checklist order, one per part. The Final preview and its report judge the version on
 * all of them, so a passed brief never hides a failed caption (NRC-30).
 */
export const currentParts = (c: Creative): ValidationRunSummary[] =>
  PART_ORDER.flatMap((kind) => {
    const run = currentValidation(c, kind);
    return run ? [run] : [];
  });

/** The newest run for an earlier version, shown as "out of date". */
export const latestValidation = (c: Creative, kind?: ValidationKind): ValidationRunSummary | undefined =>
  [...ofKind(c, kind)].sort((x, y) => y.creative_version - x.creative_version)[0];

/** The video check that applies to the current version and this exact clip, if any. */
export const currentVideoValidation = (c: Creative, assetId: string): VideoRunSummary | undefined =>
  (c.video_runs ?? []).find((r) => r.is_current && r.creative_version === c.version && r.asset_id === assetId);

/**
 * Draft list entry. GET /creatives is not in the contract (config/inDevelopment.ts,
 * draftList), so this shape is a proposal and the app does not call it today.
 */
const CreativeSummarySchema = z.object({
  id: z.string(),
  study_id: z.string(),
  version: z.number().int(),
  prompt_preview: z.string(),
  updated_at: z.iso.datetime({ offset: true }),
});
export type CreativeSummary = z.infer<typeof CreativeSummarySchema>;

/** A creative and the ETag to send as If-Match on the next edit, e.g. "3" with quotes. */
export interface Versioned {
  creative: Creative;
  etag: string;
}

/** Field name → the fix, written for the user. */
export type FieldErrors = Partial<Record<'prompt' | 'caption' | 'imageText' | 'study_id' | 'language' | 'channel' | 'post_format', string>>;

const versioned = (r: { data: Creative; etag: string | null }): Versioned => ({
  creative: r.data,
  etag: r.etag ?? `"${r.data.version}"`,
});

export const textOf = (c: Creative): BriefText => ({ prompt: c.current_prompt, caption: c.caption ?? '', imageText: c.image_text ?? '' });

/** A new key per intended save; the same key when retrying the same save. 8–128 of [A-Za-z0-9_-]. */
export const newIdempotencyKey = (): string => `create_${crypto.randomUUID().replace(/-/g, '')}`;

/** The Creatives endpoints. Every response is checked against its schema. */
export interface CreativesApi {
  list(signal?: AbortSignal): Promise<CreativeSummary[]>;
  get(id: string, signal?: AbortSignal): Promise<Versioned>;
  /** One version as it was saved, with its own image and check results (API #82); read only. */
  getVersion(id: string, version: number, signal?: AbortSignal): Promise<Creative>;
  generationEligibility(id: string, signal?: AbortSignal): Promise<GenerationEligibility>;
  create(body: DraftSetup & { study_id: string } & BriefText, idempotencyKey: string): Promise<Versioned>;
  versions(id: string, opts?: { cursor?: number; limit?: number; signal?: AbortSignal }): Promise<CreativeVersionPage>;
  versionText(creative: Creative, version: number, signal?: AbortSignal): Promise<BriefText | null>;
  /** `hadImageText`: the version being edited has words on the image, so clearing them must be sent. */
  update(id: string, etag: string, text: BriefText, hadImageText?: boolean): Promise<Versioned>;
  /** Instagram feed drafts: an uploaded image of the draft's study becomes the current version's image (no new version). */
  attachUpload(id: string, etag: string, assetId: string, idempotencyKey: string): Promise<S.AttachedMedia>;
}

export const creativesApi: CreativesApi = {
  list: (signal) => http.get('/creatives', z.array(CreativeSummarySchema), { signal }),

  get: async (id, signal) =>
    versioned(await requestWithMeta('GET', `/creatives/${encodeURIComponent(id)}`, CreativeSchema, { signal })),

  /** `version` and its checks; `current_version` names the newest. 404 for a version the draft never had. */
  getVersion: (id, version, signal) =>
    http.get(`/creatives/${encodeURIComponent(id)}`, CreativeSchema, { query: { creative_version: String(version) }, signal }),

  /** May the image be generated for the current version, and if not, why (the server applies the same check). */
  generationEligibility: (id, signal) =>
    http.get(`/creatives/${encodeURIComponent(id)}/generation-eligibility`, S.GenerationEligibility, { signal }),

  /** Only ever called from an explicit "Create draft" action. */
  create: async (body, idempotencyKey) =>
    versioned(await requestWithMeta('POST', '/creatives', CreativeSchema, {
      idempotencyKey,
      body: {
        study_id: body.study_id, language: body.language, channel: body.channel, post_format: body.post_format,
        prompt: body.prompt, ...(body.caption.trim() ? { caption: body.caption } : {}),
        // Sent only with words: today's API refuses fields it does not know.
        ...(body.imageText.trim() ? { image_text: body.imageText } : {}),
      },
    })),

  /** History, newest first. Pass `next_cursor` back as `cursor` for older versions. */
  versions: (id, opts = {}) =>
    http.get(`/creatives/${encodeURIComponent(id)}/versions`, VersionPageSchema, {
      query: { ...(opts.cursor != null ? { cursor: String(opts.cursor) } : {}), limit: String(opts.limit ?? 50) },
      signal: opts.signal,
    }),

  /** One version's text: the current one directly, older ones from the history. */
  async versionText(creative, version, signal) {
    if (creative.version === version) return textOf(creative);
    let cursor: number | undefined;
    for (let page = 0; page < 10; page++) {
      const p = await creativesApi.versions(creative.id, { cursor, signal });
      const hit = p.items.find((v) => v.version === version);
      if (hit) return { prompt: hit.current_prompt, caption: hit.caption ?? '', imageText: hit.image_text ?? '' };
      if (p.next_cursor == null) return null;
      cursor = p.next_cursor;
    }
    return null;
  },

  /** Saves a new version; 412 VERSION_CONFLICT when `etag` is no longer current. */
  update: async (id, etag, text, hadImageText = false) =>
    versioned(await requestWithMeta('PATCH', `/creatives/${encodeURIComponent(id)}`, CreativeSchema, {
      etag,
      body: {
        current_prompt: text.prompt, caption: text.caption.trim() ? text.caption : null,
        // Only when there are words, or saved words to clear: today's API refuses fields it does not know.
        ...(text.imageText.trim() ? { image_text: text.imageText } : hadImageText ? { image_text: null } : {}),
      },
    })),

  /**
   * The API makes one Instagram-ready JPEG of the upload (white bars, never a crop) and that copy is
   * what is validated, approved and posted. 412 when `etag` is no longer current; send the same key
   * only when retrying the same request.
   */
  attachUpload: (id, etag, assetId, idempotencyKey) =>
    http.post(`/creatives/${encodeURIComponent(id)}/media`, S.AttachedMedia, { asset_id: assetId }, { etag, idempotencyKey }),
};

/**
 * 422 details.fields is a list of { loc, msg, type } (loc like ["body", "current_prompt"]).
 * Maps each to the screen's field names.
 */
export function fieldErrorsOf(e: unknown): FieldErrors {
  if (!isApiError(e)) return {};
  const raw = (e.details as { fields?: unknown } | undefined)?.fields;
  if (!Array.isArray(raw)) return {};
  const out: FieldErrors = {};
  for (const f of raw as { loc?: unknown[]; msg?: string }[]) {
    const last = [...(f.loc ?? [])].reverse().find((x): x is string => typeof x === 'string');
    const key = last === 'current_prompt' ? 'prompt' : last === 'image_text' ? 'imageText' : last;
    if (key && ['prompt', 'caption', 'imageText', 'study_id', 'language', 'channel', 'post_format'].includes(key)) {
      out[key as keyof FieldErrors] ??= f.msg ?? 'Check this field.';
    }
  }
  return out;
}
