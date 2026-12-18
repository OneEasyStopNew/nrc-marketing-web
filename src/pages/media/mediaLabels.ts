import type { MediaItem } from '@/api/assets';
import type { AuthorizationStatus, IdentifiablePerson, UploadState } from '@/api/uploads';
import { plainTx, type Tx } from '@/pages/create/tx';

/**
 * How a media item is named and where it leads. A generated image belongs to
 * a draft version; an uploaded file may belong to no draft (creative_id null),
 * and then has its own file name.
 */

const shortId = (id: string): string => id.slice(0, 8);

const draftWords = (m: MediaItem, comma: boolean, t: Tx): string | null => {
  if (m.creative_id == null) return null;
  const id = shortId(m.creative_id);
  if (m.creative_version == null) return t('Draft {id}', { id });
  return comma ? t('Draft {id}, version {version}', { id, version: m.creative_version }) : t('Draft {id} · version {version}', { id, version: m.creative_version });
};

/** A readable name: the draft it was made for, else the file's own name, else its id. */
export const mediaName = (m: MediaItem, t: Tx = plainTx): string =>
  draftWords(m, false, t) ?? (m.name?.trim() || t('File {id}', { id: shortId(m.asset_id) }));

/**
 * The page of the draft version the image was made for, so it shows that version and its image
 * and not the draft's latest one; the draft's page when the version was not sent; null when the
 * file belongs to no draft.
 */
export const mediaDraftHref = (m: MediaItem): string | null => {
  if (m.creative_id == null) return null;
  const draft = `/marketing/create/${encodeURIComponent(m.creative_id)}`;
  return m.creative_version != null ? `${draft}/versions/${m.creative_version}` : draft;
};

/** Where the file came from, for the details panel. */
export const mediaSource = (m: MediaItem, t: Tx = plainTx): string => draftWords(m, true, t) ?? t('Not attached to a draft');

/* ---------- Uploads (NRC-18 on NRC-3) ---------- */

type Tone = 'done' | 'waiting' | 'blocked' | 'neutral';

/** An upload's status as a word, a colour and what it means for the person who uploaded it. */
export const UPLOAD_STATE: Record<UploadState, { tone: Tone; word: string; hint: string }> = {
  PENDING_UPLOAD: { tone: 'waiting', word: 'Waiting for the file', hint: 'The file has not arrived yet. If the upload was closed before it finished, upload the file again.' },
  QUARANTINED: { tone: 'waiting', word: 'Held for checks', hint: 'Kept apart until the checks finish. It cannot be used yet.' },
  SCANNING: { tone: 'waiting', word: 'Being checked', hint: 'The server is checking the file. It cannot be used yet.' },
  READY: { tone: 'done', word: 'Ready', hint: 'Checked and in the library.' },
  REJECTED: { tone: 'blocked', word: 'Rejected', hint: 'The server refused the file. It cannot be used.' },
  EXPIRED: { tone: 'neutral', word: 'Not sent in time', hint: 'The file never arrived before its upload link ended. Upload it again.' },
};

/** Whether a release is on record for an uploaded file. None of these means someone verified it. */
export const AUTHORIZATION: Record<AuthorizationStatus, { tone: Tone; word: string }> = {
  NO_PERSON_DECLARED: { tone: 'neutral', word: 'No person declared' },
  MISSING: { tone: 'blocked', word: 'Release missing' },
  RECORDED: { tone: 'done', word: 'Release recorded' },
  EXPIRED: { tone: 'blocked', word: 'Release expired' },
};

/** A missing or expired release blocks approval and publishing for a file that shows a person. */
export const authorizationBlocks = (s: AuthorizationStatus): boolean => s === 'MISSING' || s === 'EXPIRED';

export const IDENTIFIABLE_WORD: Record<IdentifiablePerson, string> = { yes: 'Yes', no: 'No', unknown: 'Not sure' };

/** A video's length as m:ss ("1:30"), from VideoInfo.duration_ms. */
export const videoLength = (ms: number): string => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
