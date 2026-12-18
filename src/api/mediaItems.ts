import { isApiError } from './errors';
import { request, http } from './http';
import * as S from './schemas.gen';
import { translate, type Vars } from '@/i18n/translate';

/** The `t` of useT(); English when none is given, so the helpers and their tests read as before. */
type Say = (text: string, vars?: Vars) => string;
const english: Say = (text, vars) => translate('en', text, vars);

/**
 * The images of a carousel or multi-photo post, in the order they are shown (NRC-32, Dinesh's API
 * PR #100; Threads and LinkedIn in #106). A feed image draft on a network that takes several images
 * lists 2 or more of its images; the list is sent whole every time and binds the approval: any
 * change of it (an image added, removed or moved) makes an approval out of date (ASSET_CHANGED).
 * Each listed image needs its own image check (POST /validations, input_kind image, asset_id).
 */

export type MediaItemsRead = S.MediaItemsRead;
export type FormatRule = S.FormatRule;

const idOf = (id: string): string => encodeURIComponent(id);

export const mediaItemsApi = {
  /** The list of a version (default: the current one); revision 0 and no ids for a single-image post. */
  get: (creativeId: string, version?: number, signal?: AbortSignal): Promise<MediaItemsRead> =>
    http.get(`/creatives/${idOf(creativeId)}/media-items`, S.MediaItemsRead, { query: { version }, signal }),
  /**
   * Makes `assetIds`, in that order, the list of the current version. `etag` is the quoted version
   * the person edited; 412 when it is no longer current. Sending the list it has changes nothing.
   */
  set: (creativeId: string, etag: string, assetIds: readonly string[]): Promise<MediaItemsRead> =>
    request('PUT', `/creatives/${idOf(creativeId)}/media-items`, S.MediaItemsRead, { etag, body: { asset_ids: [...assetIds] } satisfies S.MediaItemsSet }),
};

/** How many images a network takes in one post, when it takes several; null when it does not. */
export interface MultiImageRule { min: number; max: number; network: string }

/**
 * The multi-image rule of a network from the registry (GET /channel-capabilities): there only
 * when the network supports it and this app publishes it now. This app sends at most 10 on
 * Instagram and Facebook even where a network allows more; the registry says so.
 */
export function multiImageRule(records: readonly { network: string; formats: S.CapabilityRecord['formats'] }[] | undefined, network: string): MultiImageRule | null {
  const record = records?.find((r) => r.network === network);
  const rule = record?.formats.find((f) => f.content_type === 'multi_image');
  if (!rule || !rule.enabled || rule.support === 'unsupported') return null;
  return { network, min: Math.max(2, rule.min_items ?? 2), max: rule.max_items ?? 10 };
}

/**
 * Why the list was not saved, in words. 409 MEDIA_ITEMS_NOT_SUPPORTED names its reason in
 * details; 404 names the images this version can't list (details.asset_ids).
 */
export function mediaItemsProblem(e: unknown, nameOf?: (assetId: string) => string, t: Say = english): { message: string; reload: boolean; assetIds: string[] } {
  if (!isApiError(e)) return { message: t('The images were not saved. Try again.'), reload: false, assetIds: [] };
  const d = (e.details ?? {}) as { reason?: string; position?: number; min_items?: number; max_items?: number; asset_ids?: string[] };
  const ref = e.requestId ? ` ${t('Reference {id}.', { id: e.requestId })}` : '';
  if (e.code === 'MEDIA_ITEMS_NOT_SUPPORTED') {
    switch (d.reason) {
      case 'POST_FORMAT': return { message: `${t('Not available: this post format takes one image.')}${ref}`, reload: false, assetIds: [] };
      case 'MEDIA_ITEM_COUNT': return { message: `${t('Choose {min} to {max} images.', { min: d.min_items ?? 2, max: d.max_items ?? 10 })}${ref}`, reload: false, assetIds: [] };
      case 'MEDIA_TYPE_MISMATCH': return { message: `${t('Image {n} is a file type this network does not take. Remove it.', { n: (d.position ?? 0) + 1 })}${ref}`, reload: false, assetIds: [] };
      default: return { message: `${e.message}${ref}`, reload: false, assetIds: [] };
    }
  }
  if (e.code === 'ASSET_ARCHIVED') return { message: `${t('An image was removed from the media library. Remove it here too.')}${ref}`, reload: false, assetIds: [] };
  if (e.status === 412 || e.code === 'VERSION_CONFLICT') return { message: `${t('The draft changed after you opened it, so nothing was saved. It has been loaded again.')}${ref}`, reload: true, assetIds: [] };
  if (e.status === 404 && d.asset_ids?.length) {
    const names = d.asset_ids.map(nameOf ?? (() => t('An image'))).join(', ');
    return { message: `${t(d.asset_ids.length > 1 ? '{names} cannot be in this post. Remove them.' : '{names} cannot be in this post. Remove it.', { names })}${ref}`, reload: false, assetIds: d.asset_ids };
  }
  if (e.status === 403) return { message: t('Your account cannot change this draft.'), reload: false, assetIds: [] };
  return { message: `${e.message}${ref}`, reload: false, assetIds: [] };
}
