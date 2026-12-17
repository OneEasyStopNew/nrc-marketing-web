import { postLabel } from '../shared/postLabel';
import { PagedRows } from '@/components/ui/PagedRows';
import { ChannelLabel, platformName } from '@/components/ui/PlatformLogo';
import { reviewHref } from '@/pages/approvals/queueList';
import { useRef, useState, type ComponentProps, type ReactElement } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTimeInput, RadioList, RadioListItem } from '@/components/ui/fields';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Heading, Text } from '@/components/ui/Text';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { approvalsApi, type ApprovalRead, type ChannelAccountRead, type CreativeKind } from '@/api/approvals';
import { channelCapabilitiesApi } from '@/api/channelCapabilities';
import { isApiError } from '@/api/errors';
import { newPublicationKey, publicationsApi, type PublicationCreate } from '@/api/publications';
import { batchRefusals, newBatchKey, publicationBatchesApi, type BatchRefusal, type PublicationBatchCreate, type PublicationBatchRead } from '@/api/publicationBatches';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Alert, EmptyState, PageHeader } from '@/components/ui/Misc';
import { Selector } from '@/components/ui/Selector';
import { useToast } from '@/components/ui/Toast';
import { imageAltForBrief } from '@/components/media/imageAlt';
import { fmtDateTime } from '@/lib/utils';
import { PostPreview } from '@/pages/create/parts';
import { PostImages } from '@/pages/create/multiImage/PostImages';
import { staleWord } from '@/pages/approvals/reviewRules';
import NoPermission from '@/pages/NoPermission';
import { InDevelopment, QueryState, accountWord, useInDevelopment } from '@/pages/shared/ui';
import { PublicationBadge, ProblemText, PublishingControls } from './publishParts';
import {
  BLOCKED_EXPIRED, TIMEZONES, approvedAccounts, buildBatch, buildCreate, contentTypeOf, defaultZone, kindOfPost, publicationBlocked, publishCheckWord, publishProblem, publishableApproval, refusalWord, scheduleProblem, translateMessage,
  type PublishProblem, type When,
} from './publishRules';
import { useT } from '@/context/LanguageContext';
import type { Tx } from '@/pages/create/tx';

/** A local date and time, as the Astryx date-time field reads and writes it. */
type ISODateTimeString = NonNullable<ComponentProps<typeof DateTimeInput>['value']>;

/**
 * Publish one approved post (NRC-14, NRC-49), opened by its creative id like the review page,
 * because the backend has no list of approved posts. The form loads the post's effective
 * approval and sends it with the request: the approval covers one channel account and one exact
 * version, so that is what goes out. The post is sent now or at a wall-clock time in a time zone.
 * A checked client post (NRC-40 on API #99) is published the same way at publish/client/:creativeId.
 * An approval for several accounts (NRC-68, API #93) is published with one request that makes one
 * publication per account; each then has its own state and its own retry.
 */
export default function PublishPost({ kind = 'creative' }: { kind?: CreativeKind }): ReactElement {
  const t = useT();
  const { can } = useAuth();
  const clientHidden = useInDevelopment('clientApproval');
  if (!can('publication:manage')) return <NoPermission section="Publications" />;
  if (kind === 'client_creative' && clientHidden) {
    return <InDevelopment feature={t('Publishing a checked post')} description={t('Approving and publishing a post you checked with Check an existing post is being built and will be available soon.')} />;
  }
  return <Publish kind={kind} />;
}


function Publish({ kind }: { kind: CreativeKind }): ReactElement {
  const t = useT();
  const { creativeId = '' } = useParams();
  const review = reviewHref(creativeId, kind);
  const { can } = useAuth();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const navigate = useNavigate();
  const { toast } = useToast();
  // A calendar day in the planner opens this page with its time (?at=2026-12-14T09:00), already filled in.
  const [params] = useSearchParams();
  const at = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(params.get('at') ?? '') ? params.get('at') ?? '' : '';
  const [when, setWhen] = useState<'now' | 'later'>(at ? 'later' : 'now');
  const [localTime, setLocalTime] = useState(at);
  const [timezone, setTimezone] = useState(defaultZone);
  const [problem, setProblem] = useState<PublishProblem | null>(null);
  const [whenProblem, setWhenProblem] = useState<string | null>(null);
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  // Several accounts wait for API #93 in real builds (config/inDevelopment.ts).
  const multi = !useInDevelopment('multiAccount');
  const client = useQueryClient();
  /** Accounts left out after a refusal, so the rest can be sent. */
  const [dropped, setDropped] = useState<string[]>([]);
  const [refusals, setRefusals] = useState<BatchRefusal[] | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);

  const history = useQuery({
    queryKey: ['publish', tenant, 'history', kind, creativeId],
    queryFn: ({ signal }) => approvalsApi.history(creativeId, { limit: 20, kind }, signal),
  });
  const accounts = useQuery({
    queryKey: ['publish', tenant, 'accounts'],
    queryFn: ({ signal }) => approvalsApi.channelAccounts({ limit: 100 }, signal),
  });
  const create = useMutation({ mutationFn: (v: { body: PublicationCreate; key: string }) => publicationsApi.create(v.body, v.key) });
  const createBatch = useMutation({ mutationFn: (v: { body: PublicationBatchCreate; key: string }) => publicationBatchesApi.create(v.body, v.key) });
  const batchKey = ['publish', tenant, 'batch', batchId];
  const batch = useQuery({
    queryKey: batchKey,
    queryFn: ({ signal }) => publicationBatchesApi.get(batchId ?? '', signal),
    enabled: !!batchId,
    // Followed while any account is still on its way; a scheduled one waits for its time.
    refetchInterval: (q) => (q.state.data?.items.some((i) => ['QUEUED', 'VALIDATING', 'SUBMITTING', 'PROCESSING'].includes(i.state)) ? 3000 : false),
  });
  // May this post go to its account now? Scheduling asks the same, so a refusal shows before the button is pressed.
  const approvalNow = history.data ? publishableApproval(history.data) : null;
  const severalNow = approvalNow?.ok ? approvedAccounts(approvalNow.approval).length > 1 : false;
  const target = approvalNow?.ok && !severalNow ? {
    account_id: approvalNow.approval.manifest.placement.channel_account_id,
    content_type: contentTypeOf(approvalNow.approval.manifest),
    study_id: approvalNow.approval.manifest.study.study_id,
  } : null;
  const check = useQuery({
    queryKey: ['publish', tenant, 'check', target?.account_id, target?.content_type, target?.study_id],
    queryFn: () => channelCapabilitiesApi.publishCheck({ account_id: target?.account_id ?? '', content_type: target?.content_type ?? 'image', study_id: target?.study_id ?? '' }),
    enabled: !!target?.account_id,
  });
  const checkWord = check.data ? publishCheckWord(check.data) : null;

  const crumbs = [{ label: 'Scheduled and published', to: '/marketing/publications' }, { label: postLabel(creativeId, undefined, t) }];
  const h = history.data;
  if (!h) {
    const gone = history.isError && isApiError(history.error) && history.error.kind === 'not_found';
    return (
      <VStack gap={8}>
        <PageHeader title="Publish post" crumbs={crumbs} />
        {gone
          ? <EmptyState icon="search" title="Post not found" description="It does not exist, or it is not available to you in this organisation." />
          : <QueryState query={history} what="the post">{() => null}</QueryState>}
      </VStack>
    );
  }

  const ready = publishableApproval(h);
  const approved = ready.ok ? approvedAccounts(ready.approval) : [];
  const several = approved.length > 1;
  const sending = approved.filter((id) => !dropped.includes(id));
  const nameOf = (id: string) => accountLabelOf(id, accounts.data?.items, t);

  /** One request for every approved account that is left (#93); each refused account is named. */
  const submitBatch = async (approval: ApprovalRead, w: When, leaveOut: string[]) => {
    const body = buildBatch(approval, w, leaveOut);
    const payload = JSON.stringify(body);
    // A changed body (an account left out) needs a new key; the same body keeps it.
    if (attempt.current?.payload !== payload) attempt.current = { payload, key: newBatchKey() };
    setProblem(null);
    setRefusals(null);
    try {
      const made = await createBatch.mutateAsync({ body, key: attempt.current.key });
      attempt.current = null;
      client.setQueryData<PublicationBatchRead>(['publish', tenant, 'batch', made.batch_id], made);
      setBatchId(made.batch_id);
      void client.invalidateQueries({ queryKey: ['publish', tenant, 'list', creativeId] });
      toast(t(when === 'now' ? 'Queued for {n} accounts' : 'Scheduled for {n} accounts', { n: made.items.length }), 'done', 'Each account has its own status below. Approval is checked again before anything is sent.');
    } catch (e) {
      const refused = batchRefusals(e);
      if (refused?.length) setRefusals(refused);
      else setProblem(publishProblem(e));
      if (isApiError(e) && e.status !== 0 && e.status < 500 && e.status !== 429) attempt.current = null;
    }
  };

  const submit = async (approval: ApprovalRead, leaveOut: string[] = dropped) => {
    const w: When = when === 'now' ? { when: 'now' } : { when: 'later', localTime, timezone };
    const bad = scheduleProblem(w);
    setWhenProblem(bad ? t(bad) : null);
    if (bad) return;
    if (several) { await submitBatch(approval, w, leaveOut); return; }
    const body = buildCreate(approval, w);
    const payload = JSON.stringify(body);
    // The same key while the same request is retried; a new one for a changed request.
    if (attempt.current?.payload !== payload) attempt.current = { payload, key: newPublicationKey() };
    setProblem(null);
    try {
      const pub = await create.mutateAsync({ body, key: attempt.current.key });
      attempt.current = null;
      toast(when === 'now' ? 'Publication queued' : 'Publication scheduled', 'done', 'Follow it on the next page. Approval is checked again before anything is sent.');
      void navigate(`/marketing/publications/item/${encodeURIComponent(pub.publication_id)}`);
    } catch (e) {
      setProblem(publishProblem(e));
      if (isApiError(e) && e.status !== 0 && e.status < 500 && e.status !== 429) attempt.current = null;
    }
  };

  return (
    <VStack gap={6}>
      <PageHeader title="Publish post" crumbs={crumbs}
        description="Send this approved post to Facebook now, or at a set time. The approval is checked again right before it is sent." />

      <PublishingControls />

      {!ready.ok && <NotReady ready={ready} review={review} canReview={can('approval:decide')} />}

      {ready.ok && (
        <Grid columns={{ minWidth: 340, repeat: 'fit' }} gap={6}>
          <section aria-label={t('Post preview')}>
            <PostPreview tenantName={context.tenant.name} caption={ready.approval.manifest.content.caption ?? ''} full
              format={context.post_formats.find((f) => f.post_format === ready.approval.manifest.placement.post_format) ?? context.post_formats[0]}
              image={ready.approval.manifest.asset && contentTypeOf(ready.approval.manifest) !== 'text' ? { assetId: ready.approval.manifest.asset.asset_id, alt: imageAltForBrief(ready.approval.manifest.content.prompt) } : undefined} />
          </section>
          <VStack gap={6}>
            <section aria-label={t('What will be published')}><Card>
              <Heading level={3}>{t('What will be published')}</Heading>
              <MetadataList>
                <MetadataListItem label={t('Post')}>{t('Version {n}', { n: ready.approval.creative_version })}</MetadataListItem>
                <MetadataListItem label={t('Goes to')}><VStack gap={1}>{(several ? sending.map(nameOf) : [accountName(ready.approval, accounts.data?.items, t)]).map((x, i) => <ChannelLabel key={i} text={x} />)}</VStack></MetadataListItem>
                {dropped.length > 0 && <MetadataListItem label={t('Left out')}><VStack gap={1}>{dropped.map((id) => <ChannelLabel key={id} text={nameOf(id)} />)}</VStack></MetadataListItem>}
                <MetadataListItem label={t('Kind of post')}>{kindOfPost(ready.approval.manifest, t)}</MetadataListItem>
                <MetadataListItem label={t('Approved by')}>{ready.approval.approver_name ?? ready.approval.approver_sub}</MetadataListItem>
                <MetadataListItem label={t('Approved')}>{fmtDateTime(ready.approval.created_at)}</MetadataListItem>
                {ready.approval.expires_at && <MetadataListItem label={t('Approval valid until')}>{fmtDateTime(ready.approval.expires_at)}</MetadataListItem>}
              </MetadataList>
              <Text type="supporting" color="secondary">
                {t(several ? 'The approval covers these accounts and this exact version. It cannot be sent anywhere else.' : 'The approval covers this account and this exact version. It cannot be sent anywhere else.')}
              </Text>
            </Card></section>

            <PostImages manifest={{ manifest: ready.approval.manifest, blockers: [] }} creativeId={creativeId} showChecks={false} />

            {refusals && (
              <Refused refusals={refusals} nameOf={nameOf} left={sending.filter((id) => !refusals.some((r) => r.channel_account_id === id))}
                busy={createBatch.isPending} onSendRest={() => {
                  const leaveOut = [...new Set([...dropped, ...refusals.map((r) => r.channel_account_id)])];
                  setDropped(leaveOut);
                  void submit(ready.approval, leaveOut);
                }} />
            )}

            {batch.data && <BatchResult batch={batch.data} nameOf={nameOf} onChanged={() => client.invalidateQueries({ queryKey: batchKey })} />}

            {several && !multi && (
              <Alert tone="waiting" title="Not available in this build">
                This approval covers several accounts. Publishing to several accounts at once is not switched on here yet, so nothing can be sent from this page.
              </Alert>
            )}

            {!batch.data && !(several && !multi) && <section aria-label={t('When')}><Card>
              <Heading level={3}>{t('When')}</Heading>
              <RadioList label="Send" plain value={when} onChange={(v) => { setWhen(v as 'now' | 'later'); setWhenProblem(null); }} orientation="horizontal">
                <RadioListItem value="now" label="Now" />
                <RadioListItem value="later" label="At a set time" />
              </RadioList>
              {when === 'later' && (
                <Grid columns={{ minWidth: 220 }} gap={4}>
                  <DateTimeInput label="Date and time" isRequired value={localTime as ISODateTimeString}
                    status={whenProblem ? { type: 'error', message: whenProblem } : undefined}
                    onChange={(v) => { setLocalTime(v ?? ''); setWhenProblem(null); }}
                    labelTooltip="When the post is sent, on the clock of the time zone you choose. Daylight-saving changes are handled by the time zone." />
                  <Selector label="Time zone" plain value={timezone} onChange={(v) => v && setTimezone(v)} options={TIMEZONES} width="100%" hasSearch />
                </Grid>
              )}
              {checkWord && <Alert tone="blocked" title="Blocked">{translateMessage(t, checkWord)}</Alert>}
              {problem && <PublishFailed problem={problem} review={review} />}
              <div>
                <Button variant="primary" icon="send" loading={create.isPending || createBatch.isPending} disabled={!!checkWord || (several && sending.length === 0)}
                  onClick={() => void submit(ready.approval)}>
                  {when === 'now' ? 'Publish now' : 'Schedule post'}
                </Button>
              </div>
            </Card></section>}
          </VStack>
        </Grid>
      )}

      <PostPublications creativeId={creativeId} />
    </VStack>
  );
}

/** An account as a person reads it: network and name, and its state when it is not connected. */
const accountLabelOf = (id: string, list: { id: string; name: string; channel: ChannelAccountRead['channel']; state: string }[] | undefined, t: Tx): string => {
  const found = list?.find((x) => x.id === id);
  return found ? `${platformName(found.channel)} · ${found.name}${found.state === 'CONNECTED' ? '' : ` · ${t(accountWord(found.state as never))}`}` : t('An account you cannot see');
};

/** The accounts a batch was refused for (409): nothing was made; send to the rest, or get a new approval. */
function Refused({ refusals, nameOf, left, busy, onSendRest }: {
  refusals: BatchRefusal[]; nameOf: (id: string) => string; left: string[]; busy: boolean; onSendRest: () => void;
}): ReactElement {
  const t = useT();
  return (
    <Alert tone="blocked" title="Nothing was published"
        action={left.length > 0 ? <Button size="sm" variant="secondary" loading={busy} onClick={onSendRest}>Send without these accounts</Button> : undefined}>
        <VStack gap={2}>
          {refusals.map((r) => (
            <VStack key={r.channel_account_id} gap={1}>
              <ChannelLabel text={`${nameOf(r.channel_account_id)}: ${translateMessage(t, refusalWord(r, t))}`} />
              {r.publication_id && <Link href={`/marketing/publications/item/${encodeURIComponent(r.publication_id)}`}>{t('Open that publication')}</Link>}
            </VStack>
          ))}
          {left.length === 0 && <Text type="supporting" color="secondary">{t('No account is left to send to. Get an approval that covers the accounts you need.')}</Text>}
        </VStack>
      </Alert>
  );
}

/** One row per account of a batch, each with its own state and, when it did not go out, its own retry. */
function BatchResult({ batch, nameOf, onChanged }: { batch: PublicationBatchRead; nameOf: (id: string) => string; onChanged: () => Promise<void> }): ReactElement {
  const t = useT();
  const { toast } = useToast();
  const retry = useMutation({ mutationFn: (v: { id: string; version: number }) => publicationsApi.retry(v.id, v.version, newPublicationKey()) });
  const again = async (id: string, version: number) => {
    try {
      await retry.mutateAsync({ id, version });
      await onChanged();
      toast('Sent again', 'done', 'Only this account was retried.');
    } catch (e) {
      const p = publishProblem(e);
      toast('Not retried', 'blocked', p.reference ? `${translateMessage(t, p.message)} ${t('Reference {reference}.', { reference: p.reference })}` : translateMessage(t, p.message));
    }
  };
  return (
    <section aria-label={t('Sent to each account')}><Card>
      <Heading level={3}>{t('Sent to each account')}</Heading>
      <VStack gap={4}>
        {batch.items.map((p) => {
          const why = p.state === 'FAILED' ? p.state_message : publicationBlocked(p);
          return (
            <HStack key={p.publication_id} gap={3} vAlign="center" wrap="wrap">
              <StackItem size="fill">
                <VStack gap={1}>
                  <ChannelLabel text={nameOf(p.channel_account_id)} />
                  {why && <Text type="supporting" color="secondary">{translateMessage(t, why)}</Text>}
                </VStack>
              </StackItem>
              <PublicationBadge p={p} />
              {(p.state === 'FAILED' || p.state === 'BLOCKED') && (
                <Button size="sm" variant="secondary" loading={retry.isPending && retry.variables?.id === p.publication_id} onClick={() => void again(p.publication_id, p.version)}>Retry</Button>
              )}
              <Link href={`/marketing/publications/item/${encodeURIComponent(p.publication_id)}`}>{t('Open')}</Link>
            </HStack>
          );
        })}
      </VStack>
      <Text type="supporting" color="secondary">{t('Each account is sent on its own. Retrying one never posts again to an account that already has it.')}</Text>
    </Card></section>
  );
}

const accountName = (a: ApprovalRead, list: { id: string; name: string; channel: ChannelAccountRead['channel']; state: string }[] | undefined, t: Tx): string => {
  const id = a.manifest.placement.channel_account_id;
  const found = list?.find((x) => x.id === id);
  if (!found) return a.manifest.placement.channel === 'facebook' ? t('Facebook Page') : a.manifest.placement.channel;
  return `${platformName(found.channel)} · ${found.name}${found.state === 'CONNECTED' ? '' : ` · ${t(accountWord(found.state as never))}`}`;
};

/** Why this post cannot be published now, and the way back: its review page. */
function NotReady({ ready, review, canReview }: { ready: Exclude<ReturnType<typeof publishableApproval>, { ok: true }>; review: string; canReview: boolean }): ReactElement {
  const t = useT();
  const back = canReview ? <Button size="sm" variant="secondary" href={review}>Open the review page</Button> : undefined;
  if (ready.reason === 'EXPIRED') {
    return <Alert tone="blocked" title="Blocked" action={back}>{BLOCKED_EXPIRED}</Alert>;
  }
  if (ready.reason === 'CHANGED') {
    return (
      <Alert tone="blocked" title="Blocked" action={back}>
        {t('Blocked: the approval no longer covers the post ({reasons}). Nothing was sent to Meta. Get a new approval.', { reasons: ready.stale.map((x) => t(staleWord(x))).join(', ') })}
      </Alert>
    );
  }
  return (
    <Alert tone="waiting" title="Not approved yet" action={back}>
      A reviewer has to approve this post before it can be published. Nothing was sent to Meta.
    </Alert>
  );
}

/** A refused request, in words, with the way forward and the reference to quote. */
function PublishFailed({ problem, review }: { problem: PublishProblem; review: string }): ReactElement {
  const t = useT();
  const { can } = useAuth();
  return (
    <Alert tone="blocked" title={problem.expired || problem.message.startsWith('Blocked:') ? 'Blocked' : 'The post was not published'}
      action={problem.expired && can('approval:decide') ? <Button size="sm" variant="secondary" href={review}>Open the review page</Button> : undefined}>
      <ProblemText message={problem.message} reference={problem.reference} />
      {problem.existing && <Link href={`/marketing/publications/item/${encodeURIComponent(problem.existing)}`}>{t('Open that publication')}</Link>}
    </Alert>
  );
}

/** What was already made of this post, newest first, paged by keyset. */
function PostPublications({ creativeId }: { creativeId: string }): ReactElement {
  const t = useT();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const list = useInfiniteQuery({
    queryKey: ['publish', tenant, 'list', creativeId],
    queryFn: ({ pageParam, signal }) => publicationsApi.list({ creativeId, before: pageParam, limit: 20 }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_before ?? undefined,
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <section aria-label={t('Publications of this post')}>
      <Card>
        <Heading level={3}>{t('Publications of this post')}</Heading>
        {list.isError && <Alert tone="blocked" title="Could not load the publications"><ProblemText {...problemOf(list.error)} /></Alert>}
        {list.isSuccess && rows.length === 0 && <EmptyState kind="none" icon="send" title="Nothing published from this post yet" />}
        {rows.length > 0 && <PagedRows rows={rows} what="publications">{(shown) => <List hasDividers>
          {shown.map((p) => (
            <ListItem key={p.publication_id} href={`/marketing/publications/item/${encodeURIComponent(p.publication_id)}`}
              endContent={<PublicationBadge p={p} />}
              label={<Text type="body">{p.publish_now
                ? t('Version {n} · sent as soon as possible', { n: p.creative_version })
                : t('Version {n} · set for {time} ({zone})', { n: p.creative_version, time: `${p.scheduled_local_time?.replace('T', ' ').slice(0, 16)}`, zone: `${p.timezone}` })}</Text>}
              description={t('Made {when}', { when: fmtDateTime(p.created_at) })} />
          ))}
        </List>}</PagedRows>}
        {list.hasNextPage && (
          <div><Button variant="secondary" size="sm" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Show older publications</Button></div>
        )}
      </Card>
    </section>
  );
}

const problemOf = (e: unknown): { message: string; reference?: string } => {
  const p = publishProblem(e);
  return { message: p.message, reference: p.reference };
};
