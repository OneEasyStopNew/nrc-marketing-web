import { http, requestWithMeta } from './http';
import * as S from './schemas.gen';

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
export const typeWords = (types: readonly string[]): string => {
  const words = types.map((t) => (t.split('/')[1] ?? t).toUpperCase());
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}` : (words[0] ?? '');
};

/** The upload field's one-line hint: "PNG or JPEG up to 20 MB, or MP4 up to 100 MB and 90 seconds." */
export function uploadLimitWords(limits: UploadLimits, withVideo: boolean): string {
  const image = `${typeWords(limits.image_types)} up to ${megabytes(limits.image_max_bytes)}`;
  const types = withVideo ? limits.video_types ?? [] : [];
  if (!types.length) return `${image}.`;
  const size = limits.video_max_bytes != null ? ` up to ${megabytes(limits.video_max_bytes)}` : '';
  const length = limits.video_max_seconds != null ? ` and ${limits.video_max_seconds} seconds` : '';
  return `${image}, or ${typeWords(types)}${size}${length}.`;
}

/**
 * Why this file cannot be uploaded here, or null. A helpful early check from
 * the server's own limits; the server still inspects the real file.
 */
export function mediaFileProblem(file: { type: string; size: number }, limits: UploadLimits): string | null {
  if (file.size === 0) return 'The file is empty.';
  if (!limits.image_types.includes(file.type)) return `Choose a ${typeWords(limits.image_types)} image.`;
  if (file.size > limits.image_max_bytes) return `The file is larger than ${megabytes(limits.image_max_bytes)}.`;
  return null;
}

/**
 * The same early check for Check an existing post, which takes images and, where the server
 * allows them (video_types), videos too.
 */
export function clientFileProblem(file: { type: string; size: number }, limits: UploadLimits): string | null {
  if (file.size === 0) return 'The file is empty.';
  const videoTypes = limits.video_types ?? [];
  if (file.type.startsWith('video/') && !videoTypes.length) return `Choose a ${typeWords(limits.image_types)} image. Videos cannot be uploaded here yet.`;
  // An iPhone MOV and other video types: the API asks for an MP4 export (contracts/examples/uploads.md).
  if (file.type.startsWith('video/') && !videoTypes.includes(file.type)) return `This video type is not accepted. Export it as an ${typeWords(videoTypes)} and upload that file.`;
  if (videoTypes.includes(file.type)) {
    return limits.video_max_bytes != null && file.size > limits.video_max_bytes ? `The video is larger than ${megabytes(limits.video_max_bytes)}.` : null;
  }
  if (!limits.image_types.includes(file.type)) {
    return `Choose a ${typeWords(limits.image_types)} image${videoTypes.length ? `, or an ${typeWords(videoTypes)} video` : ''}.`;
  }
  if (file.size > limits.image_max_bytes) return `The file is larger than ${megabytes(limits.image_max_bytes)}.`;
  return null;
}

/** A release reference as the API accepts it: a record id, not the document. */
export const RELEASE_REF = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;
export const RELEASE_REF_MAX = 200;
