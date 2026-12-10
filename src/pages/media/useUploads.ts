import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query';
import { useSession } from '@/auth/AuthProvider';
import { assetKeys } from '@/api/assets';
import { isApiError } from '@/api/errors';
import { sendFile } from '@/api/http';
import { isUploadMoving, uploadKeys, uploadsApi, type Upload, type UploadCreate, type UploadLimits } from '@/api/uploads';
import { fileChecksum } from '@/lib/fileChecksum';
import { useIsSimulation } from '@/pages/shared/ui';

/** What the upload limits say for this environment. They change rarely. */
export function useUploadLimits(enabled = true): UseQueryResult<UploadLimits> {
  const { context } = useSession();
  return useQuery({
    queryKey: uploadKeys.limits(context.tenant.tenant_id),
    queryFn: ({ signal }) => uploadsApi.limits(signal),
    staleTime: 10 * 60_000,
    enabled,
  });
}

const FOLLOW_MS = 3000;
const FOLLOW_MS_SIM = 800;

/**
 * The newest uploads with their status (GET /assets/uploads). Checked again
 * every few seconds while one is still being inspected, so a refresh or a
 * second tab shows the same server-side state.
 */
export function useUploads(): UseQueryResult<Upload[]> {
  const { context } = useSession();
  const sim = useIsSimulation();
  return useQuery({
    queryKey: uploadKeys.list(context.tenant.tenant_id),
    queryFn: async ({ signal }) => (await uploadsApi.list(signal)).items,
    refetchInterval: (q) => (q.state.data?.some((u) => isUploadMoving(u.status)) ? (sim ? FOLLOW_MS_SIM : FOLLOW_MS) : false),
  });
}

/** The steps an upload goes through, named on screen while it runs. */
export type UploadStep = 'fingerprint' | 'sending' | 'checking';
export const UPLOAD_STEP_WORD: Record<UploadStep, string> = {
  fingerprint: 'Reading the file…',
  sending: 'Sending the file…',
  checking: 'The server is checking the file…',
};

/** The form's answers: everything the API needs except what is read from the file. */
export type UploadForm = Pick<UploadCreate, 'study_id' | 'authorization' | 'creative_id'>;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** How many times "complete" is retried while the storage has not seen the file yet. */
const COMPLETE_TRIES = 3;
/** How long the dialog follows the check before handing over to "Uploads in progress". */
const CHECK_TRIES = 20;

const newKey = (): string => `upload_${crypto.randomUUID().replace(/-/g, '')}`;

/**
 * Runs one upload: fingerprint, start, send the bytes, complete, then follow
 * the server's inspection for a while.
 *
 * - The same file and answers keep the same Idempotency-Key, so pressing
 *   Upload again after a failure continues the same upload instead of making a
 *   second one.
 * - An expired or refused upload address is replaced once with a fresh one.
 * - Resolves with the upload as last seen: READY, REJECTED, or still being
 *   checked (then "Uploads in progress" keeps following it).
 */
export function useMediaUpload(): { upload: UseMutationResult<Upload, Error, [File, UploadForm]>; step: UploadStep | null } {
  const { context } = useSession();
  const tenantId = context.tenant.tenant_id;
  const qc = useQueryClient();
  const sim = useIsSimulation();
  const [step, setStep] = useState<UploadStep | null>(null);
  const command = useRef<{ fingerprint: string; key: string } | null>(null);

  const upload = useMutation({
    mutationFn: async ([file, form]: [File, UploadForm]): Promise<Upload> => {
      const u = await runUpload(file, form, { sim, onStep: setStep, keyFor: (fingerprint) => {
        if (command.current?.fingerprint !== fingerprint) command.current = { fingerprint, key: newKey() };
        return command.current.key;
      } });
      // A finished upload (any outcome) is a new command next time, even for the same file.
      if (!isUploadMoving(u.status)) command.current = null;
      return u;
    },
    onSettled: () => {
      setStep(null);
      void qc.invalidateQueries({ queryKey: uploadKeys.list(tenantId) });
      void qc.invalidateQueries({ queryKey: assetKeys.mediaLibrary(tenantId) });
    },
  });
  return { upload, step };
}

/**
 * One upload from start to the server's answer: fingerprint, start, send the bytes, complete,
 * then follow the inspection for a while. `keyFor` gives the Idempotency-Key for this exact file
 * and form, so a retry continues the same upload. Shared by the Media page and Check an existing post.
 */
export async function runUpload(file: File, form: UploadForm, opts: {
  sim: boolean;
  onStep?: (step: UploadStep) => void;
  keyFor?: (fingerprint: string) => string;
}): Promise<Upload> {
  opts.onStep?.('fingerprint');
  const checksum = await fileChecksum(file);
  const body: UploadCreate = { ...form, name: file.name.slice(0, 255), mime_type: file.type, size_bytes: file.size, checksum_sha256: checksum };
  const key = opts.keyFor?.(JSON.stringify(body)) ?? newKey();

  let u = await uploadsApi.start(body, key);
  if (u.status === 'PENDING_UPLOAD' || u.status === 'EXPIRED') {
    if (!u.upload) u = await uploadsApi.uploadUrl(u.asset_id);
    opts.onStep?.('sending');
    try {
      if (u.upload) await sendFile(u.upload, file);
    } catch {
      // The address may have expired while the file was read: one fresh address, one more try.
      u = await uploadsApi.uploadUrl(u.asset_id);
      if (u.upload) await sendFile(u.upload, file);
    }
    u = await completeWhenReceived(u.asset_id, opts.sim);
  }

  opts.onStep?.('checking');
  for (let i = 0; i < CHECK_TRIES && isUploadMoving(u.status); i++) {
    await wait(opts.sim ? FOLLOW_MS_SIM / 4 : FOLLOW_MS);
    u = await uploadsApi.get(u.asset_id);
  }
  return u;
}

/** POST complete, retried briefly while storage has not seen the file yet (409 UPLOAD_NOT_RECEIVED). */
async function completeWhenReceived(assetId: string, sim: boolean): Promise<Upload> {
  for (let i = 1; ; i++) {
    try {
      return await uploadsApi.complete(assetId);
    } catch (e) {
      if (!(isApiError(e) && e.code === 'UPLOAD_NOT_RECEIVED') || i >= COMPLETE_TRIES) throw e;
      await wait(sim ? 100 : 1000 * i);
    }
  }
}
