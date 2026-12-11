import { platformName } from '@/components/ui/PlatformLogo';
import { reviewHref } from '@/pages/approvals/queueList';
import { useRef, useState, type ReactElement } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTimeInput, type ISODateTimeString } from '@astryxdesign/core/DateTimeInput';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Heading, Text } from '@astryxdesign/core/Text';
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
import { useT } from '@/context/LanguageContext';
import { imageAltForBrief } from '@/components/media/imageAlt';
import { fmtDateTime } from '@/lib/utils';
import { PostPreview } from '@/pages/create/parts';
import { PostImages } from '@/pages/create/multiImage/PostImages';
import { staleWord } from '@/pages/approvals/reviewRules';
import NoPermission from '@/pages/NoPermission';
import { InDevelopment, QueryState, accountWord, useInDevelopment } from '@/pages/shared/ui';
import { PublicationBadge, ProblemText, PublishingControls } from './publishParts';
import {
  BLOCKED_EXPIRED, TIMEZONES, approvedAccounts, buildBatch, buildCreate, contentTypeOf, defaultZone, kindOfPost, publicationBlocked, publishCheckWord, publishProblem, publishableApproval, refusalWord, scheduleProblem,
  translateMessage, type PublishProblem, type When,
} from './publishRules';

type T = ReturnType<typeof useT>;

/**
 * Publish one approved post (NRC-14, NRC-49), opened by its creative id like the review page,
 * because the backend has no list of approved posts. The form loads the post's effective
 * approval and sends it with the request: the approval covers one channel account and one exact
 * version, so that is what goes out. The post is sent now or at a wall-clock time in a time zone.
 * An approval for several accounts (NRC-68, API #93) is published with one request that makes one
 * publication per account; each then has its own state and its own retry.
 * A checked client post (NRC-40 on API #99) is published the same way at publish/client/:creativeId.
 */
export default function PublishPost({ kind = 'creative' }: { kind?: CreativeKind }): ReactElement {
  const { can } = useAuth();
  const clientHidden = useInDevelopment('clientApproval');
  if (!can('publication:manage')) return <NoPermission section="Publications" />;
  if (kind === 'client_creative' && clientHidden) {
    return <InDevelopment feature="Publishing a checked post" description="Approving and publishing a post you checked with Check an existing post is being built and will be available soon." />;
  }
  return <Publish kind={kind} />;
}


function Publish({ kind }: { kind: CreativeKind }): ReactElement {
  const { creativeId = '' } = useParams();
  const review = reviewHref(creativeId, kind);
  const { can } = useAuth();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const navigate = useNavigate();
  const { toast } = useToast();
  const t = useT();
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
    content_type: contentTypeOf(approvalNow.approval),
    study_id: approvalNow.approval.manifest.study.study_id,
  } : null;
  const check = useQuery({
    queryKey: ['publish', tenant, 'check', target?.account_id, target?.content_type, target?.study_id],
    queryFn: () => channelCapabilitiesApi.publishCheck({ account_id: target?.account_id ?? '', content_type: target?.content_type ?? 'image', study_id: target?.study_id ?? '' }),
    enabled: !!target?.account_id,
  });
  const checkWord = check.data ? publishCheckWord(check.data) : null;

  const crumbs = [{ label: 'Publications', to: '/marketing/publications' }, { label: creativeId, mono: true }];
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
  const nameOf = (id: string) => accountLabelOf(id, t, accounts.data?.items);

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
      toast(when === 'now' ? t('Queued for {n} accounts', { n: made.items.length }) : t('Scheduled for {n} accounts', { n: made.items.length }), 'done', t('Each account has its own status below. Approval is checked again before anything is sent.'));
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
    setWhenProblem(bad);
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
      toast(when === 'now' ? t('Publication queued') : t('Publication scheduled'), 'done', t('Follow it on the next page. Approval is checked again before anything is sent.'));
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
              image={ready.approval.manifest.asset ? { assetId: ready.approval.manifest.asset.asset_id, alt: imageAltForBrief(ready.approval.manifest.content.prompt) } : undefined} />
          </section>
          <VStack gap={6}>
            <section aria-label={t('What will be published')}><Card>
              <Heading level={3}>{t('What will be published')}</Heading>
              <MetadataList>
                <MetadataListItem label={t('Post')}>{t('Version {n}', { n: ready.approval.creative_version })}</MetadataListItem>
                <MetadataListItem label={t('Goes to')}>{several ? sending.map(nameOf).join(', ') : accountName(ready.approval, t, accounts.data?.items)}</MetadataListItem>
                {dropped.length > 0 && <MetadataListItem label={t('Left out')}>{dropped.map(nameOf).join(', ')}</MetadataListItem>}
                <MetadataListItem label={t('Kind of post')}>{kindOfPost(ready.approval, t)}</MetadataListItem>
                <MetadataListItem label={t('Approved by')}>{ready.approval.approver_name ?? ready.approval.approver_sub}</MetadataListItem>
                <MetadataListItem label={t('Approved')}>{fmtDateTime(ready.approval.created_at)}</MetadataListItem>
                {ready.approval.expires_at && <MetadataListItem label={t('Approval valid until')}>{fmtDateTime(ready.approval.expires_at)}</MetadataListItem>}
              </MetadataList>
              <Text type="supporting" color="secondary">
                {several ? t('The approval covers these accounts and this exact version. It cannot be sent anywhere else.') : t('The approval covers this account and this exact version. It cannot be sent anywhere else.')}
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
              <Alert tone="waiting" title={t('Not available in this build')}>
                {t('This approval covers several accounts. Publishing to several accounts at once is not switched on here yet, so nothing can be sent from this page.')}
              </Alert>
            )}

            {!batch.data && !(several && !multi) && <section aria-label={t('When')}><Card>
              <Heading level={3}>{t('When')}</Heading>
              <RadioList label={t('Send')} value={when} onChange={(v) => { setWhen(v as 'now' | 'later'); setWhenProblem(null); }} orientation="horizontal">
                <RadioListItem value="now" label={t('Now')} />
                <RadioListItem value="later" label={t('At a set time')} />
              </RadioList>
              {when === 'later' && (
                <Grid columns={{ minWidth: 220 }} gap={4}>
                  <DateTimeInput label={t('Date and time')} isRequired value={localTime as ISODateTimeString}
                    status={whenProblem ? { type: 'error', message: t(whenProblem) } : undefined}
                    onChange={(v) => { setLocalTime(v ?? ''); setWhenProblem(null); }}
                    description={t('The time on the clock in the time zone you choose. Daylight-saving changes are handled by the time zone.')} />
                  <Selector label={t('Time zone')} value={timezone} onChange={(v) => v && setTimezone(v)} options={TIMEZONES} width="100%" hasSearch />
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
const accountLabelOf = (id: string, t: T, list?: { id: string; name: string; channel: ChannelAccountRead['channel']; state: string }[]): string => {
  const found = list?.find((x) => x.id === id);
  return found ? `${platformName(found.channel)} · ${found.name}${found.state === 'CONNECTED' ? '' : ` · ${t(accountWord(found.state as never))}`}` : t('An account you cannot see');
};

/** The accounts a batch was refused for (409): nothing was made; send to the rest, or get a new approval. */
function Refused({ refusals, nameOf, left, busy, onSendRest }: {
  refusals: BatchRefusal[]; nameOf: (id: string) => string; left: string[]; busy: boolean; onSendRest: () => void;
}): ReactElement {
  const t = useT();
  return (
    <section aria-label={t('Accounts that cannot take this post')}>
      <Alert tone="blocked" title={t('Nothing was published')}
        action={left.length > 0 ? <Button size="sm" variant="secondary" loading={busy} onClick={onSendRest}>{t('Send without these accounts')}</Button> : undefined}>
        <VStack gap={2}>
          {refusals.map((r) => (
            <VStack key={r.channel_account_id} gap={1}>
              <Text type="body">{`${nameOf(r.channel_account_id)}: ${translateMessage(t, refusalWord(r))}`}</Text>
              {r.publication_id && <Link href={`/marketing/publications/item/${encodeURIComponent(r.publication_id)}`}>{t('Open that publication')}</Link>}
            </VStack>
          ))}
          {left.length === 0 && <Text type="supporting" color="secondary">{t('No account is left to send to. Get an approval that covers the accounts you need.')}</Text>}
        </VStack>
      </Alert>
    </section>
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
      toast(t('Sent again'), 'done', t('Only this account was retried.'));
    } catch (e) {
      const p = publishProblem(e);
      toast(t('Not retried'), 'blocked', p.reference ? `${translateMessage(t, p.message)} ${t('Reference {reference}.', { reference: p.reference })}` : translateMessage(t, p.message));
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
                  <Text type="body">{nameOf(p.channel_account_id)}</Text>
                  {why && <Text type="supporting" color="secondary">{translateMessage(t, why)}</Text>}
                </VStack>
              </StackItem>
              <PublicationBadge p={p} />
              {(p.state === 'FAILED' || p.state === 'BLOCKED') && (
                <Button size="sm" variant="secondary" loading={retry.isPending && retry.variables?.id === p.publication_id} onClick={() => void again(p.publication_id, p.version)}>{t('Retry')}</Button>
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

const accountName = (a: ApprovalRead, t: T, list?: { id: string; name: string; channel: ChannelAccountRead['channel']; state: string }[]): string => {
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
        {t('Blocked: the approval no longer covers the post ({reasons}). Nothing was sent to Meta. Get a new approval.', { reasons: ready.stale.map((s) => t(staleWord(s))).join(', ') })}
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
  const { can } = useAuth();
  const t = useT();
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
  const { context } = useSession();
  const t = useT();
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
        {list.isSuccess && rows.length === 0 && <Text type="body" color="secondary">{t('Nothing has been published from this post yet.')}</Text>}
        <VStack gap={3}>
          {rows.map((p) => (
            <HStack key={p.publication_id} gap={3} vAlign="center" wrap="wrap">
              <PublicationBadge p={p} />
              <StackItem size="fill">
                <Text type="body">{t('Version {n} · {when}', { n: p.creative_version, when: p.publish_now ? t('sent as soon as possible') : t('set for {time} ({zone})', { time: p.scheduled_local_time?.replace('T', ' ').slice(0, 16) ?? '', zone: p.timezone ?? '' }) })}</Text>
                <Text type="supporting" color="secondary">{t('Made {when}', { when: fmtDateTime(p.created_at) })}</Text>
              </StackItem>
              <Link href={`/marketing/publications/item/${encodeURIComponent(p.publication_id)}`}>{t('Open')}</Link>
            </HStack>
          ))}
        </VStack>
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
