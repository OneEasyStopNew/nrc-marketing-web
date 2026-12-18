import { http, requestWithMeta } from './http';
import * as S from './schemas.gen';
import { translate, type Vars } from '@/i18n/translate';

/** The `t` of useT(); English when none is given, so the helpers and their tests read as before. */
type Say = (text: string, vars?: Vars) => string;
const english: Say = (text, vars) => translate('en', text, vars);

/**
 * Picture uploads into the media library (NRC-18 on Firoz's NRC-3), per
 * contracts/openapi.json:
 *
 *   GET  /assets/upload-limits          what this environment accepts
 *   POST /assets/uploads                start: declare the file, get a one-time address
 *   PUT  <upload.url>                   send the exact bytes (http.sendFile)
 *   POST /assets/{id}/complete          say it was sent; inspection is queued
 *   GET  /assets/uploads/{id}           follow it until READY or REJECTED
 *   POST /assets/{id}/upload-url        a fresh address when the old one expired
 *   GET  /assets/uploads                every upload of this organisation, with its status
 *
 * Only READY uploads become library files (GET /media). The upload address is
 * secret and short-lived: it is used once and never stored or logged.
 */

export type Upload = S.UploadRead;
export type UploadState = S.UploadState;
export type UploadLimits = S.UploadLimits;
export type UploadCreate = S.UploadCreate;
export type IdentifiablePerson = S.IdentifiablePerson;
export type AuthorizationStatus = S.AuthorizationStatus;

/** Still moving by itself: waiting for the file, or being inspected. Worth following. */
export const isUploadMoving = (state: UploadState): boolean => state === 'QUARANTINED' || state === 'SCANNING';

/** The newest uploads shown under "Uploads in progress". READY ones are in the library instead. */
const UPLOADS_PAGE = 20;

const path = (assetId: string): string => encodeURIComponent(assetId);

export const uploadsApi = {
  limits: (signal?: AbortSignal): Promise<UploadLimits> => http.get('/assets/upload-limits', S.UploadLimits, { signal }),

  /** Same Idempotency-Key and body on a retry returns the same upload, with a fresh address while it waits. */
  start: async (body: UploadCreate, idempotencyKey: string): Promise<Upload> =>
    (await requestWithMeta('POST', '/assets/uploads', S.UploadRead, { body, idempotencyKey })).data,

  uploadUrl: (assetId: string): Promise<Upload> => http.post(`/assets/${path(assetId)}/upload-url`, S.UploadRead),

  complete: (assetId: string): Promise<Upload> => http.post(`/assets/${path(assetId)}/complete`, S.UploadRead),

  get: (assetId: string, signal?: AbortSignal): Promise<Upload> => http.get(`/assets/uploads/${path(assetId)}`, S.UploadRead, { signal }),

  list: (signal?: AbortSignal): Promise<S.UploadPage> =>
    http.get('/assets/uploads', S.UploadPage, { query: { limit: UPLOADS_PAGE }, signal }),
};

/** Query keys, tenant-scoped like the workspace lists so useWorkspaceMutation(…, ['uploads']) refreshes them. */
export const uploadKeys = {
  limits: (tenantId: string) => ['ws', tenantId, 'upload-limits'] as const,
  list: (tenantId: string) => ['ws', tenantId, 'uploads'] as const,
};

/** Bytes as the limit is said on screen: whole megabytes. */
const megabytes = (bytes: number): string => `${Math.floor(bytes / 1_048_576)} MB`;

/** "PNG or JPEG" from the accepted types, for the file field's hint. */
export const typeWords = (types: readonly string[], t: Say = english): string => {
  const words = types.map((type) => (type.split('/')[1] ?? type).toUpperCase());
  return words.length > 1 ? t('{list} or {last}', { list: words.slice(0, -1).join(', '), last: words[words.length - 1] }) : (words[0] ?? '');
};

/** The upload field's one-line hint: "PNG or JPEG up to 20 MB, or MP4 up to 100 MB and 90 seconds." */
export function uploadLimitWords(limits: UploadLimits, withVideo: boolean, t: Say = english): string {
  const image = t('{types} up to {size}', { types: typeWords(limits.image_types, t), size: megabytes(limits.image_max_bytes) });
  const types = withVideo ? limits.video_types ?? [] : [];
  if (!types.length) return `${image}.`;
  const video = typeWords(types, t);
  const size = limits.video_max_bytes != null ? megabytes(limits.video_max_bytes) : null;
  const seconds = limits.video_max_seconds;
  if (size != null && seconds != null) return t('{image}, or {video} up to {size} and {n} seconds.', { image, video, size, n: seconds });
  if (size != null) return t('{image}, or {video} up to {size}.', { image, video, size });
  if (seconds != null) return t('{image}, or {video} and {n} seconds.', { image, video, n: seconds });
  return t('{image}, or {video}.', { image, video });
}

/**
 * Why this file cannot be uploaded here, or null. A helpful early check from
 * the server's own limits; the server still inspects the real file.
 */
export function mediaFileProblem(file: { type: string; size: number }, limits: UploadLimits, t: Say = english): string | null {
  if (file.size === 0) return t('The file is empty.');
  if (!limits.image_types.includes(file.type)) return t('Choose a {types} image.', { types: typeWords(limits.image_types, t) });
  if (file.size > limits.image_max_bytes) return t('The file is larger than {size}.', { size: megabytes(limits.image_max_bytes) });
  return null;
}

/**
 * The same early check for Check an existing post, which takes images and, where the server
 * allows them (video_types), videos too.
 */
export function clientFileProblem(file: { type: string; size: number }, limits: UploadLimits, t: Say = english): string | null {
  if (file.size === 0) return t('The file is empty.');
  const videoTypes = limits.video_types ?? [];
  if (file.type.startsWith('video/') && !videoTypes.length) return t('Choose a {types} image. Videos cannot be uploaded here yet.', { types: typeWords(limits.image_types, t) });
  // An iPhone MOV and other video types: the API asks for an MP4 export (contracts/examples/uploads.md).
  if (file.type.startsWith('video/') && !videoTypes.includes(file.type)) return t('This video type is not accepted. Export it as an {types} and upload that file.', { types: typeWords(videoTypes, t) });
  if (videoTypes.includes(file.type)) {
    return limits.video_max_bytes != null && file.size > limits.video_max_bytes ? t('The video is larger than {size}.', { size: megabytes(limits.video_max_bytes) }) : null;
  }
  if (!limits.image_types.includes(file.type)) {
    return videoTypes.length
      ? t('Choose a {types} image, or an {video} video.', { types: typeWords(limits.image_types, t), video: typeWords(videoTypes, t) })
      : t('Choose a {types} image.', { types: typeWords(limits.image_types, t) });
  }
  if (file.size > limits.image_max_bytes) return t('The file is larger than {size}.', { size: megabytes(limits.image_max_bytes) });
  return null;
}

/** A release reference as the API accepts it: a record id, not the document. */
export const RELEASE_REF = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;
export const RELEASE_REF_MAX = 200;
