import { postLabel } from '../shared/postLabel';
import { PagedRows } from '@/components/ui/PagedRows';
import { ChannelLabel, PlatformLogo, platformName } from '@/components/ui/PlatformLogo';
import { useRef, useState, type ComponentProps, type ReactElement } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DateInput, MultiSelector, TextArea, TextInput } from '@/components/ui/fields';
import { Grid } from '@astryxdesign/core/Grid';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@/components/ui/Text';
import { z } from 'zod';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { http } from '@/api/http';
import { approvalsApi, coveredAccounts, MAX_APPROVAL_ACCOUNTS, newApprovalKey, type ApprovalCreate, type ApprovalManifestRead, type ApprovalRead, type ChannelAccountRead, type CreativeKind } from '@/api/approvals';
import { isApiError } from '@/api/errors';
import type * as S from '@/api/schemas.gen';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { PageNotice } from '@/components/ui/PageNotice';
import { Alert, EmptyState, PageHeader } from '@/components/ui/Misc';
import { Selector } from '@/components/ui/Selector';
import { useToast } from '@/components/ui/Toast';
import { imageAltForBrief } from '@/components/media/imageAlt';
import { listHref } from '@/lib/urlState';
import { fmtDateTime } from '@/lib/utils';
import { PostPreview } from '@/pages/create/parts';
import { blockerText, PostImages } from '@/pages/create/multiImage/PostImages';
import NoPermission from '@/pages/NoPermission';
import { InDevelopment, QueryState, ValidationBadge, accountWord, useInDevelopment, useSimTools } from '@/pages/shared/ui';
import { IrbBadge, IrbNotice } from '@/pages/shared/IrbNotice';
import { needsIrb, reviewIrbLines } from '@/pages/shared/irb';
import { DecisionBar } from './DecisionBar';
import { publishHref } from './queueList';
import { Person } from '@/lib/people';
import { useT } from '@/context/LanguageContext';
import type { Tx } from '@/pages/create/tx';
import { adNotSaved, answerKey, approveGate, buildDecision, decisionProblem, effectiveView, gapKey, IRB_LIMITS, MIN_GAP_NOTE_CHARS, NO_AD, staleWord, todayUtc, type AdAnswer, type Answers, type GapNotes } from './reviewRules';

/**
 * Review of one post, opened by its creative id (/marketing/approvals/post/:creativeId), from the
 * review queue (POST /approvals/search) or from a link to the post (NRC-12). The reviewer picks the channel
 * account the post goes to (an approval covers that account only), reads exactly what would be
 * published (the approval manifest), answers what needs a person, and records one decision bound
 * to that manifest. The account is kept in the address (?account=) so the link can be shared.
 * A checked client post ("Check an existing post", NRC-40 on API #99) is reviewed the same way at
 * /marketing/approvals/client-post/:creativeId: its checks are one validation report, and it has no brief.
 * With NRC-68 (API #93) one approval covers up to 10 accounts, each kept as its own ?account=.
 */
export default function PostReview({ kind = 'creative' }: { kind?: CreativeKind }): ReactElement {
  const { can } = useAuth();
  const clientHidden = useInDevelopment('clientApproval');
  if (!can('approval:decide')) return <NoPermission section="Approvals" />;
  if (kind === 'client_creative' && clientHidden) {
    return <InDevelopment feature="Approving a checked post" description="Approving and publishing a post you checked with Check an existing post is being built and will be available soon." />;
  }
  return <Review kind={kind} />;
}

const DECISION_WORD: Record<S.ApprovalDecision, [string, 'done' | 'blocked']> = {
  APPROVE: ['Approved', 'done'], REJECT: ['Rejected', 'blocked'], REQUEST_CHANGES: ['Changes requested', 'blocked'],
};
const KIND_WORD = { brief: 'Brief', text: 'Caption', image_text: 'Text on the image', image: 'Image', video: 'Video' } as const;
/** An account blocker that means the account can't take this kind of post at all (#93, #100). */
const NOT_AVAILABLE: readonly S.BlockerCode[] = ['ACCOUNT_FORMAT_NOT_SUPPORTED', 'MEDIA_ITEMS_NOT_SUPPORTED'];
const accountLabel = (a: ChannelAccountRead, t: Tx): string =>
  `${platformName(a.channel)} · ${a.name}${a.state === 'CONNECTED' ? '' : ` · ${t(accountWord(a.state))}`}`;

/**
 * Why the account list is empty (NRC-58). An admin sees every account of the organisation, so an
 * empty list means none is connected; anyone else sees only the accounts of social sets their
 * access groups may use (plus those in no set), so either reason is possible. Only an admin can
 * connect an account, so only an admin gets the link.
 */
function NoAccounts({ admin }: { admin: boolean }): ReactElement {
  const t = useT();
  if (!admin) {
    return <Text type="supporting" color="secondary">{t('No account is available to choose. Either none is connected yet, or every connected account is in a social set your access groups cannot use. An administrator connects accounts and gives groups access to social sets.')}</Text>;
  }
  return (
    <VStack gap={2}>
      <Text type="supporting" color="secondary">{t('No social account is connected yet. Connect a Facebook Page or Instagram account first, then choose it here.')}</Text>
      <div><Button variant="secondary" size="sm" icon="globe" href="/marketing/integrations">Open Connected accounts</Button></div>
    </VStack>
  );
}

/** Simulation only (?simtools=1): empty the account list to see the hint above (NRC-58). */
function AccountsSimTools({ queryKey }: { queryKey: unknown[] }): ReactElement | null {
  const t = useT();
  const simTools = useSimTools();
  const client = useQueryClient();
  const { toast } = useToast();
  const [hidden, setHidden] = useState(false);
  if (!simTools) return null;
  const toggle = async () => {
    await http.post('/__sim/hide-channel-accounts', z.unknown(), { on: !hidden });
    setHidden(!hidden);
    await client.invalidateQueries({ queryKey });
    toast(hidden ? t('The connected accounts are listed again') : t('No connected account is listed now'), 'waiting');
  };
  return (
    <Card>
      <CardHead title="Simulation tools" icon="warn" />
      <CardBody>
        <Button variant="ghost" size="sm" onClick={() => void toggle()}>{hidden ? 'List the connected accounts again' : 'List no connected accounts'}</Button>
      </CardBody>
    </Card>
  );
}

function Review({ kind }: { kind: CreativeKind }): ReactElement {
  const t = useT();
  const { creativeId = '' } = useParams();
  const client = kind === 'client_creative';
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  // Several accounts wait for API #93 in real builds (config/inDevelopment.ts): one account then.
  const multi = !useInDevelopment('multiAccount');
  const asked = [...new Set(params.getAll('account').filter(Boolean))];
  const accountIds = multi ? asked.slice(0, MAX_APPROVAL_ACCOUNTS) : asked.slice(0, 1);
  const { context, me } = useSession();
  const tenant = context.tenant.tenant_id;
  const { toast } = useToast();
  const queries = useQueryClient();
  const [answers, setAnswers] = useState<Answers>({});
  const [notes, setNotes] = useState<GapNotes>({});
  // The version this reviewer just decided: its emptied notes must not read as a new reason Approve is off.
  const [decidedVersion, setDecidedVersion] = useState<number | null>(null);
  const [ad, setAd] = useState<AdAnswer>(NO_AD);
  // "Post for ad?" waits for API #81 in real builds (config/inDevelopment.ts): nothing is asked or sent.
  const adInDev = useInDevelopment('postForAd');
  const adNow = adInDev ? NO_AD : ad;
  const [problem, setProblem] = useState<string | null>(null);
  /** Approved, but the reply came back without the ad answer that was sent (an API without #81). */
  const [adLost, setAdLost] = useState(false);
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  // "Needs IRB" (NRC-66, API #121): a notice beside the checks; it never blocks or changes the gate.
  const irbOn = !useInDevelopment('needsIrb');

  const accounts = useQuery({
    queryKey: ['review', tenant, 'accounts'],
    queryFn: ({ signal }) => approvalsApi.channelAccounts({ limit: 100 }, signal),
  });
  const manifestKey = ['review', tenant, 'manifest', kind, creativeId, ...accountIds];
  const manifest = useQuery({
    queryKey: manifestKey,
    queryFn: ({ signal }) => approvalsApi.manifest(creativeId, { channelAccountIds: accountIds, kind }, signal),
    // Choosing another account keeps the page (and the open account list) while the new manifest loads.
    placeholderData: keepPreviousData,
  });
  const historyKey = ['review', tenant, 'history', kind, creativeId];
  const history = useInfiniteQuery({
    queryKey: historyKey,
    queryFn: ({ pageParam, signal }) => approvalsApi.history(creativeId, { cursor: pageParam, limit: 20, kind }, signal),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const reload = () => Promise.all([queries.invalidateQueries({ queryKey: manifestKey }), queries.invalidateQueries({ queryKey: historyKey })]);

  const decide = useMutation({ mutationFn: (v: { body: ApprovalCreate; key: string }) => approvalsApi.decide(v.body, v.key) });

  const m = manifest.data;
  if (!m) {
    const gone = manifest.isError && isApiError(manifest.error) && (manifest.error.kind === 'not_found' || manifest.error.kind === 'forbidden');
    return (
      <VStack gap={8}>
        <PageHeader title="Review post" crumbs={[{ label: t('Needs approval'), to: '/marketing/approvals' }, { label: postLabel(creativeId, undefined, t) }]} />
        {gone
          ? <EmptyState icon="search" title="Post not found" description="It does not exist, or it is not available to you in this organisation." />
          : <QueryState query={manifest} what="the post">{() => null}</QueryState>}
      </VStack>
    );
  }

  const gate = approveGate(m, answers, me.user_id, notes, adNow, context.acts_alone, t);
  /** The manifest on screen is for the accounts chosen before: nothing may be decided on it. */
  const loadingAccounts = manifest.isPlaceholderData;
  const effective = history.data?.pages[0]?.effective;
  const decisions = history.data?.pages.flatMap((p) => p.items) ?? [];
  const status = effective ? effectiveView(effective, t) : undefined;
  const placement = m.manifest.placement;
  const format = context.post_formats.find((f) => f.post_format === placement.post_format) ?? context.post_formats[0];
  // A text post (API #95) goes out with no image, so its preview shows none (#53 review).
  const assetId = placement.post_format === 'text' ? undefined : m.manifest.asset?.asset_id;
  const irbLines = irbOn ? reviewIrbLines(m.irb_needed, m.irb_flags, t) : null;
  const irbRuns = new Set(irbOn ? (m.irb_flags ?? []).filter((f) => needsIrb(f.irb_flag)).map((f) => f.validation_run_id) : []);

  const pick = (ids: string[]) => {
    setProblem(null);
    setAdLost(false);
    setParams(new URLSearchParams(ids.slice(0, MAX_APPROVAL_ACCOUNTS).map((id) => ['account', id])), { replace: true });
  };
  const accountOptions = (accounts.data?.items ?? []).map((a) => ({ value: a.id, label: accountLabel(a, t), icon: <PlatformLogo platform={a.channel} size={16} decorative /> }));
  const nameOf = (id: string): string => accounts.data?.items.find((a) => a.id === id)?.name ?? t('This account');
  const networkAndName = (id: string): string => {
    const a = accounts.data?.items.find((x) => x.id === id);
    return a ? `${platformName(a.channel)} · ${a.name}` : nameOf(id);
  };
  /** Blockers about one account (#93): the reviewer can drop that account and approve the rest. */
  const accountBlockers = m.blockers.filter((b) => !!b.channel_account_id && accountIds.includes(b.channel_account_id));
  const covered = coveredAccounts(m.manifest);

  /** Records the decision. The same Idempotency-Key is kept while the same decision is retried. */
  const record = async (d: S.ApprovalDecision, reason: string): Promise<{ reason: string } | void> => {
    const body = buildDecision(m, d, reason, answers, notes, adNow);
    const payload = JSON.stringify(body);
    if (attempt.current?.payload !== payload) attempt.current = { payload, key: newApprovalKey() };
    setProblem(null);
    setAdLost(false);
    try {
      const saved = await decide.mutateAsync({ body, key: attempt.current.key });
      const lost = adNotSaved(body, saved);
      attempt.current = null;
      setDecidedVersion(m.creative_version);
      setAnswers({});
      setNotes({});
      setAd(NO_AD);
      await reload();
      // The queue, the drafts list and the activity read the same decision.
      for (const k of ['approvals', 'drafts', 'activity']) void queries.invalidateQueries({ queryKey: ['ws', tenant, k] });
      // Never a plain success when the ad answer was dropped: the warning below says what to do.
      if (lost) { setAdLost(true); return; }
      toast(d === 'APPROVE' ? t('Version {n} approved', { n: m.creative_version }) : d === 'REJECT' ? t('Post rejected') : t('Changes requested'), 'done',
        d === 'APPROVE' ? t('A publisher can now schedule it. Approval is not publication.') : t('The creator sees your reason on the draft.'));
    } catch (err) {
      const p = decisionProblem(err, t);
      // A refused reason is shown under the reason box, not as a notice (15 Dec 2026).
      if (p.reason) return { reason: p.reason };
      // A refused reason is shown under the reason box, not as a notice (15 Dec 2026).
      if (p.reason) return { reason: p.reason };
      setProblem(p.message);
      if (p.reload) { attempt.current = null; await reload(); }
    }
  };

  return (
    <VStack gap={6}>
      <PageHeader title="Review post"
        crumbs={[{ label: t('Needs approval'), to: '/marketing/approvals' }, { label: postLabel(creativeId, m.creative_version, t) }]}
        badge={status && <Badge variant={status.tone}>{status.word}</Badge>}
        actions={<Button variant="secondary" href={listHref('/marketing/approvals')}>Back to the queue</Button>}
        description="You are deciding on exactly what is shown here. Any later edit makes the decision out of date." />

      <section aria-label={t('Approval status')}>
        <Card>
          <HStack gap={3} vAlign="center" wrap="wrap">
            <Heading level={3}>{t('Approval status')}</Heading>
            {status && <Badge variant={status.tone}>{status.word}</Badge>}
          </HStack>
          {status ? (
            <VStack gap={2}>
              {status.reasons.filter((r) => r !== status.word).map((r) => <Text key={r} type="body">{r}</Text>)}
              <Text type="supporting" color="secondary">{status.next}</Text>
              {effective?.state === 'APPROVED' && effective.fresh && can('publication:manage') && (
                <div><Button variant="secondary" size="sm" icon="send" href={publishHref(creativeId, kind)}>Publish this post</Button></div>
              )}
              {effective?.blockers.map((b, i) => <Text key={i} type="supporting" color="secondary">{b.message}</Text>)}
            </VStack>
          ) : <Text type="supporting" color="secondary">{history.isError ? t('The decision history could not be loaded.') : t('Loading the decision history.')}</Text>}
        </Card>
      </section>

      <section aria-label={t('Where it goes')}>
        <Card>
          <Heading level={3}>{t('Where it goes')}</Heading>
          {multi ? (
            <MultiSelector label="Channel accounts" plain width="100%" placeholder="Choose the accounts this post goes to" hasClear
              triggerDisplay="badges" hasSearch={accountOptions.length > 15} presentation="adaptive"
              value={accountIds} isDisabled={accounts.isPending} options={accountOptions} renderOption={(o) => <ChannelLabel text={o.label ?? o.value} />}
              onChange={(v) => pick(v)} />
          ) : (
            <Selector label="Channel account" plain width="100%" placeholder="Choose the account this post goes to" hasClear
              value={accountIds[0] ?? null} isDisabled={accounts.isPending} options={accountOptions}
              onChange={(v) => pick(v ? [v] : [])} />
          )}
          {accounts.isError && <Text type="supporting" color="secondary">{t('The accounts could not be loaded. Reload the page.')}</Text>}
          {accounts.isSuccess && accounts.data.items.length === 0 && <NoAccounts admin={can('membership:manage')} />}
          {accountBlockers.map((b) => (
            <HStack key={`${b.code}:${b.channel_account_id}`} gap={3} vAlign="center" wrap="wrap">
              {/* Icon and message stay together; on a narrow screen only the Drop button moves down. */}
              <StackItem size="fill">
                <HStack gap={3} vAlign="center">
                  <Icon name="alert-circle" size={16} color="warning" />
                  {NOT_AVAILABLE.includes(b.code) && <Badge variant="blocked">Not available</Badge>}
                  <StackItem size="fill"><Text type="body">{`${nameOf(b.channel_account_id!)}: ${b.message}`}</Text></StackItem>
                </HStack>
              </StackItem>
              <Button variant="secondary" size="sm" onClick={() => pick(accountIds.filter((id) => id !== b.channel_account_id))}>{t('Drop {name}', { name: nameOf(b.channel_account_id!) })}</Button>
            </HStack>
          ))}
          <Text type="supporting" color="secondary">
            {multi ? t('An approval covers the accounts you choose here, up to {max}, and no others.', { max: MAX_APPROVAL_ACCOUNTS }) : t('An approval covers the account you choose here, and no other.')}
          </Text>
        </Card>
      </section>
      <AccountsSimTools queryKey={['review', tenant, 'accounts']} />

      {/* A card at the bottom-left; the reason also sits next to Approve (DecisionBar). */}
      {m.blockers.length > 0 && (
        <PageNotice id="review-blockers" tone="blocked" title={t('This post cannot be approved yet')}>
          {m.blockers.map((b) => blockerText(b, t)).join(' ')}
        </PageNotice>
      )}

      {irbLines && <IrbNotice lines={irbLines} />}

      <Grid columns={{ minWidth: 340, repeat: 'fit' }} gap={6}>
        <section aria-label={t('Post preview')} data-tour="review-post">
          <PostPreview tenantName={context.tenant.name} caption={m.manifest.content.caption ?? ''} format={format} full
            image={assetId ? { assetId, alt: client ? t('Image uploaded for the checked post') : imageAltForBrief(m.manifest.content.prompt) } : undefined} />
        </section>
        <VStack gap={6}>
          <Card aria-label={t('What you are approving')} data-tour="review-summary">
            <Heading level={3}>{t('What you are approving')}</Heading>
            <MetadataList>
              <MetadataListItem label={t('Post')}>{t('Version {n}', { n: m.creative_version })}</MetadataListItem>
              {client && <MetadataListItem label={t('Kind of post')}>{t('Checked client post')}</MetadataListItem>}
              {placement.post_format !== 'text' && (m.manifest.assets?.length ?? 0) > 1 && <MetadataListItem label={t('Images')}>{t('{n} images, in order', { n: m.manifest.assets?.length ?? 0 })}</MetadataListItem>}
              <MetadataListItem label={t('Placement')}><ChannelLabel text={`${platformName(placement.channel)} · ${placement.post_format === 'text' ? t('Text post') : t(placement.post_format.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase())).toLowerCase()}`} /></MetadataListItem>
              {covered.length > 1 && <MetadataListItem label={t('Accounts')}><VStack gap={1}>{covered.map((id) => <ChannelLabel key={id} text={networkAndName(id)} />)}</VStack></MetadataListItem>}
              <MetadataListItem label={t('Study')}>{m.manifest.study.snapshot_version == null ? t('No approved study snapshot') : t('Study snapshot version {n}', { n: m.manifest.study.snapshot_version })}</MetadataListItem>
              <MetadataListItem label={t('Rules')}>{m.manifest.policy ? t('Policy version {n}', { n: m.manifest.policy.version }) : t('No policy recorded')}</MetadataListItem>
              <MetadataListItem label={t('Written by')}>{m.manifest.creative.authors.length ? m.manifest.creative.authors.map((a, i) => <span key={a}>{i > 0 && ', '}<Person id={a} /></span>) : '—'}</MetadataListItem>
            </MetadataList>
            {/* A checked client post has no brief: nothing was generated (prompt is null, API #99). */}
            {m.manifest.content.prompt && (
              <VStack gap={1}>
                <Text type="supporting" color="secondary">{t('Brief')}</Text>
                <Text type="body" wordBreak="break-word">{m.manifest.content.prompt}</Text>
              </VStack>
            )}
          </Card>
          <section aria-label={t('Checks')} data-tour="review-checks">
            <Card>
              <Heading level={3}>{t('Checks')}</Heading>
              {client ? <ClientChecks manifest={m} creativeId={creativeId} /> : m.manifest.validation_runs.length === 0 && <Text type="body" color="secondary">{t('No checks have been run on this version.')}</Text>}
              <VStack gap={3}>
                {m.manifest.validation_runs.map((r) => (
                  <HStack key={r.validation_run_id} gap={3} vAlign="center" wrap="wrap">
                    <StackItem size="fill"><Text type="body">{runName(r, m.manifest.assets, t)}</Text></StackItem>
                    {irbRuns.has(r.validation_run_id) && <IrbBadge />}
                    <ValidationBadge value={r.outcome ?? 'RUNNING'} />
                    <Link href={`/marketing/validation/${encodeURIComponent(m.creative_id)}/${encodeURIComponent(r.validation_run_id)}`}>{t('Evidence')}</Link>
                  </HStack>
                ))}
              </VStack>
            </Card>
          </section>
        </VStack>
      </Grid>

      <PostImages manifest={m} creativeId={m.creative_id} />

      {m.adjudications_required.length > 0 && <Adjudications manifest={m} answers={answers} onChange={setAnswers} />}
      {m.gap_acknowledgements_required.length > 0 && <GapAcknowledgements manifest={m} notes={notes} onChange={setNotes} />}
      {!adInDev && <AdDetails ad={ad} onChange={setAd} />}

      <Card aria-label={t('Your decision')} data-tour="review-decision">
        {problem && (
          <Alert tone="blocked" title={t('The decision was not recorded')}>{problem}</Alert>
        )}
        {adLost && (
          <Alert tone="blocked" title={t('Approved, but the ad choice was not kept')}>
            {t('The approval of version {n} is on file, but the service did not keep "Post for ad" or the IRB details. Do not run this post as an ad. Ask an admin to check that the service is up to date.', { n: m.creative_version })}
          </Alert>
        )}
        <DecisionBar version={m.creative_version} canApprove={gate.canApprove && !loadingAccounts} approveBlockedWhy={decidedVersion === m.creative_version ? undefined : gate.why}
          blocked={loadingAccounts} busy={decide.isPending} onSubmit={record} />
      </Card>

      <section aria-label={t('Decision history')}>
        <Card>
          <Heading level={3}>{t('Decision history')}</Heading>
          {history.isError && <Alert tone="blocked" title="Could not load the decision history">{isApiError(history.error) ? history.error.message : t('Try again in a moment.')}</Alert>}
          {history.isSuccess && decisions.length === 0 && <EmptyState kind="none" icon="clock" title="No decisions yet" />}
          {decisions.length > 0 && <PagedRows rows={decisions} what="decisions">{(shown) => <VStack gap={4}>{shown.map((d) => <DecisionRow key={d.approval_id} d={d} />)}</VStack>}</PagedRows>}
          {history.hasNextPage && (
            <div><Button variant="secondary" size="sm" loading={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>Show older decisions</Button></div>
          )}
        </Card>
      </section>
    </VStack>
  );
}

/** A checked client post's checks: the one validation report of the version (API #99), and where to read it. */
function ClientChecks({ manifest: m, creativeId }: { manifest: ApprovalManifestRead; creativeId: string }): ReactElement {
  const t = useT();
  const r = m.manifest.validation_report;
  if (!r) return <Text type="body" color="secondary">{t('This version has no validation report yet. The creator checks the post first.')}</Text>;
  return (
    <HStack gap={3} vAlign="center" wrap="wrap">
      <StackItem size="fill"><Text type="body">{t('Validation report')}</Text></StackItem>
      <ValidationBadge value={r.outcome ?? 'RUNNING'} />
      <Link href={`/marketing/create/check/${encodeURIComponent(creativeId)}`}>{t('Evidence')}</Link>
    </HStack>
  );
}

/** A check's name; an image run of a multi-image post (#100) says which image it checked. */
function runName(r: { input_kind: S.ValidationInputKind; asset_id?: string | null }, assets: { asset_id: string }[] | null | undefined, t: Tx): string {
  const i = r.asset_id && assets ? assets.findIndex((a) => a.asset_id === r.asset_id) : -1;
  return i >= 0 ? t('Image {n}', { n: i + 1 }) : t(KIND_WORD[r.input_kind]);
}

/** One reason (required) and one piece of evidence (optional) for each rule result a person must accept. */
function Adjudications({ manifest, answers, onChange }: {
  manifest: ApprovalManifestRead; answers: Answers; onChange: (a: Answers) => void;
}): ReactElement {
  const t = useT();
  const set = (k: string, patch: Partial<Answers[string]>) => onChange({ ...answers, [k]: { ...(answers[k] ?? { reason: '', evidence: '' }), ...patch } });
  return (
    <section aria-label={t('Results you must decide')}>
      <Card>
        <Heading level={3}>{t('Results you must decide')}</Heading>
        <Text type="body" color="secondary">{t('Each result below did not pass cleanly. To approve, say why you accept it. Your reason is kept with the approval.')}</Text>
        {manifest.adjudications_required.map((a) => {
          const k = answerKey(a);
          return (
            <VStack key={k} gap={3}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Icon name="alert-circle" size={16} color="warning" />
                <Text type="body" weight="semibold">{t('{rule} · {kind} check', { rule: a.rule_id, kind: t(KIND_WORD[a.input_kind]) })}</Text>
                <Badge variant="waiting">{t(a.result === 'FAIL' ? 'Failed' : 'Needs review')}</Badge>
              </HStack>
              <TextInput label={t('Why you accept {rule}', { rule: a.rule_id })} labelTooltip="Say in a sentence why this finding can be accepted for this post." isRequired value={answers[k]?.reason ?? ''} width="100%"
                onChange={(v) => set(k, { reason: v })} />
              <TextInput label={t('Evidence for {rule}', { rule: a.rule_id })} labelTooltip="Name a document, ticket or person that supports your reason. Optional." isOptional value={answers[k]?.evidence ?? ''} width="100%"
                placeholder="A document, ticket or person that supports it" onChange={(v) => set(k, { evidence: v })} />
            </VStack>
          );
        })}
      </Card>
    </section>
  );
}

/**
 * The parts of the image the checker could not read clearly (code LOW_OCR_CONFIDENCE, Dinesh's
 * PR 70): the reviewer looks at the image and writes what they checked, one note per part.
 */
function GapAcknowledgements({ manifest, notes, onChange }: {
  manifest: ApprovalManifestRead; notes: GapNotes; onChange: (n: GapNotes) => void;
}): ReactElement {
  const t = useT();
  const many = manifest.gap_acknowledgements_required.length > 1;
  return (
    <section aria-label={t('Parts of the image to look at')}>
      <Card>
        <Heading level={3}>{t('Parts of the image to look at')}</Heading>
        <Text type="body" color="secondary">
          {t('The checker could not read these words on the image clearly, so it could not check them against the rules. Look at the image in the preview, then write what you checked. Your note is kept with the approval.')}
        </Text>
        {manifest.gap_acknowledgements_required.map((g, i) => {
          const k = gapKey(g);
          const length = (notes[k] ?? '').trim().length;
          return (
            <VStack key={k} gap={3}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Icon name="alert-circle" size={16} color="warning" />
                <Text type="body" weight="semibold">{many ? t('{kind} check, part {n}', { kind: t(KIND_WORD[g.input_kind]), n: i + 1 }) : t('{kind} check', { kind: t(KIND_WORD[g.input_kind]) })}</Text>
                <Badge variant="waiting">Needs your eyes</Badge>
              </HStack>
              <Text type="body" wordBreak="break-word">{g.reason}</Text>
              <TextArea label={many ? t('What you checked, part {n}', { n: i + 1 }) : t('What you checked')} labelTooltip={t('At least {min} characters. Say what the words read and that they match the approved wording.', { min: MIN_GAP_NOTE_CHARS })} isRequired rows={3} width="100%" value={notes[k] ?? ''}
                status={length > 0 && length < MIN_GAP_NOTE_CHARS ? { type: 'error', message: t('Write at least {min} characters ({n} so far).', { min: MIN_GAP_NOTE_CHARS, n: length }) } : undefined}
                onChange={(v) => onChange({ ...notes, [k]: v })} />
            </VStack>
          );
        })}
      </Card>
    </section>
  );
}

/** One recorded decision: what, who, when, why, and for an approval whether it still holds. */
function DecisionRow({ d }: { d: ApprovalRead }): ReactElement {
  const t = useT();
  const [word, tone] = DECISION_WORD[d.decision];
  return (
    <VStack gap={1}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Badge variant={tone}>{t(word)}</Badge>
        {d.decision === 'APPROVE' && (d.fresh
          ? <Badge variant="done">Still valid</Badge>
          : d.stale_reasons.map((r) => <Badge key={r} variant="waiting">{t(staleWord(r))}</Badge>))}
        <Text type="supporting" color="secondary">{t('Version {n}', { n: d.creative_version })}</Text>
      </HStack>
      <Text type="body">{d.approver_name ?? d.approver_sub}</Text>
      {d.permission_policy.self_approved && (
        <Text type="supporting" color="secondary">{t('Approved by the same person who wrote it (one-person mode)')}</Text>
      )}
      <Text type="supporting" color="secondary">
        {d.expires_at && d.decision === 'APPROVE' ? t('{when} · valid until {until}', { when: fmtDateTime(d.created_at), until: fmtDateTime(d.expires_at) }) : fmtDateTime(d.created_at)}
      </Text>
      {d.reason && <Text type="body" wordBreak="break-word">{d.reason}</Text>}
      {d.adjudications.map((a) => (
        <Text key={`${a.validation_run_id}:${a.rule_id}`} type="supporting" color="secondary" wordBreak="break-word">
          {a.evidence ? t('{rule}: {reason} (evidence: {evidence})', { rule: a.rule_id, reason: a.reason, evidence: a.evidence }) : t('{rule}: {reason}', { rule: a.rule_id, reason: a.reason })}
        </Text>
      ))}
      {d.gap_acknowledgements.map((g) => (
        <Text key={`${g.validation_run_id}:${g.gap_id}`} type="supporting" color="secondary" wordBreak="break-word">
          {t('Looked at the {kind}: {note}', { kind: t(KIND_WORD[g.input_kind]).toLowerCase(), note: g.note })}
        </Text>
      ))}
      {d.post_for_ad && <Text type="supporting" color="secondary" wordBreak="break-word">{adWords(d.irb, t)}</Text>}
    </VStack>
  );
}

/** "Post for ad: yes" and the IRB details on file, in one line (API #81). Older APIs leave it out. */
function adWords(irb: ApprovalRead['irb'], t: Tx): string {
  if (!irb) return t('Post for ad: yes. No IRB details given.');
  const parts = [
    irb.reference && t('reference {value}', { value: irb.reference }), irb.board_name && t('board {value}', { value: irb.board_name }),
    irb.approval_date && t('approved {value}', { value: irb.approval_date }), irb.note && t('note: {value}', { value: irb.note }),
  ].filter(Boolean);
  return t('Post for ad: yes. IRB {parts}.', { parts: parts.join(', ') });
}

/**
 * "Post for ad?" (API #81): asked of every approval, No by default. It never blocks the approval
 * and is not part of what was reviewed; with Yes the reviewer may add the IRB approval of the ad.
 * Sent only with Approve.
 */
type ISODate = NonNullable<ComponentProps<typeof DateInput>['value']>;
const tooLong = (value: string, max: number, t: Tx) =>
  value.trim().length > max ? { type: 'error' as const, message: t('Up to {max} characters ({n} now).', { max, n: value.trim().length }) } : undefined;

function AdDetails({ ad, onChange }: { ad: AdAnswer; onChange: (a: AdAnswer) => void }): ReactElement {
  const t = useT();
  const set = (patch: Partial<AdAnswer>) => onChange({ ...ad, ...patch });
  const today = todayUtc();
  const future = ad.postForAd && ad.approvalDate > today;
  return (
    <section aria-label={t('Post for ad')}>
      <Card>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <StackItem size="fill">
            <VStack gap={1}>
              <Heading level={3}>{t('Post for ad?')}</Heading>
              <Text type="body" color="secondary">{t('Recorded with your approval. It does not change what you approve, and it is only sent when you approve.')}</Text>
            </VStack>
          </StackItem>
          <VStack width={200}>
            <SegmentedControl label={t('Post for ad?')} layout="fill" value={ad.postForAd ? 'yes' : 'no'} onChange={(v) => set({ postForAd: v === 'yes' })}>
              <SegmentedControlItem value="no" label={t('No')} />
              <SegmentedControlItem value="yes" label={t('Yes')} />
            </SegmentedControl>
          </VStack>
        </HStack>
        {ad.postForAd && (
          <VStack gap={3}>
            <Text type="body">{t('IRB approval of the ad, if you have it. Every field is optional.')}</Text>
            <Grid columns={{ minWidth: 240 }} gap={3}>
              <TextInput label="IRB reference" labelTooltip="The reference number on the IRB approval letter, if you have one." width="100%" value={ad.reference} onChange={(v) => set({ reference: v })}
                status={tooLong(ad.reference, IRB_LIMITS.reference, t)} />
              <TextInput label="Board name" labelTooltip="The name of the IRB (ethics board) that approved the ad." width="100%" value={ad.boardName} onChange={(v) => set({ boardName: v })}
                status={tooLong(ad.boardName, IRB_LIMITS.boardName, t)} />
              <DateInput label="IRB approval date" labelTooltip="The date the IRB approved the ad. It cannot be after today." width="100%" hasClear max={today as ISODate} value={(ad.approvalDate || undefined) as ISODate | undefined}
                status={future ? { type: 'error', message: t("Can't be after today (UTC).") } : undefined}
                onChange={(v) => set({ approvalDate: v ?? '' })} />
            </Grid>
            <TextArea label="IRB note" labelTooltip="Anything else worth knowing about the IRB approval. Optional." rows={2} width="100%" maxLength={IRB_LIMITS.note} value={ad.note} onChange={(v) => set({ note: v })} />
          </VStack>
        )}
      </Card>
    </section>
  );
}
