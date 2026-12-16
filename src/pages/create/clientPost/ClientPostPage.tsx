import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Text } from '@/components/ui/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { useAuth, useSession } from '@/auth/AuthProvider';
import {
  CLIENT_CAPTION_MAX, clientCreativesApi, newClientKey,
  type ClientCreative, type ClientReport, type ReportComponent, type VersionedCreative,
} from '@/api/clientCreatives';
import { isApiError } from '@/api/errors';
import type * as S from '@/api/schemas.gen';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ChannelLabel } from '@/components/ui/PlatformLogo';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Textarea } from '@/components/ui/Form';
import { Alert, EmptyState, PageHeader, SkeletonRows, TwoColumn } from '@/components/ui/Misc';
import { useToast } from '@/components/ui/Toast';
import { saveFile } from '@/lib/download';
import { charCount, fmtDateTime } from '@/lib/utils';
import { reviewHref } from '@/pages/approvals/queueList';
import { useInDevelopment } from '@/pages/shared/ui';
import { EvidenceText, FindingsList, findingKey } from '@/pages/validation/parts';
import { formatLabel, languageLabel } from '../parts';
import { CarouselOrder } from './CarouselOrder';
import { COMPONENT_WORD, componentLook, gapLines, reportVerdict } from './clientRules';
import { Corrections } from './Corrections';
import { MediaCard } from './MediaCards';
import { clientCheckReport } from './report';
import { postKey, useClientPost, useReport, useStartCheck } from './useClientPost';
import { ClientVersions } from './Versions';
import { Wrap } from './Wrap';

const CRUMBS = [{ label: 'Create post', to: '/marketing/create' }, { label: 'Checked post' }];

/** /marketing/create/check/:postId: one client post, its latest report, changes and download (NRC-41). */
export function ClientPostPage(): ReactElement {
  const { postId = '' } = useParams();
  const q = useClientPost(postId);

  if (q.isError) {
    const notFound = isApiError(q.error) && (q.error.kind === 'not_found' || q.error.kind === 'forbidden');
    return (
      <Page>
        <Card>
          {notFound
            ? <EmptyState icon="search" title="Post not found" description="It does not exist, or it is not available to you in this organisation."
                action={<Button variant="secondary" size="sm" href="/marketing/create/check">Check another post</Button>} />
            : <Alert tone="blocked" title="The post could not be loaded"
                action={<Button variant="secondary" size="sm" icon="refresh" onClick={() => void q.refetch()}>Try again</Button>}>
                {isApiError(q.error) ? q.error.message : 'Try again in a moment.'}
              </Alert>}
        </Card>
      </Page>
    );
  }
  if (!q.data) {
    return <Page><Card><SkeletonRows rows={5} /><VisuallyHidden><span role="status">Loading the post</span></VisuallyHidden></Card></Page>;
  }
  return <Loaded versioned={q.data} />;
}

function Page({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <VStack gap={6}>
      <PageHeader title="Checked post" crumbs={CRUMBS} actions={actions}
        badge={<Badge variant="regulatory">Validation only</Badge>} />
      {children}
    </VStack>
  );
}

function Loaded({ versioned }: { versioned: VersionedCreative }) {
  const { creative, etag } = versioned;
  const { context } = useSession();
  const { can } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const reportQ = useReport(creative.id, creative.latest_report?.report_id ?? null);
  const { start, starting } = useStartCheck(creative.id);
  const [saving, setSaving] = useState(false);
  const study = context.studies.find((s) => s.study_id === creative.study_id);
  const report = reportQ.data ?? null;
  const current = !!report && report.is_current && report.creative_version === creative.version;
  const settled = current && report.state !== 'RUNNING' && report.state !== 'QUEUED';
  const canWrite = can('creative:write');
  // Approve and publish a checked post (API #99): once the current version's report is ready for a reviewer.
  const approvalOn = !useInDevelopment('clientApproval');
  const reviewable = approvalOn && settled && creative.content_status === 'READY_FOR_APPROVAL';

  /** A manual change: saved as the next version and checked at once by the backend. */
  const saveVersion = async (body: S.ManualReplacement): Promise<VersionedCreative | null> => {
    setSaving(true);
    try {
      const next = await clientCreativesApi.replace(creative.id, etag, body, newClientKey('replace'));
      qc.setQueryData(postKey(context.tenant.tenant_id, creative.id), next);
      void qc.invalidateQueries({ queryKey: postKey(context.tenant.tenant_id, creative.id) });
      toast(`Saved as version ${next.creative.version}`, 'done', 'It was checked again; the result is shown above.');
      return next;
    } catch (e) {
      if (!isApiError(e)) throw e;
      if (e.code === 'VERSION_CONFLICT') {
        toast('Someone changed this post', 'waiting', 'The latest version is loaded. Nothing was overwritten.');
        void qc.invalidateQueries({ queryKey: postKey(context.tenant.tenant_id, creative.id) });
      } else if (e.kind === 'not_found') {
        toast('A file is no longer available', 'blocked', 'Upload the file again, then save.');
      } else toast('The change could not be saved', 'blocked', e.retryable ? 'Try again in a moment.' : e.message);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const download = () => {
    if (!report) return;
    const html = clientCheckReport(creative, report, study?.study_title ?? 'Study not available');
    saveFile(`check-report-v${creative.version}.html`, new Blob([html], { type: 'text/html' }));
    if (creative.current.caption) saveFile(`caption-v${creative.version}.txt`, new Blob([creative.current.caption], { type: 'text/plain' }));
  };

  const needsCheck = !current || report.state === 'FAILED' || report.state === 'CANCELLED' || report.state === 'UNKNOWN';
  const caption = current ? report.components.find((c) => c.component === 'caption') : undefined;

  return (
    <Page actions={(
      <>
        {settled && <Button variant="secondary" icon="dl" onClick={download}>Download post and report</Button>}
        {reviewable && can('approval:decide') && (
          <Button variant="secondary" icon="check" href={reviewHref(creative.id, 'client_creative')}>Open the review page</Button>
        )}
        {needsCheck && can('validation:run') && (
          <Button variant="primary" icon="shield" loading={starting} disabled={saving || reportQ.isFetching} onClick={() => void start(creative.version)}>
            Check version {creative.version}
          </Button>
        )}
      </>
    )}>
      <VisuallyHidden><span role="status" aria-live="polite">{current && !settled ? 'Checking the post' : settled ? 'Check finished' : ''}</span></VisuallyHidden>
      <Verdict creative={creative} report={report} loading={!!creative.latest_report && reportQ.isPending} error={reportQ.isError} />

      <TwoColumn mainLabel="The post and its findings" sideLabel="Summary">
        <VStack gap={6}>
          {current && <ReportParts report={report} />}
          <CaptionCard key={creative.version} creative={creative} part={caption} canEdit={canWrite} saving={saving} onSave={saveVersion} />
          <CarouselOrder key={`order-${creative.version}`} creative={creative} canEdit={canWrite} saving={saving} onSave={saveVersion} />
          {creative.current.media.map((m) => (
            <MediaCard key={`${m.asset_id}-${m.position}`} versioned={versioned} media={m} canEdit={canWrite} saving={saving} onSave={saveVersion} />
          ))}
          <Corrections key={`fix-${creative.version}`} versioned={versioned} report={current ? report : null} canEdit={canWrite} />
        </VStack>

        <VStack gap={4}>
          <Summary creative={creative} report={current ? report : null} studyTitle={study?.study_title} reviewable={reviewable} />
          <ClientVersions creative={creative} canEdit={canWrite} saving={saving} onSave={saveVersion} />
        </VStack>
      </TwoColumn>
    </Page>
  );
}

/* ---------- Verdict ---------- */

/** One line on where the post stands, and what keeps it from being ready. Never "approved". */
function Verdict({ creative, report, loading, error }: { creative: ClientCreative; report: ClientReport | null; loading: boolean; error: boolean }) {
  if (loading) return <SkeletonRows rows={1} />;
  if (error) return <Alert tone="waiting" title="The latest report could not be loaded">Reload the page to try again.</Alert>;
  const v = reportVerdict(creative, report);
  return (
    <Alert tone={v.tone} title={v.title}>
      <VStack gap={2}>
        <Text type="body">{v.text}</Text>
        {v.blockers.length > 0 && (
          <List listStyle="disc" density="compact" aria-label="What keeps the post from being ready">
            {v.blockers.map((b, i) => <ListItem key={i} label={<Wrap>{b}</Wrap>} />)}
          </List>
        )}
      </VStack>
    </Alert>
  );
}

/* ---------- The parts of the report ---------- */

/** Every part the report checked, with its result in words and what a missing part waits for. */
function ReportParts({ report }: { report: ClientReport }) {
  return (
    <Card>
      <CardHead title="What was checked" icon="shield" regulatory />
      <List hasDividers aria-label="Parts of the check">
        {report.components.map((c) => <PartRow key={c.component} c={c} />)}
      </List>
    </Card>
  );
}

function PartRow({ c }: { c: ReportComponent }) {
  const look = componentLook(c);
  const gaps = gapLines(c.coverage_gaps);
  return (
    <ListItem align="start"
      label={<Text type="body" weight="semibold">{COMPONENT_WORD[c.component]}{c.mandatory ? '' : ' (optional)'}</Text>}
      description={(
        <VStack gap={1} hAlign="start">
          {c.detail && <Wrap secondary>{c.detail}</Wrap>}
          {c.waits_on && <Wrap secondary>Waits for {c.waits_on}.</Wrap>}
          {c.findings.length > 0 && c.component !== 'caption' && <Wrap secondary>{c.findings.length} {c.findings.length === 1 ? 'finding' : 'findings'}: {c.findings.map((f) => f.rule_id).join(', ')}.</Wrap>}
          {gaps.map((g) => <Wrap key={g} secondary>Not assessed: {g}</Wrap>)}
          {/* Each image's own check (API #99), by its place in the post. */}
          {(c.media_checks ?? []).map((m) => <Wrap key={m.position} secondary>Image {m.position + 1}: {componentLook(m).label.toLowerCase()}.</Wrap>)}
          {(c.overrides ?? []).length > 0 && <Wrap secondary>Allowed by a recorded product decision: {(c.overrides ?? []).map((o) => o.rule_id).join(', ')}.</Wrap>}
        </VStack>
      )}
      endContent={<Badge variant={look.variant}>{look.label}</Badge>} />
  );
}

/* ---------- Caption ---------- */

function CaptionCard({ creative, part, canEdit, saving, onSave }: {
  creative: ClientCreative;
  part: ReportComponent | undefined;
  canEdit: boolean;
  saving: boolean;
  onSave: (body: S.ManualReplacement) => Promise<VersionedCreative | null>;
}) {
  const caption = creative.current.caption ?? '';
  const [selected, setSelected] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  // A new version remounts this card (key={creative.version}), so the edit box starts fresh.
  const [text, setText] = useState(caption);
  useEffect(() => {
    if (selected == null) return;
    const el = document.getElementById(findingKey(selected));
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el?.focus({ preventScroll: true });
  }, [selected]);
  const over = charCount(text) > CLIENT_CAPTION_MAX;
  const look = part ? componentLook(part) : null;
  const hasMedia = creative.current.media.length > 0;

  return (
    <Card>
      <CardHead title="Caption" icon="doc" badge={look ? <Badge variant={look.variant}>{look.label}</Badge> : undefined}>
        {canEdit && !editing && <Button variant="ghost" size="sm" icon="edit" onClick={() => setEditing(true)}>Edit by hand</Button>}
      </CardHead>
      <CardBody>
        {editing ? (
          <VStack gap={3}>
            <Textarea label="Caption" info="Saving makes a new version and checks it. The original stays in the history." rows={5} value={text} limit={CLIENT_CAPTION_MAX} onChange={(e) => setText(e.target.value)} />
            <HStack gap={2} wrap="wrap">
              <Button variant="secondary" loading={saving} disabled={over || text === caption || (!text.trim() && !hasMedia)}
                onClick={() => void onSave({ caption: text.trim() ? text : null, note: 'Caption: edited by hand' })}>
                Save as version {creative.version + 1}
              </Button>
              <Button variant="ghost" onClick={() => { setEditing(false); setText(caption); }}>Cancel</Button>
            </HStack>
            {!text.trim() && !hasMedia && <Text type="supporting" color="secondary">A post needs a caption or a file.</Text>}
          </VStack>
        ) : caption
          ? <EvidenceText text={caption} findings={part?.findings ?? []} selected={selected} />
          : <Text type="body" color="secondary">No caption. Only the files are checked.</Text>}

        {part && part.findings.length > 0 && (
          <FindingsList findings={part.findings} selected={selected} onSelect={setSelected} canShowInText={!!caption} />
        )}
      </CardBody>
    </Card>
  );
}

/* ---------- Summary ---------- */

const CONTENT_WORD: Record<ClientCreative['content_status'], { label: string; variant: 'neutral' | 'brand' | 'blocked' | 'done' }> = {
  NOT_VALIDATED: { label: 'Not checked yet', variant: 'neutral' },
  CHECKING: { label: 'Checking', variant: 'brand' },
  BLOCKED: { label: 'Not ready', variant: 'blocked' },
  READY_FOR_APPROVAL: { label: 'Ready for a reviewer', variant: 'done' },
};

function Summary({ creative, report, studyTitle, reviewable = false }: { creative: ClientCreative; report: ClientReport | null; studyTitle?: string; reviewable?: boolean }) {
  const status = CONTENT_WORD[creative.content_status];
  return (
    <Card>
      <CardHead title="Summary" icon="shield" regulatory />
      <CardBody>
        <MetadataList>
          <MetadataListItem label="Post">version {creative.version}</MetadataListItem>
          <MetadataListItem label="Study">{studyTitle ?? 'Study not available'}</MetadataListItem>
          <MetadataListItem label="Where it goes"><ChannelLabel text={`${formatLabel(creative.current)} · ${languageLabel(creative.current.language)}`} /></MetadataListItem>
          <MetadataListItem label="Status"><Badge variant={status.variant}>{status.label}</Badge></MetadataListItem>
          {report && <MetadataListItem label="Policy rules">{report.policy_bundle_version != null ? `version ${report.policy_bundle_version}` : 'Not reported'}</MetadataListItem>}
          {report && <MetadataListItem label="Study facts">{report.study_snapshot_version != null ? `version ${report.study_snapshot_version}` : 'None approved'}</MetadataListItem>}
          {report?.completed_at && <MetadataListItem label="Checked">{fmtDateTime(report.completed_at)}</MetadataListItem>}
          <MetadataListItem label="AI generation">None<Text type="body" color="secondary"> · checking never generates</Text></MetadataListItem>
        </MetadataList>
        <List hasDividers density="compact" aria-label="Next steps">
          <ListItem label="Human approval" endContent={reviewable ? <Badge variant="waiting">Waiting for a reviewer</Badge> : <Badge>Separate step</Badge>} />
          <ListItem label="Ready to publish" endContent={<Badge>Not decided here</Badge>} />
        </List>
        <Text type="supporting" color="secondary">A check is automated, not an approval. Download is offered once the current version has been checked.</Text>
        {reviewable && <Text type="supporting" color="secondary">A reviewer approves it from this page.</Text>}
      </CardBody>
    </Card>
  );
}
