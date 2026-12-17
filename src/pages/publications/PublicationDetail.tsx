import { plainReason } from './pubList';
import { Person } from '@/lib/people';
import { PagedRows } from '@/components/ui/PagedRows';
import { PlatformLink, PlatformName, platformName } from '@/components/ui/PlatformLogo';
import { reviewHref } from '@/pages/approvals/queueList';
import { useRef, useState, type ComponentProps, type ReactElement } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTimeInput, RadioList, RadioListItem, TextInput } from '@/components/ui/fields';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Heading, Text } from '@/components/ui/Text';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { isApiError } from '@/api/errors';
import { newPublicationKey, publicationsApi, type PublicationAttemptRead, type PublicationRead } from '@/api/publications';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Alert, EmptyState, PageHeader } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { Selector } from '@/components/ui/Selector';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/context/LanguageContext';
import { fmtDateTime } from '@/lib/utils';
import NoPermission from '@/pages/NoPermission';
import { runAsAdHref } from '@/pages/ads/parts';
import { QueryState } from '@/pages/shared/ui';
import { PublicationBadge, ProblemText, PublishingControls } from './publishParts';
import {
  TIMEZONES, actionsFor, publicationName, shortId, buildReschedule, defaultZone, publicationBlocked, publicationStatus, publishProblem, reconcileProblem, scheduleProblem, translateMessage, type When,
} from './publishRules';
import type { Tx } from '@/pages/create/tx';

/** A local date and time, as the Astryx date-time field reads and writes it. */
type ISODateTimeString = NonNullable<ComponentProps<typeof DateTimeInput>['value']>;

/**
 * One publication and its attempts (NRC-14, NRC-49): where it stands, why it was blocked or
 * failed, and what a person can do next. Retry is for FAILED and BLOCKED; a post whose outcome is
 * UNKNOWN may already be live, so it is reconciled, never sent again. Cancel and reschedule are
 * for posts that have not been sent. The backend decides again on every action.
 */
export default function PublicationDetail(): ReactElement {
  const { can } = useAuth();
  if (!can('publication:manage')) return <NoPermission section="Publications" />;
  return <Detail />;
}

/** States still moving: the page asks again until it settles. */
const MOVING = ['QUEUED', 'VALIDATING', 'SUBMITTING', 'PROCESSING'];

const wall = (p: Pick<PublicationRead, 'publish_now' | 'scheduled_local_time' | 'timezone' | 'dispatch_at'>, t: Tx): string =>
  p.publish_now
    ? t('As soon as possible (due {when})', { when: fmtDateTime(p.dispatch_at) })
    : t('{time} ({zone}), which is {when} on this device', { time: `${p.scheduled_local_time?.replace('T', ' ').slice(0, 16)}`, zone: `${p.timezone}`, when: fmtDateTime(p.dispatch_at) });

type Dialog = null | 'reschedule' | 'cancel' | 'reconcile';

function Detail(): ReactElement {
  const t = useT();
  const { publicationId = '' } = useParams();
  const { can } = useAuth();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const client = useQueryClient();
  const { toast } = useToast();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [problem, setProblem] = useState<{ message: string; reference?: string } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const keys = useRef<Record<string, string>>({});

  const key = ['publish', tenant, 'publication', publicationId];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => publicationsApi.get(publicationId, signal),
    refetchInterval: (q) => (q.state.data && MOVING.includes(q.state.data.state) ? 3000 : q.state.data?.state === 'SCHEDULED' ? 30_000 : false),
  });
  const reload = () => client.invalidateQueries({ queryKey: key });
  const p = query.data;

  if (!p) {
    const gone = query.isError && isApiError(query.error) && query.error.kind === 'not_found';
    return (
      <VStack gap={8}>
        <PageHeader title="Publication" crumbs={[{ label: 'Scheduled and published', to: '/marketing/publications' }, { label: shortId(publicationId), mono: true }]} />
        {gone
          ? <EmptyState icon="search" title="Publication not found" description="It does not exist, or it is not available to you in this organisation." />
          : <QueryState query={query} what="the publication">{() => null}</QueryState>}
      </VStack>
    );
  }

  const act = actionsFor(p);
  // Meta ads (NRC-52): a post live on a Facebook Page can run as an ad. The Ads page checks the rest.
  // Not a text post (API #95): whether Meta ads take one is not confirmed yet, so it is not offered.
  const runAsAdButton = can('publication:manage') && p.state === 'PUBLISHED' && p.channel === 'facebook' && p.content_type !== 'text'
    ? <Button variant="secondary" icon="mega" href={runAsAdHref(p.publication_id)} tip="Use this Facebook post as a Meta ad. You set the audience and budget; it starts paused until a second person activates it.">Run as ad</Button>
    : null;
  const blocked = publicationBlocked(p);
  const status = publicationStatus(p);
  // One key per action; the same key if the same action is tried again after a failure.
  const keyFor = (action: string): string => (keys.current[action] ??= newPublicationKey());
  const done = (action: string) => { delete keys.current[action]; };

  /** Runs one action, shows what the API said, and loads the publication again when it changed under us. */
  const run = async (action: string, call: (k: string) => Promise<PublicationRead>, said: string, body?: string): Promise<boolean> => {
    setProblem(null);
    try {
      await call(keyFor(action));
      done(action);
      await reload();
      toast(said, 'done', body);
      return true;
    } catch (e) {
      const pr = action === 'reconcile' ? { ...publishProblem(e), message: reconcileProblem(e) } : publishProblem(e);
      setProblem({ message: pr.message, reference: pr.reference });
      if (pr.reload) { done(action); await reload(); }
      if (isApiError(e) && e.status < 500 && e.status !== 0 && e.status !== 429) done(action);
      return false;
    }
  };

  const doRetry = async () => {
    setProblem(null);
    setRetrying(true);
    try {
      await publicationsApi.retry(p.publication_id, p.version, keyFor('retry'));
      done('retry');
      await reload();
      toast('Retry queued', 'done', 'The approval is checked again before anything is sent.');
    } catch (e) {
      const pr = publishProblem(e);
      setProblem({ message: pr.message, reference: pr.reference });
      if (isApiError(e) && e.status < 500 && e.status !== 0 && e.status !== 429) done('retry');
      if (pr.reload || pr.expired) await reload();
    } finally {
      setRetrying(false);
    }
  };

  // The one main action of the view is the one the state calls for.
  const retryButton = act.retry && (
    <Button variant="primary" icon="refresh" loading={retrying} onClick={() => void doRetry()}>Retry</Button>
  );
  const reconcileButton = act.reconcile && <Button variant="primary" icon="search" onClick={() => { setProblem(null); setDialog('reconcile'); }}>Reconcile</Button>;
  const rescheduleButton = act.reschedule && (
    <Button variant={retryButton || reconcileButton ? 'secondary' : 'primary'} icon="cal" onClick={() => { setProblem(null); setDialog('reschedule'); }}>Reschedule</Button>
  );
  const cancelButton = act.cancel && <Button variant="danger-outline" onClick={() => { setProblem(null); setDialog('cancel'); }}>Cancel publication</Button>;

  return (
    <VStack gap={6}>
      <PageHeader title="Publication" crumbs={[{ label: 'Scheduled and published', to: '/marketing/publications' }, { label: publicationName(p, t) }]}
        badge={<PublicationBadge p={p} />}
        description={t('Version {n} of the post, sent to one Facebook Page.', { n: p.creative_version })}
        actions={<>{retryButton}{reconcileButton}{rescheduleButton}{cancelButton}{runAsAdButton}</>} />

      <PublishingControls />

      {problem && !dialog && <Alert tone="blocked" title="That did not work"><ProblemText {...problem} /></Alert>}

      {blocked && (
        <Alert tone="blocked" title="Blocked" action={can('approval:decide') ? <Button size="sm" variant="secondary" href={reviewHref(p.creative_id)}>Open the review page</Button> : undefined}>
          {translateMessage(t, blocked)}
        </Alert>
      )}
      {p.state === 'FAILED' && (
        <Alert tone="blocked" title="Failed">{p.state_message ?? t('Meta did not take the post.')} {t('You can retry it.')}</Alert>
      )}
      {p.state === 'UNKNOWN' && (
        <Alert tone="waiting" title="Outcome unknown">
          {`${t('{message} The post may already be on the Page, so it is not sent again. Check the Page, then reconcile it.', { message: p.state_message ?? t('There was no answer from Meta.') })}${p.residual_risk ? ` ${p.residual_risk}` : ''}`}
        </Alert>
      )}
      {p.simulated && (
        <Alert tone="waiting" title="Simulated">
          {p.state_message ?? 'Nothing was posted to Facebook. The post id and link are not real.'}
        </Alert>
      )}
      {p.state_code === 'PUBLISHING_PAUSED' && (
        <Alert tone="waiting" title="Waiting">{p.state_message ?? 'Publishing is paused. It is sent when publishing resumes.'}</Alert>
      )}
      {p.state === 'PUBLISHED' && !p.simulated && p.residual_risk && <Text type="supporting" color="secondary">{p.residual_risk}</Text>}

      <Grid columns={{ minWidth: 340, repeat: 'fit' }} gap={6}>
        <section aria-label={t('Publication details')}><Card>
          <Heading level={3}>{t('Details')}</Heading>
          <MetadataList>
            <MetadataListItem label={t('Status')}>{t(status.word)}</MetadataListItem>
            <MetadataListItem label={t('Post')}><Link href={can('approval:decide') ? reviewHref(p.creative_id) : `/marketing/publications/publish/${encodeURIComponent(p.creative_id)}`}>{t('Version {n}', { n: p.creative_version })}</Link></MetadataListItem>
            <MetadataListItem label={t('Channel')}><PlatformName platform={p.channel} /></MetadataListItem>
            <MetadataListItem label={t('Kind of post')}>{p.content_type === 'image' ? t('Image post') : p.content_type === 'text' ? t('Text post') : p.content_type}</MetadataListItem>
            <MetadataListItem label={t('When')}>{wall(p, t)}</MetadataListItem>
            <MetadataListItem label={t('Made')}>{fmtDateTime(p.created_at)} {t('by')} <Person id={p.created_by} /></MetadataListItem>
            {p.published_at && <MetadataListItem label={t('Published')}>{fmtDateTime(p.published_at)}</MetadataListItem>}
            {p.cancelled_at && <MetadataListItem label={t('Cancelled')}>{fmtDateTime(p.cancelled_at)}</MetadataListItem>}
            {p.unknown_since && <MetadataListItem label={t('Unknown since')}>{fmtDateTime(p.unknown_since)}</MetadataListItem>}
            {p.state_code && <MetadataListItem label={t('Reason code')}>{p.state_code}</MetadataListItem>}
            {p.provider_post_id && <MetadataListItem label={t('Meta post id')}>{p.provider_post_id}</MetadataListItem>}
            <MetadataListItem label={t('Version')}>{String(p.version)}</MetadataListItem>
          </MetadataList>
          {p.permalink_url && !p.simulated && <PlatformLink platform={p.channel} href={p.permalink_url}>{t('Open the post on {platform}', { platform: platformName(p.channel) })}</PlatformLink>}
          {p.permalink_url && p.simulated && <Text type="supporting" color="secondary">{t('The link of a simulated post goes nowhere, so it is not offered.')}</Text>}
        </Card></section>

        <section aria-label={t('Attempts')}>
          <Card>
            <Heading level={3}>{t('Attempts')}</Heading>
            <PagedRows rows={[...p.attempts].sort((a, b) => b.number - a.number)} what="attempts">{(shown) => shown.map((a) => <Attempt key={a.attempt_id} a={a} />)}</PagedRows>
          </Card>
        </section>
      </Grid>

      {dialog === 'reschedule' && (
        <RescheduleDialog p={p} problem={problem} onClose={() => setDialog(null)}
          onSubmit={async (w) => {
            const ok = await run('reschedule', (k) => publicationsApi.reschedule(p.publication_id, p.version, buildReschedule(w), k), 'Publication rescheduled');
            if (ok) setDialog(null);
          }} />
      )}
      {dialog === 'cancel' && (
        <Modal open onClose={() => setDialog(null)} title="Cancel this publication?" size="md"
          footer={(
            <>
              <Button variant="ghost" onClick={() => setDialog(null)}>Keep it</Button>
              <Button variant="danger" onClick={() => { void run('cancel', (k) => publicationsApi.cancel(p.publication_id, p.version, k), 'Publication cancelled', 'Nothing was sent to Meta.').then((ok) => { if (ok) setDialog(null); }); }}>Cancel publication</Button>
            </>
          )}>
          <VStack gap={3}>
            <Text type="body">{t('It will not be sent. The approval stays as it is, so the post can be published again later.')}</Text>
            {problem && <Alert tone="blocked" title="It was not cancelled"><ProblemText {...problem} /></Alert>}
          </VStack>
        </Modal>
      )}
      {dialog === 'reconcile' && (
        <ReconcileDialog p={p} problem={problem} onClose={() => setDialog(null)}
          onSubmit={async (body) => {
            const ok = await run('reconcile', (k) => publicationsApi.reconcile(p.publication_id, body, k), 'Outcome recorded');
            if (ok) setDialog(null);
          }} />
      )}
    </VStack>
  );
}

/** One try at sending: when, what happened, and who settled it when a person did. */
function Attempt({ a }: { a: PublicationAttemptRead }): ReactElement {
  const t = useT();
  const s = publicationStatus({ state: a.state, state_code: null, simulated: a.simulated });
  return (
    <VStack gap={1}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Text type="body" weight="semibold">{t('Attempt {n}', { n: a.number })}</Text>
        <Badge variant={s.tone}>{t(s.word)}</Badge>
        <Text type="supporting" color="secondary">{t(a.trigger === 'retry' ? 'Started by a retry' : 'First attempt')}</Text>
      </HStack>
      <Text type="supporting" color="secondary">
        {[t('Due {when}', { when: fmtDateTime(a.due_at) }), a.submitted_at && t('sent {when}', { when: fmtDateTime(a.submitted_at) }), a.finished_at && t('finished {when}', { when: fmtDateTime(a.finished_at) })].filter(Boolean).join(' · ')}
      </Text>
      {a.failure_message && <Text type="body" wordBreak="break-word">{`${plainReason(a.failure_message)}${a.failure_code ? ` (${a.failure_code})` : ''}`}</Text>}
      {a.simulated && <Text type="supporting" color="secondary">{t('Sent to the simulator, not to Facebook.')}</Text>}
      {a.provider_trace_id && !a.simulated && <Text type="supporting" color="secondary">{t('Meta trace {id}', { id: a.provider_trace_id })}</Text>}
      {a.outcome_source === 'operator' && (
        <Text type="supporting" color="secondary" wordBreak="break-word">{a.resolution_note
          ? t('Settled by {who}: {note}', { who: a.resolved_by ?? t('a person'), note: a.resolution_note })
          : t('Settled by {who}', { who: a.resolved_by ?? t('a person') })}</Text>
      )}
    </VStack>
  );
}

function RescheduleDialog({ p, problem, onClose, onSubmit }: {
  p: PublicationRead; problem: { message: string; reference?: string } | null; onClose: () => void; onSubmit: (w: When) => Promise<void>;
}): ReactElement {
  const t = useT();
  const [when, setWhen] = useState<'now' | 'later'>(p.publish_now ? 'now' : 'later');
  const [localTime, setLocalTime] = useState(p.scheduled_local_time?.slice(0, 16) ?? '');
  const [timezone, setTimezone] = useState(p.timezone ?? defaultZone());
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState<string | null>(null);
  const submit = async () => {
    const w: When = when === 'now' ? { when: 'now' } : { when: 'later', localTime, timezone };
    const issue = scheduleProblem(w);
    setBad(issue ? t(issue) : null);
    if (issue) return;
    setBusy(true);
    await onSubmit(w);
    setBusy(false);
  };
  return (
    <Modal open onClose={onClose} title="Reschedule" size="md"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Keep the time</Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>Move the post</Button>
        </>
      )}>
      <VStack gap={4}>
        <RadioList label="Send" plain value={when} onChange={(v) => { setWhen(v as 'now' | 'later'); setBad(null); }} orientation="horizontal">
          <RadioListItem value="now" label="Now" />
          <RadioListItem value="later" label="At a set time" />
        </RadioList>
        {when === 'later' && (
          <Grid columns={{ minWidth: 200 }} gap={4}>
            <DateTimeInput label="New date and time" isRequired value={localTime as ISODateTimeString}
              status={bad ? { type: 'error', message: bad } : undefined} onChange={(v) => { setLocalTime(v ?? ''); setBad(null); }}
              labelTooltip="The new time to send the post, on the clock of the time zone you choose." />
            <Selector label="Time zone" labelTooltip="The time zone the date and time above are in. Daylight-saving changes are handled for you." value={timezone} onChange={(v) => v && setTimezone(v)} options={TIMEZONES} width="100%" hasSearch />
          </Grid>
        )}
        {problem && <Alert tone="blocked" title="It was not moved"><ProblemText {...problem} /></Alert>}
      </VStack>
    </Modal>
  );
}

const HOW = {
  lookup: 'Look it up again with the Meta ids on record',
  confirmed_published: 'I found the post on the Page',
  confirmed_not_published: 'I checked the Page and the post is not there',
} as const;

function ReconcileDialog({ p, problem, onClose, onSubmit }: {
  p: PublicationRead; problem: { message: string; reference?: string } | null; onClose: () => void;
  onSubmit: (body: { resolution: keyof typeof HOW; provider_post_id: string | null; note: string | null }) => Promise<void>;
}): ReactElement {
  const t = useT();
  const [how, setHow] = useState<keyof typeof HOW>('lookup');
  const [postId, setPostId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState<{ postId?: string; note?: string }>({});
  const person = how !== 'lookup';
  const submit = async () => {
    const issues = {
      postId: how === 'confirmed_published' && !/^[0-9]{1,64}(_[0-9]{1,64})?$/.test(postId.trim()) ? t('Give the post id from the Page: digits, or digits_digits.') : undefined,
      note: person && (note.trim().length < 10 || note.trim().length > 500) ? t('Say what you checked, in 10 to 500 characters.') : undefined,
    };
    setBad(issues);
    if (issues.postId || issues.note) return;
    setBusy(true);
    await onSubmit({ resolution: how, provider_post_id: how === 'confirmed_published' ? postId.trim() : null, note: person ? note.trim() : null });
    setBusy(false);
  };
  return (
    <Modal open onClose={onClose} title="Reconcile an unknown outcome" size="lg"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>Record outcome</Button>
        </>
      )}>
      <VStack gap={4}>
        <Text type="body">
          {t(p.provider_post_id ? 'Meta may already show this post. Settle it here; it is never sent again by itself.' : 'Meta may already show this post, and no Meta id is on record. Settle it here; it is never sent again by itself.')}
        </Text>
        <RadioList label="How was the outcome found?" labelTooltip="Say how you found out whether the post went out on the Page." value={how} onChange={(v) => { setHow(v as keyof typeof HOW); setBad({}); }}>
          {(Object.keys(HOW) as (keyof typeof HOW)[]).map((k) => <RadioListItem key={k} value={k} label={t(HOW[k])} />)}
        </RadioList>
        {how === 'confirmed_published' && (
          <TextInput label="Post id on the Page" isRequired value={postId} width="100%" labelTooltip="The id of the post on the Facebook Page. It is checked with Meta before it counts."
            status={bad.postId ? { type: 'error', message: bad.postId } : undefined} onChange={(v) => { setPostId(v); setBad((x) => ({ ...x, postId: undefined })); }} />
        )}
        {person && (
          <TextInput label="What you checked" isRequired value={note} width="100%" labelTooltip="What you looked at to find the outcome. It is kept with the attempt, with your name."
            status={bad.note ? { type: 'error', message: bad.note } : undefined} onChange={(v) => { setNote(v); setBad((x) => ({ ...x, note: undefined })); }} />
        )}
        {how === 'confirmed_not_published' && <Text type="supporting" color="secondary">{t('The attempt ends as failed, and the post can then be retried.')}</Text>}
        {problem && <Alert tone="blocked" title="The outcome was not recorded"><ProblemText {...problem} /></Alert>}
      </VStack>
    </Modal>
  );
}
