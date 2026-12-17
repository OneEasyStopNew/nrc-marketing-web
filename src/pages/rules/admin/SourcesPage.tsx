import { useMemo, useRef, useState, type ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { FileInput, Switch } from '@/components/ui/fields';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/auth/AuthProvider';
import { isApiError } from '@/api/errors';
import { sendFile } from '@/api/http';
import { fileChecksum, POLICY_LIST_SIZE, policyAdminApi, policyFileProblem, type PolicySource, type PolicyUpload } from '@/api/policyAdmin';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Input } from '@/components/ui/Form';
import { Alert, EmptyState, ListArea, ListPager, PageHeader, TwoColumn } from '@/components/ui/Misc';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { fmtDateTime } from '@/lib/utils';
import { QueryState, useIsSimulation } from '@/pages/shared/ui';
import { ExtractionDot } from './labels';
import { RULEBOOKS_PATH, sourceHref } from './paths';
import { usePolicySourcePage, useRulebookChange } from './useRulebooks';
import { useT } from '@/context/LanguageContext';

/**
 * Policy files (NRC-20 on NRC-4): the source documents rulebooks are written
 * from, and uploading a new one. An upload runs in steps the screen names:
 * the file's fingerprint, sending it to the one-time storage address, the
 * server's safety scan, then registering it so the server reads its clauses.
 * An uploaded file is only a source: it changes no rulebook by itself.
 * The library is the main column; the upload form sits beside it for the
 * people who may upload, and under it on narrow screens.
 */
export default function SourcesPage(): ReactElement {
  const t = useT();
  // The API pages with a cursor and sends no total: the cursors of the pages seen so far.
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const sources = usePolicySourcePage(cursors[cursors.length - 1]);
  const columns = useMemo(() => sourceColumns(t), [t]);
  const { can } = useAuth();
  const list = sources.data?.items;
  const next = sources.data?.next_cursor ?? undefined;
  // Read the next page ahead, so Next turns on only when that page has files (14 Dec 2026).
  const ahead = usePolicySourcePage(next, next != null);
  const hasMore = next != null && !ahead.isPlaceholderData && (ahead.data?.items.length ?? 0) > 0;
  // A count only when every file is on this one page; otherwise it would be short.
  const count = list && cursors.length === 1 && !hasMore ? list.length : undefined;
  const library = (
    <Card aria-label="Policy library">
      <CardHead title="Policy library"
        badge={count !== undefined && <Text type="body" color="secondary">{count === 1 ? t('1 file') : t('{n} files', { n: count })}</Text>} />
      <QueryState query={{ isPending: sources.isPending, isError: sources.isError, error: sources.error, data: list, refetch: sources.refetch }} what="the policy files"
        empty={<EmptyState icon="doc" title="No policy files yet" description="Upload the first source document with the form Upload a policy file." />}>
        {(rows) => (
          <ListArea
            pager={(hasMore || cursors.length > 1) ? (
              <ListPager page={cursors.length} pageSize={POLICY_LIST_SIZE} shown={rows.length} hasMore={hasMore} sizes={[POLICY_LIST_SIZE]} what="files"
                onPage={(n) => setCursors(n > cursors.length ? (hasMore && next ? [...cursors, next] : cursors) : cursors.slice(0, Math.max(1, n)))}
                onPageSize={() => undefined} />
            ) : null}>
            <Table<PolicySource> data={rows} columns={columns} idKey="id" density="balanced" dividers="rows" verticalAlign="top" textOverflow="wrap" />
          </ListArea>
        )}
      </QueryState>
    </Card>
  );
  return (
    <VStack gap={6}>
      <PageHeader
        crumbs={[{ label: 'Rulebook', to: '/marketing/rules' }, { label: 'Rulebooks', to: RULEBOOKS_PATH }, { label: 'Policy files' }]}
        title="Policy files"
        description="The source documents rulebooks are written from. Uploading a file changes no rulebook by itself."
      />
      {can('policy:manage')
        ? <TwoColumn scrollSeparately={false}>{library}<UploadCard /></TwoColumn>
        : library}
    </VStack>
  );
}

function sourceColumns(t: ReturnType<typeof useT>): TableColumn<PolicySource>[] {
  return [
    {
      key: 'title', header: t('File'), width: proportional(1, { minWidth: 180 }),
      renderCell: (s) => (
        <HStack gap={2} vAlign="start">
          <Icon name="doc" color="secondary" />
          <VStack gap={1} hAlign="start">
            <Link href={sourceHref(s.id)}>{s.title}</Link>
            {s.is_synthetic && <Badge variant="regulatory">Synthetic</Badge>}
          </VStack>
        </HStack>
      ),
    },
    { key: 'extraction_state', header: t('Clauses'), width: pixel(140), renderCell: (s) => <ExtractionDot state={s.extraction_state} /> },
    { key: 'page_count', header: t('Pages'), width: pixel(84), align: 'end', renderCell: (s) => <Text type="body" hasTabularNumbers>{s.page_count ?? '–'}</Text> },
    { key: 'created_at', header: t('Added'), width: pixel(136), renderCell: (s) => <Text type="body" color="secondary">{fmtDateTime(s.created_at)}</Text> },
  ];
}

type Step = 'idle' | 'fingerprint' | 'sending' | 'scanning' | 'registering';
const STEP_WORD: Record<Exclude<Step, 'idle'>, string> = {
  fingerprint: 'Reading the file…',
  sending: 'Sending the file…',
  scanning: 'The server is checking the file for safety…',
  registering: 'Adding it to the policy files…',
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function UploadCard(): ReactElement {
  const { toast } = useToast();
  const t = useT();
  const navigate = useNavigate();
  const sim = useIsSimulation();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState<'en' | 'es'>('en');
  const [synthetic, setSynthetic] = useState(false);
  const [step, setStep] = useState<Step>('idle');
  /** A mistake in the form, shown on the field it belongs to. */
  const [errors, setErrors] = useState<{ file?: string; title?: string }>({});
  /** The File field refused the last file itself and is showing why; a message from here would replace its reason. */
  const [refused, setRefused] = useState(false);
  /** Same key when the same file is retried, so the server returns the same upload. */
  const key = useRef<{ file: File; key: string } | null>(null);

  const register = useRulebookChange(async (f: File) => {
    setStep('fingerprint');
    const checksum = await fileChecksum(f);
    if (key.current?.file !== f) key.current = { file: f, key: crypto.randomUUID() };
    let u: PolicyUpload = await policyAdminApi.startUpload({ name: f.name, mime_type: f.type, size_bytes: f.size, checksum_sha256: checksum }, key.current.key);
    if (u.status === 'PENDING_UPLOAD') {
      if (!u.upload) u = await policyAdminApi.uploadUrl(u.upload_id);
      setStep('sending');
      if (u.upload) await sendFile(u.upload, f);
      u = await policyAdminApi.completeUpload(u.upload_id);
    }
    setStep('scanning');
    for (let i = 0; i < 60 && (u.status === 'SCANNING' || u.status === 'QUARANTINED'); i++) {
      await wait(sim ? 200 : 2000);
      u = await policyAdminApi.upload(u.upload_id);
    }
    if (u.status !== 'READY') throw new Error(u.reason?.message ?? (u.status === 'REJECTED' ? 'The server refused the file.' : 'The file check did not finish. Try again.'));
    setStep('registering');
    return policyAdminApi.createSource({ upload_id: u.upload_id, title: title.trim(), source_ref: f.name, is_synthetic: synthetic, language });
  });

  const submit = () => {
    if (!file) { if (!refused) setErrors({ file: 'Choose a file.' }); return; }
    const fileProblem = policyFileProblem(file);
    if (fileProblem) { setErrors({ file: fileProblem }); return; }
    if (!title.trim()) { setErrors({ title: 'Give the file a title.' }); return; }
    setErrors({});
    register.mutate([file], {
      onSuccess: (s) => {
        toast('Policy file added', 'done', 'The server is reading its clauses. No rulebook changed.');
        key.current = null;
        void navigate(sourceHref(s.id));
      },
      onSettled: () => setStep('idle'),
    });
  };

  return (
    <Card aria-label="Upload a policy file">
      <CardHead title="Upload a policy file" />
      <FileInput label="File" mode="dropzone" placeholder="Choose a file or drop it here" accept="application/pdf,text/plain,text/markdown" isRequired value={file}
        onChange={(f) => {
          const next = Array.isArray(f) ? f[0] ?? null : f;
          // The field reports a file it refused as "no file". With nothing attached before, that can only be a refusal.
          setRefused(!next && !file);
          setFile(next);
          setErrors({});
        }}
        labelTooltip="The policy document to add: PDF, plain text or Markdown, up to 50 MB."
        status={errors.file ? { type: 'error', message: errors.file } : undefined} statusVariant="detached" />
      <Input label="Title" required value={title} plain error={errors.title}
        onChange={(e) => { setTitle(e.target.value); setErrors((x) => ({ ...x, title: undefined })); }} />
      <Select label="Language" plain value={language} onChange={(e) => setLanguage(e.target.value as 'en' | 'es')}>
        <option value="en">English</option><option value="es">Spanish</option>
      </Select>
      <Switch label="Synthetic test document" value={synthetic} onChange={setSynthetic} labelTooltip="Switch on for placeholder documents used for testing, never the real policy." />
      {register.error && <Alert tone="blocked" title="The file was not added">{isApiError(register.error) ? register.error.message : register.error.message}</Alert>}
      {step !== 'idle' && <Text type="body" color="secondary" role="status">{t(STEP_WORD[step])}</Text>}
      <HStack gap={3} vAlign="center" wrap="wrap">
        <Button variant="primary" icon="up" loading={register.isPending} onClick={submit}>Upload</Button>
      </HStack>
    </Card>
  );
}
