import { useRef, useState, type ReactElement } from 'react';
import { InfoTip } from '@/components/ui/InfoTip';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DateInput, FileInput } from '@/components/ui/fields';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@/components/ui/Text';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { isApiError, fieldMessagesOf } from '@/api/errors';
import {
  MAX_IMPORT_CHARS, StudyFileRejected, studiesApi,
  type StudyImportReport, type StudyImportRow, type StudySaved,
} from '@/api/studies';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input, Textarea } from '@/components/ui/Form';
import { Alert, ListPager } from '@/components/ui/Misc';
import { Drawer } from '@/components/ui/Overlay';
import { Selector } from '@/components/ui/Selector';
import { useToast } from '@/components/ui/Toast';
import { QueryState } from '@/pages/shared/ui';
import { missingWordingText } from './studyRules';
import { useT } from '@/context/LanguageContext';
import {
  IMPORT_COLUMNS, IMPORT_RESULT, LIMITS, approvedAtOf, emptyForm, fileRejectedLines, formFrom, nextKey, savedText, toWrite,
  type FormErrors, type StudyForm, type WordingRow,
} from './studyAdminRules';

/**
 * Adding, editing and importing studies (NRC-73) on Dinesh's API PR #94 (NRC-72). Admins only
 * (membership:manage), behind the studyAdmin flag. A save is a new version of the approved facts;
 * drafts already made keep the version they were made with. The IRB number is not here: it stays
 * on the study's ad settings (NRC-65).
 */

type IsoDay = `${number}${number}${number}${number}-${number}${number}-${number}${number}`;
const todayOf = (): IsoDay => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` as IsoDay;
};
const asDay = (v: string): IsoDay | undefined => (v ? (v as IsoDay) : undefined);

/** After any save: the list, the drawer and the Create post study picker (context.studies) read again. */
function useAfterSave(): () => Promise<void> {
  const qc = useQueryClient();
  const { context } = useSession();
  const { reloadContext } = useAuth();
  const tenant = context.tenant.tenant_id;
  return async () => {
    await qc.invalidateQueries({ queryKey: ['studies', tenant] });
    await reloadContext();
  };
}

/* ---------- Add study and Edit ---------- */

export function StudyFormDrawer({ studyId, onClose, onSaved }: {
  /** Null adds a study; an id saves a new version of it. */
  studyId: string | null;
  onClose: () => void;
  onSaved?: (saved: StudySaved) => void;
}): ReactElement {
  const t = useT();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const study = useQuery({
    queryKey: ['studies', tenant, 'full', studyId],
    queryFn: ({ signal }) => studiesApi.getFull(studyId ?? '', signal),
    enabled: !!studyId,
  });
  const title = studyId ? t('Edit {title}', { title: study.data?.title ?? t('study') }) : t('Add study');
  if (!studyId) return <FormBody title={title} studyId={null} start={emptyForm(todayOf())} version={0} onClose={onClose} onSaved={onSaved} />;
  return (
    <QueryState query={study} what="this study">
      {(s) => s.latest_snapshot
        ? <FormBody title={title} studyId={studyId} start={formFrom(s.latest_snapshot, todayOf())} version={s.latest_snapshot.version} onClose={onClose} onSaved={onSaved} />
        : <FormBody title={title} studyId={studyId} start={{ ...emptyForm(todayOf()), title: s.title, externalRef: s.external_ref ?? '' }} version={0} onClose={onClose} onSaved={onSaved} />}
    </QueryState>
  );
}

function FormBody({ title, studyId, start, version, onClose, onSaved }: {
  title: string; studyId: string | null; start: StudyForm; version: number; onClose: () => void; onSaved?: (saved: StudySaved) => void;
}): ReactElement {
  const { toast, apiError } = useToast();
  const t = useT();
  const afterSave = useAfterSave();
  const [form, setForm] = useState<StudyForm>(start);
  const [errors, setErrors] = useState<FormErrors>({});
  const set = <K extends keyof StudyForm>(k: K, v: StudyForm[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const save = useMutation({
    mutationFn: async () => {
      const w = toWrite(form, todayOf(), t);
      if (!w.body) { setErrors(w.errors); return null; }
      setErrors({});
      const { external_ref: externalRef, ...snapshot } = w.body;
      return studyId ? studiesApi.saveVersion(studyId, snapshot) : studiesApi.create({ ...snapshot, external_ref: externalRef ?? null });
    },
    onSuccess: async (saved) => {
      if (!saved) return;
      await afterSave();
      toast(savedText(saved, form.title.trim(), t), saved.result === 'unchanged' ? 'info' : 'done');
      onSaved?.(saved);
      onClose();
    },
    onError: (e) => {
      if (isApiError(e) && (e.details as { reason?: string } | undefined)?.reason === 'STUDY_EXISTS') {
        setErrors({ externalRef: t('A study with this protocol number already exists. Open it and save a new version instead.') });
        return;
      }
      const fields = fieldMessagesOf(e);
      if (Object.keys(fields).length) { setErrors(mapApiFields(fields, t)); return; }
      apiError(e);
    },
  });
  const count = Object.values(errors).filter(Boolean).length;

  return (
    <Drawer open onClose={onClose} title={title} width={640}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            {studyId ? t('Save as version {n}', { n: version + 1 }) : t('Add study')}
          </Button>
        </>
      )}>
      <VStack gap={6}>
        {studyId
          ? <Alert tone="info" title={t('Saving makes version {n}', { n: version + 1 })}>Drafts already made keep the version they were made with. If nothing changed, no version is saved.</Alert>
          : <Text type="body" color="secondary">{t('The study is saved as version 1 of its approved facts. Creators can pick it on Create post as soon as it is saved.')}</Text>}
        {count > 0 && <Alert tone="blocked" title={count === 1 ? t('Fix 1 field') : t('Fix {n} fields', { n: count })}>Nothing was saved. Each field to fix is marked below.</Alert>}

        <Section title="Study">
          {!studyId && (
            <Input label="Study reference" value={form.externalRef} error={errors.externalRef}
              help="The key an import matches on. Leave empty and one is given." onChange={(e) => set('externalRef', e.target.value)} />
          )}
          <Input label="Title" plain required value={form.title} error={errors.title} onChange={(e) => set('title', e.target.value)} />
          <Grid columns={{ minWidth: 220, repeat: 'fill' }} gap={4}>
            <Input label="Protocol number" plain value={form.protocolNumber} error={errors.protocolNumber} onChange={(e) => set('protocolNumber', e.target.value)} />
            <Input label="Sponsor" plain value={form.sponsor} error={errors.sponsor} onChange={(e) => set('sponsor', e.target.value)} />
          </Grid>
          <Input label="Condition" plain required value={form.condition} error={errors.condition} onChange={(e) => set('condition', e.target.value)} />
        </Section>

        <Section title="Who can join">
          <Textarea label="Eligibility summary" plain required rows={4} limit={LIMITS.eligibility} value={form.eligibility} error={errors.eligibility}
            onChange={(e) => set('eligibility', e.target.value)} />
          <Grid columns={{ minWidth: 160, repeat: 'fill' }} gap={4}>
            <Input label="Minimum age" plain value={form.minAge} error={errors.minAge} onChange={(e) => set('minAge', e.target.value)} />
            <Input label="Maximum age" plain value={form.maxAge} error={errors.maxAge} onChange={(e) => set('maxAge', e.target.value)} />
          </Grid>
          <Textarea label="Sites" required rows={3} help={t('One site per line, up to {n}.', { n: LIMITS.sites })} value={form.sites} error={errors.sites}
            onChange={(e) => set('sites', e.target.value)} />
        </Section>

        <Section title="Recruitment">
          <Selector label="Recruitment status" plain width="100%" value={form.recruitmentStatus}
            options={[{ value: 'recruiting', label: 'Recruiting' }, { value: 'closed', label: 'Closed' }]}
            onChange={(v) => set('recruitmentStatus', v === 'closed' ? 'closed' : 'recruiting')} />
          <Grid columns={{ minWidth: 200, repeat: 'fill' }} gap={4}>
            <DateInput label="Recruitment starts" plain width="100%" hasClear value={asDay(form.startsOn)} onChange={(v) => set('startsOn', v ?? '')} />
            <DateInput label="Recruitment ends" plain width="100%" hasClear value={asDay(form.endsOn)} min={asDay(form.startsOn)} onChange={(v) => set('endsOn', v ?? '')}
              status={errors.endsOn ? { type: 'error', message: errors.endsOn } : undefined} />
          </Grid>
          <Input label="Compensation statement" plain value={form.compensation} error={errors.compensation} onChange={(e) => set('compensation', e.target.value)} />
          <Input label="Contact page" plain type="url" placeholder="https://" value={form.contactUrl} error={errors.contactUrl} onChange={(e) => set('contactUrl', e.target.value)} />
        </Section>

        <WordingRows title="Approved claims" what="claim" rows={form.claims} errors={errors} max={LIMITS.claims}
          info="A claim is a statement about the study that is approved for use in posts. It is not a money or insurance claim. A post may say only what is listed here."
          description="Posts may say only these claims. At least one."
          onChange={(rows) => { setForm((f) => ({ ...f, claims: rows })); setErrors((e) => withoutRows(e, 'claims')); }} />
        <WordingRows title="Required disclosures" what="disclosure" rows={form.disclosures} errors={errors} max={LIMITS.disclosures}
          info="A disclosure is wording that every post about this study must include. A post without it is not allowed to go out."
          description="Text every post must carry. None is allowed."
          onChange={(rows) => { setForm((f) => ({ ...f, disclosures: rows })); setErrors((e) => withoutRows(e, 'disclosures')); }} />

        <Section title="Approval">
          <Grid columns={{ minWidth: 220, repeat: 'fill' }} gap={4}>
            <Input label="Approved by" required type="email" plain placeholder="E-mail or record id" value={form.approvedBy} error={errors.approvedBy}
              onChange={(e) => set('approvedBy', e.target.value)} />
            <DateInput label="Approved on" plain isRequired width="100%" value={asDay(form.approvedOn)} max={todayOf()} onChange={(v) => set('approvedOn', v ?? '')}
              status={errors.approvedOn ? { type: 'error', message: errors.approvedOn } : undefined} />
          </Grid>
        </Section>
      </VStack>
    </Drawer>
  );
}

/** #94's 422 field names, as the form's. */
function mapApiFields(fields: Record<string, string>, t: ReturnType<typeof useT>): FormErrors {
  const names: Record<string, keyof StudyForm> = {
    external_ref: 'externalRef', title: 'title', condition: 'condition', eligibility_summary: 'eligibility', min_age: 'minAge', max_age: 'maxAge',
    sites: 'sites', recruitment_ends_at: 'endsOn', contact_url: 'contactUrl', approved_claims: 'claims', required_disclosures: 'disclosures',
    approved_by: 'approvedBy', approved_at: 'approvedOn', protocol_number: 'protocolNumber', sponsor: 'sponsor', compensation_statement: 'compensation',
  };
  const out: FormErrors = {};
  for (const [k, raw] of Object.entries(fields)) {
    // A check across fields arrives on the whole body ("snapshot"); its message names the field.
    const named = names[k] ?? Object.entries(names).find(([api]) => raw.includes(api))?.[1];
    const msg = raw.replace(/^Value error, /, '');
    out[named ?? 'title'] = named === 'approvedOn' && msg.includes('future') ? t('The approval date cannot be in the future.') : msg;
  }
  return out;
}

function withoutRows(e: FormErrors, prefix: 'claims' | 'disclosures'): FormErrors {
  const kept: FormErrors = Object.fromEntries(Object.entries(e).filter(([k]) => k !== prefix && !k.startsWith(`${prefix}.`)));
  return kept;
}

function Section({ title, children }: { title: string; children: ReactElement | (ReactElement | false)[] }): ReactElement {
  const t = useT();
  return (
    <VStack gap={4}>
      <Heading level={3}>{t(title)}</Heading>
      {children}
    </VStack>
  );
}

function WordingRows({ title, what, info, description, rows, errors, max, onChange }: {
  title: string; what: 'claim' | 'disclosure'; info: string; description: string; rows: WordingRow[]; errors: FormErrors; max: number; onChange: (rows: WordingRow[]) => void;
}): ReactElement {
  const t = useT();
  const field = what === 'claim' ? 'claims' : 'disclosures';
  const word = what === 'claim' ? 'Claim' : 'Disclosure';
  return (
    <VStack gap={4}>
      <VStack gap={1}>
        <HStack gap={1} vAlign="center">
          <Heading level={3}>{t(title)}</Heading>
          <InfoTip text={info} label={t('About {what}', { what: t(title).toLowerCase() })} />
        </HStack>
        <Text type="supporting" color="secondary">{t(description)}</Text>
      </VStack>
      {errors[field] && <Alert tone="blocked">{errors[field]}</Alert>}
      {rows.map((r, i) => (
        <HStack key={r.key} gap={2} vAlign="end">
          <StackItem size="fill">
            <Textarea label={t('{word} {n}', { word: t(word), n: i + 1 })} plain rows={2} value={r.text} error={errors[`${field}.${i}`]}
              onChange={(e) => onChange(rows.map((x) => (x.key === r.key ? { ...x, text: e.target.value } : x)))} />
          </StackItem>
          <Button variant="ghost" icon="trash" iconOnly aria-label={t('Remove {word} {n}', { word: t(word).toLowerCase(), n: i + 1 })}
            onClick={() => onChange(rows.filter((x) => x.key !== r.key))} />
        </HStack>
      ))}
      <HStack>
        <Button variant="secondary" icon="plus" disabled={rows.length >= max}
          onClick={() => onChange([...rows, { key: nextKey(rows, what), text: '' }])}>
          {t(what === 'claim' ? 'Add claim' : 'Add disclosure')}
        </Button>
      </HStack>
    </VStack>
  );
}

/* ---------- Import CSV ---------- */

export function ImportDrawer({ onClose }: { onClose: () => void }): ReactElement {
  const { apiError } = useToast();
  const t = useT();
  const afterSave = useAfterSave();
  const [file, setFile] = useState<File | null>(null);
  const [csv, setCsv] = useState<string | null>(null);
  const [approvedBy, setApprovedBy] = useState('');
  const [approvedOn, setApprovedOn] = useState<string>(todayOf());
  const [errors, setErrors] = useState<{ file?: string; approvedBy?: string; approvedOn?: string }>({});
  const [report, setReport] = useState<StudyImportReport | null>(null);
  const [rejected, setRejected] = useState<{ message: string; lines: string[] } | null>(null);

  const reads = useRef(0);
  // A new file starts again: its text is read once, and the last check no longer applies.
  const choose = (next: File | null) => {
    setFile(next); setReport(null); setRejected(null); setCsv(null);
    setErrors((x) => ({ ...x, file: undefined }));
    const read = ++reads.current;
    if (next) void next.text().then((text) => { if (reads.current === read) setCsv(text); });
  };

  const run = useMutation({
    mutationFn: async (commit: boolean) => {
      const e: typeof errors = {};
      if (!file) e.file = t('Choose the CSV file with your studies.');
      else if (csv != null && csv.length > MAX_IMPORT_CHARS) e.file = t('The file is over 1,000,000 characters. Split it and import each part.');
      if (!approvedBy.trim()) e.approvedBy = t('Enter who approved these facts: an e-mail address or a record id.');
      if (!approvedOn) e.approvedOn = t('Enter the approval date.');
      else if (approvedOn > todayOf()) e.approvedOn = t('The approval date cannot be in the future.');
      setErrors(e);
      if (Object.keys(e).length || csv == null) return null;
      setRejected(null);
      return studiesApi.importCsv({ csv, approved_by: approvedBy.trim(), approved_at: approvedAtOf(approvedOn), commit });
    },
    onSuccess: async (r) => {
      if (!r) return;
      setReport(r);
      // The panel itself says what was saved: no toast over its Done button.
      if (r.committed) await afterSave();
    },
    onError: (e) => {
      if (isApiError(e) && e.code === 'STUDY_FILE_REJECTED') {
        setReport(null);
        setRejected({ message: e.message, lines: fileRejectedLines(StudyFileRejected.parse(e.details ?? {}), t) });
        return;
      }
      apiError(e);
    },
  });

  const checked = report && !report.committed;
  const canConfirm = checked && report.refused === 0 && report.created + report.new_version > 0;

  return (
    <Drawer open onClose={onClose} title="Import studies from CSV" width={720}
      footer={report?.committed
        ? <Button variant="primary" onClick={onClose}>Done</Button>
        : (
          <>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            {checked
              ? <Button variant="primary" loading={run.isPending} disabled={!canConfirm} onClick={() => run.mutate(true)}>Confirm and save</Button>
              : <Button variant="primary" loading={run.isPending} onClick={() => run.mutate(false)}>Check file</Button>}
          </>
        )}>
      <VStack gap={6}>
        <Text type="body" color="secondary">
          {t('Checking the file saves nothing. It shows what would happen to each row. Saving is all or nothing: if any row is refused, no row is saved.')}
        </Text>
        <FileInput label="CSV file" mode="dropzone" accept=".csv,text/csv" isRequired isDisabled={run.isPending}
          value={file} onChange={(f) => choose(Array.isArray(f) ? f[0] ?? null : f)}
          labelTooltip={t('Study facts only, no patient data. Needs {columns}.', { columns: IMPORT_COLUMNS.required.join(', ') })}
          status={errors.file ? { type: 'error', message: errors.file } : undefined} statusVariant="detached" />
        <Grid columns={{ minWidth: 220, repeat: 'fill' }} gap={4}>
          <Input label="Approved by" required type="email" plain placeholder="E-mail or record id" value={approvedBy} error={errors.approvedBy}
            onChange={(e) => { setApprovedBy(e.target.value); setErrors((x) => ({ ...x, approvedBy: undefined })); setReport(null); }} />
          <DateInput label="Approved on" plain isRequired width="100%" value={asDay(approvedOn)} max={todayOf()}
            onChange={(v) => { setApprovedOn(v ?? ''); setErrors((x) => ({ ...x, approvedOn: undefined })); setReport(null); }}
            status={errors.approvedOn ? { type: 'error', message: errors.approvedOn } : undefined} />
        </Grid>
        {rejected && (
          <Alert tone="blocked" title="The file was not read">
            <VStack gap={1}>
              <Text type="body">{rejected.message}</Text>
              {rejected.lines.map((l) => <Text key={l} type="body">{l}</Text>)}
            </VStack>
          </Alert>
        )}
        {report && <ImportReport report={report} />}
      </VStack>
    </Drawer>
  );
}

const ROW_SIZES = [10, 20, 50, 100] as const;

function ImportReport({ report }: { report: StudyImportReport }): ReactElement {
  const t = useT();
  // A file can have thousands of rows: a result filter (refused first when any) and numbered pages.
  const [only, setOnly] = useState<StudyImportRow['result'] | null>(report.refused > 0 && !report.committed ? 'refused' : null);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(ROW_SIZES[0]);
  const shown = only ? report.rows.filter((r) => r.result === only) : report.rows;
  const rows = shown.slice((page - 1) * size, page * size);
  const columns: TableColumn<StudyImportRow>[] = [
    { key: 'row', header: t('Row'), width: pixel(64), renderCell: (r) => <Text type="body">{r.row}</Text> },
    {
      key: 'title', header: t('Study'), width: proportional(2, { minWidth: 110 }),
      renderCell: (r) => (
        <VStack gap={0.5}>
          <Text type="body">{r.title ?? t('No title')}</Text>
          {r.external_ref && <Text type="supporting" color="secondary">{r.external_ref}</Text>}
        </VStack>
      ),
    },
    {
      key: 'result', header: t('Result'), width: proportional(2, { minWidth: 120 }),
      renderCell: (r) => (
        <VStack gap={1}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Badge variant={IMPORT_RESULT[r.result].variant}>{IMPORT_RESULT[r.result].word}</Badge>
            {r.version != null && r.result !== 'refused' && <Text type="supporting" color="secondary">{t('Version {n}', { n: r.version })}</Text>}
          </HStack>
          {r.internal_draft && r.result !== 'refused' && (
            <>
              <Badge variant="blocked">Internal draft</Badge>
              <Text type="supporting" color="secondary">{t('{what}. Cannot be published until corrected.', { what: r.missing_wording?.length ? t('Missing: {what}', { what: missingWordingText(r.missing_wording, t) }) : t('Approved wording missing') })}</Text>
            </>
          )}
          {r.reasons.map((x) => <Text key={x} type="supporting" color="secondary">{x}</Text>)}
        </VStack>
      ),
    },
  ];
  const nothing = report.created + report.new_version === 0;
  const drafts = report.internal_drafts ?? report.rows.filter((r) => r.internal_draft && r.result !== 'refused').length;
  return (
    <VStack gap={4}>
      {report.committed
        ? <Alert tone="done" title="Saved">{t('{created} new studies and {versions} new versions were saved. {unchanged} rows were unchanged. Creators can pick the new studies on Create post{except}.', { created: report.created, versions: report.new_version, unchanged: report.unchanged, except: drafts > 0 ? t(', except the internal drafts') : '' })}</Alert>
        : report.refused > 0
          ? <Alert tone="blocked" title={report.refused === 1 ? t('1 row is refused') : t('{n} rows are refused', { n: report.refused })}>Nothing will be saved. Fix the refused rows in your file, export it again and check the new file.</Alert>
          : nothing
            ? <Alert tone="info" title="Nothing to save">Every row matches the latest version of its study.</Alert>
            : <Alert tone="info" title="Ready to save">Nothing is saved until you confirm.</Alert>}
      {drafts > 0 && (
        <Alert tone="waiting" title={drafts === 1 ? t('1 internal draft') : t('{n} internal drafts', { n: drafts })}>
          {t('{saved} as internal drafts. They stay restricted: no posts can be generated, published or advertised until a new version adds the missing wording.', { saved: t(report.committed ? 'These studies were saved' : 'These studies would be saved') })}
        </Alert>
      )}
      <Heading level={3}>{t(report.committed ? 'What was saved' : 'What the file would do')}</Heading>
      <Text type="supporting" color="secondary">
        {t('{created} new, {versions} new versions, {unchanged} unchanged, {refused} refused{drafts}.', { created: report.created, versions: report.new_version, unchanged: report.unchanged, refused: report.refused, drafts: drafts > 0 ? t(', {n} internal drafts', { n: drafts }) : '' })}
      </Text>
      <Selector label="Show" plain width="100%" hasClear placeholder="All rows" value={only}
        options={(Object.keys(IMPORT_RESULT) as StudyImportRow['result'][]).map((k) => ({ value: k, label: IMPORT_RESULT[k].word }))}
        onChange={(v) => { setOnly((Object.keys(IMPORT_RESULT) as StudyImportRow['result'][]).find((k) => k === v) ?? null); setPage(1); }} />
      {rows.length
        ? <Table<StudyImportRow> data={rows} columns={columns} idKey="row" density="compact" dividers="rows" />
        : <Text type="body" color="secondary">{t('No rows with this result.')}</Text>}
      {shown.length > ROW_SIZES[0] && (
        <ListPager page={page} pageSize={size} total={shown.length} sizes={ROW_SIZES} what="rows"
          onPage={setPage} onPageSize={(n) => { setSize(n); setPage(1); }} />
      )}
    </VStack>
  );
}
