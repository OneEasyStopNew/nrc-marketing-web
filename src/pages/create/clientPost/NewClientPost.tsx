import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@/components/ui/Text';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { CLIENT_CAPTION_MAX, MAX_IMAGES, clientCreativesApi, newClientKey } from '@/api/clientCreatives';
import { fieldErrorsOf } from '@/api/creatives';
import { isApiError } from '@/api/errors';
import type { Channel, Language, PostFormatKind } from '@/api/session';
import { clientFileProblem } from '@/api/uploads';
import { Button } from '@/components/ui/Button';
import { Card, CardFoot } from '@/components/ui/Card';
import { Select, Textarea } from '@/components/ui/Form';
import { EmptyState } from '@/components/ui/Misc';
import { PageNotice } from '@/components/ui/PageNotice';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/context/LanguageContext';
import { charCount } from '@/lib/utils';
import { ReleaseQuestions } from '@/pages/media/ReleaseQuestions';
import { NO_RELEASE_ANSWERS, authorizationOf, releaseErrors, type ReleaseAnswers, type ReleaseErrors } from '@/pages/media/releaseRules';
import { runUpload, useUploadLimits } from '@/pages/media/useUploads';
import { useIsSimulation } from '@/pages/shared/ui';
import { StudyFacts, Step, formatKey, formatLabel, languageLabel } from '../parts';
import { moveItem } from './order';
import { UploadTiles, type Picked } from './UploadTiles';
import { fileLimit, kindOf, planAdd } from './uploadRules';
import { postKey } from './useClientPost';

type Errors = Partial<Record<'study_id' | 'caption' | 'files' | 'post_format' | 'language', string>> & ReleaseErrors;

/**
 * Checking a post the client already made (NRC-41 on POST /client-creatives): the caption and the
 * existing images or video, the study it is for and where it will go. No brief, no generation and
 * no social account are needed. Each file is uploaded through NRC-3 with the person-and-release
 * answers, given once for all the files of the post. Saving creates version 1 and checks it.
 */
export function NewClientPost(): ReactElement {
  const { context } = useSession();
  const { can } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();
  const t = useT();
  const sim = useIsSimulation();
  const limits = useUploadLimits();
  const recruiting = context.studies.filter((s) => s.recruitment_status === 'recruiting');
  const [studyId, setStudyId] = useState(recruiting[0]?.study_id ?? '');
  const study = recruiting.find((s) => s.study_id === studyId) ?? null;
  const first = context.post_formats[0];
  const [setup, setSetup] = useState<{ language: Language; channel: Channel; post_format: PostFormatKind }>({
    language: context.languages[0] ?? 'en', channel: first?.channel ?? 'facebook', post_format: first?.post_format ?? 'feed_image',
  });
  const [release, setRelease] = useState<ReleaseAnswers>(NO_RELEASE_ANSWERS);
  const [caption, setCaption] = useState('');
  const [files, setFiles] = useState<Picked[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  /** Same key when the same post is saved again after a lost answer. */
  const pendingCreate = useRef<{ body: string; key: string } | null>(null);
  /** What was left out of the last files chosen, and why. */
  const [notes, setNotes] = useState('');
  /** Previews read from the chosen files, in memory only; let go when the page closes. */
  const previews = useRef(new Set<string>());
  useEffect(() => { const urls = previews.current; return () => urls.forEach((u) => URL.revokeObjectURL(u)); }, []);

  if (!recruiting.length) {
    return (
      <Card>
        <EmptyState icon="clock" title="No study is recruiting right now"
          description="A post is checked against a recruiting study's approved facts. Checking opens again when a study is recruiting." />
      </Card>
    );
  }

  // How many files this format holds, and its shape for the one-file preview ("4:5" is 4/5).
  const limit = fileLimit(setup.post_format);
  const [rw, rh] = (context.post_formats.find((f) => formatKey(f) === formatKey(setup))?.aspect_ratio ?? '1:1').split(':').map(Number);
  const ratio = rw > 0 && rh > 0 ? rw / rh : 1;

  const ready = files.flatMap((f) => (f.upload?.status === 'READY' ? [f.upload] : []));
  const uploading = files.some((f) => f.uploading);
  const problems = files.filter((f) => f.error || (f.upload && f.upload.status !== 'READY'));
  const videos = ready.filter((u) => u.mime_type.startsWith('video/')).length;
  // Uploads belong to a study and carry the release answers: both stay fixed while there are files.
  const locked = files.length > 0;

  const upload = async (list: File[], replace: boolean) => {
    const person = release.person;
    if (!person) return;
    const added: Picked[] = list.map((file) => {
      const previewUrl = URL.createObjectURL(file);
      previews.current.add(previewUrl);
      return { localId: crypto.randomUUID(), name: file.name, kind: kindOf(file.type) ?? 'image', bytes: file.size, previewUrl, uploading: true };
    });
    setFiles((fs) => (replace ? added : [...fs, ...added]));
    setErrors((e) => ({ ...e, files: undefined }));
    const form = { study_id: studyId, authorization: authorizationOf({ ...release, person }) };
    await Promise.all(list.map(async (file, i) => {
      const localId = added[i].localId;
      const early = limits.data ? clientFileProblem(file, limits.data, t) : null;
      if (early) {
        setFiles((fs) => fs.map((f) => (f.localId === localId ? { ...f, uploading: false, error: early } : f)));
        return;
      }
      try {
        const u = await runUpload(file, form, { sim });
        setFiles((fs) => fs.map((f) => (f.localId === localId ? { ...f, uploading: false, upload: u } : f)));
      } catch (e) {
        const msg = isApiError(e) ? e.message : t('The upload did not finish.');
        setFiles((fs) => fs.map((f) => (f.localId === localId ? { ...f, uploading: false, error: msg } : f)));
      }
    }));
  };

  /** Adds what fits: up to 10 images or one video. Files of the other kind replace the old ones, with Undo. */
  const addFiles = (list: File[]) => {
    const missing = { ...(studyId ? {} : { study_id: t('Choose the study this post is for.') }), ...releaseErrors(release) };
    if (Object.keys(missing).length) {
      setErrors((e) => ({ ...e, ...missing }));
      setNotes(t('Answer the questions about people in the files first. The answers are sent with every file.'));
      return;
    }
    const plan = planAdd(files.map((f) => f.kind), list.map((f) => kindOf(f.type)), limit, t);
    setNotes(plan.notes.join(' '));
    const chosen = plan.accepted.map((i) => list[i]);
    if (!chosen.length) return;
    if (plan.replaces) {
      const before = files;
      const gone = files.length === 1 ? files[0].name : plan.replaces === 'video' ? t('the video') : t('the earlier images');
      toast(t('Replaced {name}', { name: gone }), 'info', undefined, { label: 'Undo', onClick: () => setFiles(before) });
    }
    void upload(chosen, plan.replaces !== null);
  };

  const removeFile = (localId: string) => {
    const before = files;
    const gone = files.find((f) => f.localId === localId);
    setFiles((fs) => fs.filter((f) => f.localId !== localId));
    setErrors((e) => ({ ...e, files: undefined }));
    if (gone) toast(t('Removed {name}', { name: gone.name }), 'info', undefined, { label: 'Undo', onClick: () => setFiles(before) });
  };

  /** Obvious completeness and limits; the backend stays authoritative. */
  const localErrors = (): Errors => {
    const e: Errors = {};
    if (!studyId) e.study_id = t('Choose the study this post is for.');
    if (charCount(caption) > CLIENT_CAPTION_MAX) e.caption = t('Shorten the caption to {max} characters.', { max: CLIENT_CAPTION_MAX });
    if (!caption.trim() && !ready.length) e.caption = t('Add the caption, the files, or both.');
    if (uploading) e.files = t('Wait for the uploads to finish.');
    else if (problems.length) e.files = t('Remove the files that could not be used.');
    else if (videos && ready.length > 1) e.files = t('A post holds images or one video, not both. Remove the extra files.');
    else if (ready.length > limit) e.files = limit === 1 ? t('A feed post takes one image or one video. Remove the extra files.') : t('A carousel holds up to {max} images.', { max: MAX_IMAGES });
    return e;
  };

  const save = async () => {
    const e = localErrors();
    setErrors(e);
    if (Object.keys(e).length) return;
    const body = { study_id: studyId, ...setup, caption: caption.trim() ? caption : null, media_asset_ids: ready.map((u) => u.asset_id) };
    const sig = JSON.stringify(body);
    if (pendingCreate.current?.body !== sig) pendingCreate.current = { body: sig, key: newClientKey('client_post') };
    setSaving(true);
    try {
      const created = await clientCreativesApi.create(body, pendingCreate.current.key);
      pendingCreate.current = null;
      qc.setQueryData(postKey(context.tenant.tenant_id, created.creative.id), created);
      // The check starts from the saved version. If it cannot start now, the post's
      // page says "Not checked yet" and offers the check again.
      await clientCreativesApi.startReport(created.creative.id, created.creative.version, newClientKey('report'))
        .then(() => qc.invalidateQueries({ queryKey: postKey(context.tenant.tenant_id, created.creative.id) }))
        .catch(() => undefined);
      void navigate(`/marketing/create/check/${encodeURIComponent(created.creative.id)}`);
    } catch (err) {
      if (!isApiError(err)) throw err;
      const fields = fieldErrorsOf(err) as Errors;
      if (Object.keys(fields).length) setErrors(fields);
      else if (err.kind === 'not_found') toast('A file or the study is no longer available', 'blocked', 'Remove the files and add them again, or choose the study again.');
      else toast('The post could not be saved', 'blocked', err.retryable ? 'Try again in a moment.' : err.message);
      if (!err.retryable) pendingCreate.current = null;
    } finally {
      setSaving(false);
    }
  };

  const lockedHelp = locked ? t('Remove the files to change this; they were uploaded for this study with these answers.') : undefined;

  return (
    <Card>
      <PageNotice id="check-only" tone="info" title="Checking only, nothing is generated">
        The caption and files are checked against the study's approved facts and the policy rules. No AI image or video is made, so there is no generation cost.
      </PageNotice>

      <Step n={1} icon="study" title="Study">
        <VStack gap={3}>
          <Select label="Study" info={`${t('The approved study this post is checked against.')}${lockedHelp ? ` ${lockedHelp}` : ''}`} required value={studyId} error={errors.study_id} disabled={locked}
            onChange={(e) => { setStudyId(e.target.value); setErrors((x) => ({ ...x, study_id: undefined })); }}>
            <option value="" disabled>Choose a study</option>
            {recruiting.map((s) => <option key={s.study_id} value={s.study_id}>{s.study_title}</option>)}
          </Select>
          {study && <StudyFacts study={study} />}
        </VStack>
      </Step>

      <Step n={2} icon="mega" title="Where it goes">
        <Grid columns={{ minWidth: 220 }} gap={4}>
          <Select label="Post format" info="The kind of post and the network it is for, for example a Facebook feed image. It sets the picture shape." value={formatKey(setup)} error={errors.post_format}
            onChange={(e) => {
              const f = context.post_formats.find((x) => formatKey(x) === e.target.value);
              if (f) setSetup((s) => ({ ...s, channel: f.channel, post_format: f.post_format }));
            }}>
            {/* Checking an existing post is about its images: a text post format (API #95) has none. */}
            {context.post_formats.filter((f) => f.has_image !== false).map((f) => <option key={formatKey(f)} value={formatKey(f)}>{formatLabel(f, t)}</option>)}
          </Select>
          <Select label="Language" plain value={setup.language} error={errors.language}
            onChange={(e) => { const l = context.languages.find((x) => x === e.target.value); if (l) setSetup((s) => ({ ...s, language: l })); }}>
            {context.languages.map((l) => <option key={l} value={l}>{languageLabel(l, t)}</option>)}
          </Select>
        </Grid>
      </Step>

      <Step n={3} icon="user" title="People in the files">
        <VStack gap={3}>
          <ReleaseQuestions many value={release} errors={errors} disabled={locked}
            onChange={(next) => { setRelease(next); setNotes(''); setErrors((x) => ({ ...x, person: undefined, ref: undefined, ends: undefined })); }} />
          <Text type="supporting" color="secondary">
            {lockedHelp ?? t('Answered once for every file of this post. Skip nothing: a file without these answers cannot be uploaded.')}
          </Text>
        </VStack>
      </Step>

      <Step n={4} icon="doc" title="The post as it is">
        <VStack gap={4}>
          <Textarea label="Caption" plain rows={5} value={caption} limit={CLIENT_CAPTION_MAX} error={errors.caption}
            onChange={(e) => { setCaption(e.target.value); setErrors((x) => ({ ...x, caption: undefined })); }} />
          <UploadTiles files={files} limit={limit} ratio={ratio} error={errors.files} notes={notes} disabled={saving}
            onAdd={addFiles} onRemove={removeFile} onMove={(from, to) => setFiles((fs) => moveItem(fs, from, to))}
            // From Media: an upload of this study joins as it is; a one-file post swaps it in.
            studyId={studyId} onPick={(f) => { setFiles((fs) => (limit === 1 ? [f] : [...fs, f])); setErrors((e) => ({ ...e, files: undefined })); }} />
        </VStack>
      </Step>

      <CardFoot>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <Button variant="primary" icon="shield" loading={saving} disabled={!can('creative:write') || uploading} onClick={() => void save()}>
            Save and check
          </Button>
          <Text type="supporting" color="secondary">
            {can('creative:write') ? t('This is an automated check, not an approval.') : t('Your role cannot add posts here.')}
          </Text>
        </HStack>
      </CardFoot>
    </Card>
  );
}
