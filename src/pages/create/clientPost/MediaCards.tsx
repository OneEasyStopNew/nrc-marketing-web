import { useRef, useState, type ReactElement } from 'react';
import { ImageFrame, videoFrameRatio } from '@/components/media/ImageFrame';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { FileInput } from '@astryxdesign/core/FileInput';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { useAsset } from '@/api/assets';
import {
  REGENERATION_PROMPT_MAX, clientCreativesApi, newClientKey,
  type ClientMedia, type VersionedCreative,
} from '@/api/clientCreatives';
import { isApiError } from '@/api/errors';
import type * as S from '@/api/schemas.gen';
import { clientFileProblem } from '@/api/uploads';
import { GeneratedImagePreview } from '@/components/media/GeneratedImagePreview';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Textarea } from '@/components/ui/Form';
import { Alert, SkeletonRows } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/context/LanguageContext';
import { ReleaseQuestions } from '@/pages/media/ReleaseQuestions';
import { NO_RELEASE_ANSWERS, authorizationOf, releaseErrors, type ReleaseAnswers, type ReleaseErrors } from '@/pages/media/releaseRules';
import { UPLOAD_STEP_WORD, runUpload, useUploadLimits, type UploadStep } from '@/pages/media/useUploads';
import { useIsSimulation } from '@/pages/shared/ui';
import { mediaName } from './clientRules';
import { useEstimate } from './useClientPost';

type Save = (body: S.ManualReplacement) => Promise<VersionedCreative | null>;

/**
 * One file of the post: its preview, and the two ways to change it. Replacing uploads a new file
 * (with its own person-and-release answers) and saves a new version, which is checked at once.
 * A paid regeneration is optional, needs the cost confirmed, and is offered only to roles that
 * may generate; while the backend has it switched off, the dialog says so.
 */
export function MediaCard({ versioned, media, canEdit, saving, onSave }: {
  versioned: VersionedCreative;
  media: ClientMedia;
  canEdit: boolean;
  saving: boolean;
  onSave: Save;
}): ReactElement {
  const t = useT();
  const { can } = useAuth();
  const { creative } = versioned;
  const [dialog, setDialog] = useState<'replace' | 'regenerate' | null>(null);
  const name = mediaName(media, creative.current.media.length, t);

  return (
    <Card>
      <CardHead title={name} icon={media.kind === 'video' ? 'play' : 'img'} />
      <CardBody>
        {media.kind === 'video'
          ? <VideoPreview assetId={media.asset_id} label={name} />
          : <GeneratedImagePreview assetId={media.asset_id} alt={name} provenance={false} />}
        <Text type="supporting" color="secondary">
          {t('{kind} · position {n} · checksum {sum}…', { kind: t(media.kind === 'video' ? 'Video' : 'Image'), n: media.position + 1, sum: media.checksum_sha256.slice(0, 12) })}
        </Text>
        {canEdit && (
          <VStack gap={2} hAlign="start">
            <Button variant="secondary" size="sm" icon="up" disabled={saving} onClick={() => setDialog('replace')}>Replace this file</Button>
            {can('generation:run') && media.kind === 'image' && (
              <Button variant="ghost" size="sm" icon="wand" onClick={() => setDialog('regenerate')}>Regenerate (paid)</Button>
            )}
            <Text type="supporting" color="secondary">{t('Nothing is generated while checking.')}</Text>
          </VStack>
        )}
      </CardBody>
      {dialog === 'replace' && <ReplaceDialog versioned={versioned} media={media} name={name} saving={saving} onSave={onSave} onClose={() => setDialog(null)} />}
      {dialog === 'regenerate' && <RegenerateDialog versioned={versioned} media={media} name={name} onClose={() => setDialog(null)} />}
    </Card>
  );
}

/** A stored video through its short-lived link; the link is used as the src and nowhere else. */
function VideoPreview({ assetId, label }: { assetId: string; label: string }) {
  const t = useT();
  const q = useAsset(assetId);
  if (q.isPending) return <SkeletonRows rows={3} />;
  if (!q.data?.download_url) return <Text type="body" color="secondary">{t('No preview available.')}</Text>;
  const ratio = q.data.width_px && q.data.height_px ? q.data.width_px / q.data.height_px : 9 / 16;
  return (
    <ImageFrame ratio={videoFrameRatio(ratio)} fit="contain">
      {/* eslint-disable-next-line jsx-a11y/media-has-caption -- the API gives no captions file for an uploaded video yet */}
      <video src={q.data.download_url} controls playsInline preload="metadata" aria-label={label} />
    </ImageFrame>
  );
}

/* ---------- Replace by hand ---------- */

function ReplaceDialog({ versioned, media, name, saving, onSave, onClose }: {
  versioned: VersionedCreative;
  media: ClientMedia;
  name: string;
  saving: boolean;
  onSave: Save;
  onClose: () => void;
}) {
  const t = useT();
  const { creative } = versioned;
  const sim = useIsSimulation();
  const limits = useUploadLimits();
  const [file, setFile] = useState<File | null>(null);
  const [release, setRelease] = useState<ReleaseAnswers>(NO_RELEASE_ANSWERS);
  const [errors, setErrors] = useState<ReleaseErrors & { file?: string }>({});
  const [step, setStep] = useState<UploadStep | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The same file and answers continue the same upload after a failure. */
  const command = useRef<{ fingerprint: string; key: string } | null>(null);

  const submit = async () => {
    const e: ReleaseErrors & { file?: string } = { ...releaseErrors(release) };
    if (!file) e.file = t(media.kind === 'video' ? 'Choose a video.' : 'Choose an image.');
    else if (!file.type.startsWith(`${media.kind}/`)) e.file = t(media.kind === 'video' ? 'Choose a video: a replacement is the same kind of file.' : 'Choose an image: a replacement is the same kind of file.');
    else if (limits.data) { const p = clientFileProblem(file, limits.data); if (p) e.file = p; }
    setErrors(e);
    const person = release.person;
    if (Object.values(e).some(Boolean) || !file || !person) return;
    setProblem(null);
    try {
      const u = await runUpload(file, { study_id: creative.study_id, creative_id: creative.id, authorization: authorizationOf({ ...release, person }) }, {
        sim, onStep: setStep,
        keyFor: (fingerprint) => {
          if (command.current?.fingerprint !== fingerprint) command.current = { fingerprint, key: newClientKey('upload') };
          return command.current.key;
        },
      });
      if (u.status === 'REJECTED') { command.current = null; setProblem(u.reason?.message ?? t('The server refused the file.')); return; }
      if (u.status !== 'READY') { setProblem(t('The server is still checking the file. Try again in a moment; the same file continues the same upload.')); return; }
      command.current = null;
      const ids = creative.current.media.map((m) => (m.position === media.position ? u.asset_id : m.asset_id));
      const saved = await onSave({ media_asset_ids: ids, note: `Replaced ${mediaName(media, creative.current.media.length).toLowerCase()}` });
      if (saved) onClose();
    } catch (err) {
      setProblem(isApiError(err) ? err.message : t('The upload did not finish. Press Replace again to continue it.'));
    } finally {
      setStep(null);
    }
  };

  const busy = step !== null || saving;
  const status = errors.file ? { type: 'error' as const, message: errors.file } : undefined;
  return (
    <Modal open onClose={onClose} title={t('Replace {name}', { name: name.toLowerCase() })} icon="up" size="lg"
      footer={(<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" icon="up" loading={busy} onClick={() => void submit()}>Replace and check</Button></>)}>
      <VStack gap={5}>
        <Text type="body" color="secondary">
          {t('The new file becomes version {a}, which is checked at once. Version {b} and its file stay as they were.', { a: creative.version + 1, b: creative.version })}
        </Text>
        <FileInput label={t('New file')} mode="dropzone" accept={media.kind === 'video' ? 'video/*' : 'image/*'} isRequired isDisabled={busy}
          value={file} onChange={(f) => { setFile(Array.isArray(f) ? f[0] ?? null : f); setErrors((x) => ({ ...x, file: undefined })); setProblem(null); }}
          description={t(media.kind === 'video' ? 'A video, the same kind as the file it replaces.' : 'An image, the same kind as the file it replaces.')}
          status={status} statusVariant="detached" />
        <ReleaseQuestions value={release} disabled={busy} errors={errors}
          onChange={(next) => { setRelease(next); setErrors((x) => ({ ...x, person: undefined, ref: undefined, ends: undefined })); }} />
        {step && <Text type="body" color="secondary" role="status">{t(UPLOAD_STEP_WORD[step])}</Text>}
        {problem && <Alert tone="blocked" title="The file was not used">{problem}</Alert>}
      </VStack>
    </Modal>
  );
}

/* ---------- Paid regeneration ---------- */

function RegenerateDialog({ versioned, media, name, onClose }: {
  versioned: VersionedCreative;
  media: ClientMedia;
  name: string;
  onClose: () => void;
}) {
  const t = useT();
  const { creative, etag } = versioned;
  const { toast } = useToast();
  const { context } = useSession();
  const estimate = useEstimate(creative.id, true);
  const [prompt, setPrompt] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const key = useRef(newClientKey('regenerate'));
  const est = estimate.data;
  const usable = !!est?.available;

  const submit = async () => {
    if (!est || !prompt.trim() || !agreed) return;
    setSending(true);
    setProblem(null);
    try {
      await clientCreativesApi.regenerate(creative.id, etag, {
        confirm: true, accepted_estimate_max_usd: est.estimate_max_usd, prompt: prompt.trim(), media_position: media.position,
      }, key.current);
      toast(t('Regeneration asked for'), 'done', t('The new picture comes back as a new version of this post, which is checked again.'));
      onClose();
    } catch (e) {
      if (!isApiError(e)) throw e;
      key.current = newClientKey('regenerate');
      if (e.code === 'ESTIMATE_CHANGED') { setAgreed(false); void estimate.refetch(); setProblem(t('The cost estimate changed. Check the new estimate and confirm again.')); }
      else setProblem(e.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={t('Regenerate {name}', { name: name.toLowerCase() })} icon="wand" size="lg"
      subtitle={context.tenant.name}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>{usable ? 'Cancel' : 'Close'}</Button>
          {usable && <Button variant="primary" icon="wand" loading={sending} disabled={!prompt.trim() || !agreed} onClick={() => void submit()}>Regenerate (paid)</Button>}
        </>
      )}>
      <VStack gap={4}>
        {estimate.isPending ? <SkeletonRows rows={2} />
          : estimate.isError ? <Alert tone="blocked" title="The cost estimate could not be read">Close this and try again.</Alert>
            : !usable ? (
              <Alert tone="waiting" title="Paid regeneration is not available yet">
                {est?.unavailable_reason ?? 'Replace the file by hand instead.'}
              </Alert>
            ) : (
              <VStack gap={4}>
                <Text type="body">
                  {t('This asks {provider} to make a new picture. It costs at most {cost} and is charged to this organisation. The current version stays as it is.', { provider: est.provider, cost: `$${est.estimate_max_usd}` })}
                </Text>
                <Textarea label={t('What should change')} rows={4} value={prompt} limit={REGENERATION_PROMPT_MAX} required
                  help={t('Describe the change, for example: remove the text across the top.')} onChange={(e) => setPrompt(e.target.value)} />
                <CheckboxInput label={t('I accept a cost of up to {cost}', { cost: `$${est.estimate_max_usd}` })} value={agreed} onChange={setAgreed} />
              </VStack>
            )}
        {problem && <Alert tone="blocked" title="Nothing was started">{problem}</Alert>}
      </VStack>
    </Modal>
  );
}
