import { z } from 'zod';
import { ApiError, isApiError } from './errors';
import { http, requestWithMeta } from './http';
import * as S from './schemas.gen';

/**
 * One approved post to several channel accounts with one publish (NRC-39 on Dinesh's NRC-68, API
 * PR #93, not merged). The API makes one ordinary
 * publication per account, in the order sent; each has its own state and its own retry
 * (POST /publications/{id}/retry). A refusal names the accounts that cannot take the post and
 * creates nothing: drop those accounts and send again with a new Idempotency-Key.
 */

/** The most accounts one approval, and so one batch, covers. */
export const MAX_BATCH_ACCOUNTS = 10;

/** The batch endpoints are #93's own, so its answers always carry batch_id: read with the generated schema. */
export type BatchItem = S.PublicationSummary;
export type PublicationBatchRead = S.PublicationBatchRead;
/** Everything POST /publications takes, with the accounts in a list instead of one. */
export type PublicationBatchCreate = S.PublicationBatchCreate;

/** One account the API refused in 409 PUBLICATION_BATCH_NOT_ALLOWED; nothing was created. */
const Refusal = z.object({
  channel_account_id: z.string(),
  /** ACCOUNT_NOT_AVAILABLE, ACCOUNT_NOT_COVERED, PUBLICATION_EXISTS, or a publication BlockReason. */
  reason: z.string(),
  message: z.string(),
  /** PUBLICATION_EXISTS only: the publication this version already has on that account. */
  publication_id: z.string().nullable().default(null),
});
export type BatchRefusal = z.infer<typeof Refusal>;

/** The refused accounts of a 409 PUBLICATION_BATCH_NOT_ALLOWED, or null for any other error. */
export function batchRefusals(e: unknown): BatchRefusal[] | null {
  if (!isApiError(e) || e.code !== 'PUBLICATION_BATCH_NOT_ALLOWED') return null;
  const parsed = z.object({ accounts: z.array(Refusal) }).safeParse(e.details);
  return parsed.success ? parsed.data.accounts : [];
}

const isSafeId = (id: string): boolean => id.trim() !== '' && !id.includes('/') && !id.includes('\\') && !id.includes('..');

/** A new key per publish the person asks for; the same key while that same request is retried. */
export const newBatchKey = (): string => `batch_${crypto.randomUUID().replace(/-/g, '')}`;

export const publicationBatchesApi = {
  /** One publication per account (202). The same key replays the batch already made. */
  create: async (body: PublicationBatchCreate, idempotencyKey: string): Promise<PublicationBatchRead> =>
    (await requestWithMeta('POST', '/publication-batches', S.PublicationBatchRead, { body, idempotencyKey })).data,

  get: async (batchId: string, signal?: AbortSignal): Promise<PublicationBatchRead> => {
    if (!isSafeId(batchId)) throw new ApiError(404);
    return http.get(`/publication-batches/${encodeURIComponent(batchId)}`, S.PublicationBatchRead, { signal });
  },
};
