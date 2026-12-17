import { useState, type ReactElement, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { PagedRows } from '@/components/ui/PagedRows';
import { Text } from '@/components/ui/Text';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { adRunsApi, type AdControls, type AdRun, type AdRunEvent, type AdRunResults } from '@/api/adRuns';
import { isApiError } from '@/api/errors';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Input } from '@/components/ui/Form';
import { PageHeader } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { PageNotice } from '@/components/ui/PageNotice';
import { useToast } from '@/components/ui/Toast';
import { safeExternalHref } from '@/lib/safeUrl';
import { fmtDateTime } from '@/lib/utils';
import { QueryState, useInDevelopment } from '@/pages/shared/ui';
import { type Tr, actorWord, budgetWords, clickRate, enrolledWords, fmtCents, fmtDecimal, runActions, syncedDays, toCents, unknownNotice, type RunAction } from './adRunRules';
import { ADS_PATH, AdProblem, RunStateBadge, audienceWords } from './parts';
import { useAdControls, useAdRun, useAdRunEvents, useAdRunResults, useAdsMutation } from './useAdRuns';
import { Person } from '@/lib/people';
import { useT } from '@/context/LanguageContext';

/**
 * One ad run (NRC-52): what it is, where it stands on Meta, and the actions the signed-in person may
 * take. Activate, resume and budget approval need a second person; pause never waits.
 */
export default function AdRunPage(): ReactElement {
  const { runId = '' } = useParams();
  const run = useAdRun(runId);
  const controls = useAdControls();
  return (
    <VStack gap={8}>
      <PageHeader crumbs={[{ label: 'Ads', to: ADS_PATH }, { label: 'Ad run' }]} title="Ad run"
        status={run.data ? <HStack gap={1}><RunStateBadge run={run.data} /></HStack> : undefined} />
      <QueryState query={run} what="the ad run">
        {(r) => (
          <QueryState query={controls} what="the ads mode">
            {(c) => <RunBody run={r} controls={c} />}
          </QueryState>
        )}
      </QueryState>
    </VStack>
  );
}

const ACTION_WORDS: Record<Exclude<RunAction, 'requestBudget'>, { label: string; done: string; detail: string }> = {
  activate: { label: 'Activate', done: 'Ad activated', detail: 'It runs on Meta now and starts spending within its budget.' },
  resume: { label: 'Resume', done: 'Ad resumed', detail: 'It runs on Meta again.' },
  pause: { label: 'Pause', done: 'Ad paused', detail: 'It stops spending. Starting it again needs a second person.' },
  retry: { label: 'Retry', done: 'Creation continued', detail: 'Steps already made on Meta were kept.' },
  reconcile: { label: 'Check with Meta', done: 'Checked with Meta', detail: 'The run now shows what Meta reports. Nothing was sent again.' },
  approveBudget: { label: 'Approve budget', done: 'Budget changed', detail: 'Meta uses the new budget now.' },
  rejectBudget: { label: 'Reject budget change', done: 'Budget change dropped', detail: 'The budget stays as it was.' },
};

function RunBody({ run: r, controls }: { run: AdRun; controls: AdControls }): ReactElement {
  const { can } = useAuth();
  const { context, me } = useSession();
  const { toast } = useToast();
  const t = useT();
  const [error, setError] = useState<unknown>(null);
  const [budgetOpen, setBudgetOpen] = useState(false);
  const allowed = runActions(r, controls, { me: me.user_id, can, actsAlone: context.acts_alone });
  const act = useAdsMutation(async (a: Exclude<RunAction, 'requestBudget'>) => {
    switch (a) {
      case 'pause': return adRunsApi.pause(r.ad_run_id);
      case 'reconcile': return adRunsApi.reconcile(r.ad_run_id);
      default: return adRunsApi[a](r.ad_run_id, r.version);
    }
  });
  const run = (a: Exclude<RunAction, 'requestBudget'>) => {
    setError(null);
    act.mutate([a], {
      onSuccess: (next) => toast(t(ACTION_WORDS[a].done), next.state === 'UNKNOWN' ? 'waiting' : 'done',
        next.state === 'UNKNOWN' ? t('Meta did not confirm it. Use Check with Meta in a couple of minutes.') : t(ACTION_WORDS[a].detail)),
      onError: setError,
    });
  };
  const primary: Exclude<RunAction, 'requestBudget'> | undefined = (['activate', 'resume', 'retry', 'reconcile', 'approveBudget'] as const).find((a) => allowed[a]);
  const secondary = (['pause', 'rejectBudget'] as const).filter((a) => allowed[a]);
  const p = r.pending_budget;
  // NRC-63 (API PR #86): hidden in real builds until Vishnu's link checks pass on the matched build.
  const linkAndResults = !useInDevelopment('applyLink');

  return (
    <VStack gap={6}>
      {!!error && <AdProblem error={error} />}
      {/* Where the run stands, as toasts at the bottom-right (PageNotice; in the page on a phone). */}
      {r.state === 'FAILED' && (
        <PageNotice id="ad-run-state" tone="blocked" title={t('Meta refused a step')}>
          {`${r.state_message ?? r.state_code ?? ''} ${t('Retry continues from that step; what Meta already made is kept.')}`.trim()}
        </PageNotice>
      )}
      {r.state === 'UNKNOWN' && (() => {
        // A refused pause (API #96) needs a person: it says what to do, with the API's message as it is.
        const notice = unknownNotice(r, t);
        return <PageNotice id="ad-run-state" tone={notice.tone} title={notice.title}>{notice.text}</PageNotice>;
      })()}
      {r.state === 'PAUSED' && !r.activated_at && !allowed.activate && (
        <PageNotice id="ad-run-second-person" tone="waiting" title={t('Waiting for a second person')}>
          {r.created_by === me.user_id
            ? t('You created this ad, so someone else with approval rights activates it. Nothing spends until then.')
            : t('A person with approval rights, other than who created it, activates it. Nothing spends until then.')}
        </PageNotice>
      )}
      {/* An unconfirmed pause has its own words, which already say the page updates by itself. */}
      {r.pending_operation && r.state_code !== 'PAUSE_UNCONFIRMED' && (
        <PageNotice id="ad-run-in-flight" tone="waiting" title={t('A change is being sent to Meta')}>
          {t('This page checks again by itself. Until Meta settles it, only Pause is offered.')}
        </PageNotice>
      )}
      {p && (
        <PageNotice id="ad-run-budget" tone="waiting" title={t('Budget change to {budget} waiting for approval', { budget: budgetWords(r.budget_type, p.budget_amount, r.currency, t) })}>
          {t('Asked by')} <Person id={p.requested_by} /> {t('on {date}', { date: fmtDateTime(p.requested_at) })}. {t('Someone other than who asked approves it; until then the budget stays {budget}.', { budget: budgetWords(r.budget_type, r.budget_amount, r.currency, t) })}
        </PageNotice>
      )}
      {(primary || secondary.length > 0 || allowed.requestBudget) && (
        <HStack gap={2} wrap="wrap" data-tour="ads-run-actions">
          {primary && <Button variant="primary" loading={act.isPending && act.variables?.[0] === primary} onClick={() => run(primary)}>{ACTION_WORDS[primary].label}</Button>}
          {secondary.map((a) => (
            <Button key={a} variant={a === 'pause' ? 'danger-outline' : 'secondary'} icon={a === 'pause' ? 'stop' : undefined}
              loading={act.isPending && act.variables?.[0] === a} onClick={() => run(a)}>{ACTION_WORDS[a].label}</Button>
          ))}
          {allowed.requestBudget && <Button variant="secondary" onClick={() => setBudgetOpen(true)}>Change budget</Button>}
        </HStack>
      )}

      <Card aria-label={t('The ad')}>
        <CardHead title="The ad" icon="mega" />
        <CardBody>
          <MetadataList aria-label={t('Ad run details')}>
            <MetadataListItem label={t('Post')}><Link href={`/marketing/publications/item/${encodeURIComponent(r.publication_id)}`}>{t('Open the publication')}</Link></MetadataListItem>
            <MetadataListItem label={t('Audience')}>{audienceWords(r.audience, t)}</MetadataListItem>
            <MetadataListItem label={t('Budget')}>{budgetWords(r.budget_type, r.budget_amount, r.currency, t)}</MetadataListItem>
            <MetadataListItem label={t('Dates')}>{t('{start} to {end}', { start: fmtDateTime(r.start_at), end: fmtDateTime(r.end_at) })}</MetadataListItem>
            {linkAndResults && <MetadataListItem label={t('Sends people to')}><ApplyLink url={r.apply_url} /></MetadataListItem>}
            {linkAndResults && r.campaign_code && <MetadataListItem label={t('Campaign code')}>{r.campaign_code}</MetadataListItem>}
            <MetadataListItem label={t('Created')}>{byPerson(t, fmtDateTime(r.created_at), <Person id={r.created_by} />)}</MetadataListItem>
            {r.activated_at && <MetadataListItem label={t('Activated')}>{byPerson(t, fmtDateTime(r.activated_at), r.activated_by ? <Person id={r.activated_by} /> : t('System'))}</MetadataListItem>}
            {r.paused_at && <MetadataListItem label={t('Paused')}>{byPerson(t, fmtDateTime(r.paused_at), r.paused_by ? <Person id={r.paused_by} /> : actorWord(null, t))}</MetadataListItem>}
            <MetadataListItem label={t('Meta campaign')}>{r.meta.campaign_id ?? t('Not made yet')}</MetadataListItem>
            <MetadataListItem label={t('Meta ad')}>{r.meta.ad_id ?? t('Not made yet')}</MetadataListItem>
            <MetadataListItem label={t('Reference')}>{r.ad_run_id}</MetadataListItem>
          </MetadataList>
        </CardBody>
      </Card>

      {linkAndResults && <Results runId={r.ad_run_id} />}
      <History runId={r.ad_run_id} currency={r.currency} />
      {budgetOpen && <BudgetDialog run={r} onClose={() => setBudgetOpen(false)} />}
    </VStack>
  );
}

/** "{date} by {person}": the person is a name or a link, so the sentence is cut at the {name} place. */
function byPerson(t: ReturnType<typeof useT>, date: string, who: ReactNode): ReactElement {
  const [before, after = ''] = t('{date} by {name}', { date, name: '\u0001' }).split('\u0001');
  return <>{before}{who}{after}</>;
}

/** The apply page the ad links to (NRC-63), or what the ad does without one. */
function ApplyLink({ url }: { url: string | null }): ReactElement {
  const t = useT();
  const href = url ? safeExternalHref(url) : null;
  if (!url) return <>{t('No link: the ad promotes the post for engagement')}</>;
  return href ? <Link href={href} target="_blank" rel="noopener noreferrer">{url}</Link> : <>{url}</>;
}

/**
 * What the ad brought in (NRC-63, API PR #86), from Meta's figures as last synced (about every hour).
 * Leads come from NRC's apply form by campaign code; until it passes the code through they are not
 * known here. An API before #86 answers 404, so the card says the results are not available yet.
 */
function Results({ runId }: { runId: string }): ReactElement {
  const t = useT();
  const results = useAdRunResults(runId);
  const missing = results.isError && isApiError(results.error) && results.error.status === 404;
  return (
    <Card aria-label={t('Results')}>
      <CardHead title="Results" icon="chart" />
      <CardBody>
        {missing
          ? <Text type="body" color="secondary">{t('Results are not available here yet.')}</Text>
          : <QueryState query={results} what="the results">{(x) => <ResultFigures r={x} />}</QueryState>}
      </CardBody>
    </Card>
  );
}

function ResultFigures({ r }: { r: AdRunResults }): ReactElement {
  const t = useT();
  if (r.days_synced === 0) {
    return <Text type="body" color="secondary">{t("No figures yet. Meta's numbers are read about every hour once the ad runs.")}</Text>;
  }
  return (
    <MetadataList aria-label={t('Ad results')}>
      <MetadataListItem label={t('Spend')}>{fmtDecimal(r.spend, r.currency)}</MetadataListItem>
      <MetadataListItem label={t('Impressions')}><Text type="body" hasTabularNumbers>{r.impressions.toLocaleString('en-US')}</Text></MetadataListItem>
      <MetadataListItem label={t('Clicks')}><Text type="body" hasTabularNumbers>{t('{clicks} · {rate} of impressions', { clicks: r.clicks.toLocaleString('en-US'), rate: clickRate(r.clicks, r.impressions) })}</Text></MetadataListItem>
      <MetadataListItem label={t('Leads')}>{r.leads != null ? r.leads.toLocaleString('en-US') : t("Not known yet: NRC's apply form reports them by campaign code")}</MetadataListItem>
      <MetadataListItem label={t('Enrolled')}>{enrolledWords(r.recruitment, t)}</MetadataListItem>
      <MetadataListItem label={t('Days counted')}>{r.days_synced}{syncedDays(r.first_day, r.last_day, t) ? ` · ${syncedDays(r.first_day, r.last_day, t)}` : ''}</MetadataListItem>
      <MetadataListItem label={t('Last updated')}>{r.last_synced_at ? fmtDateTime(r.last_synced_at) : t('Not synced yet')}</MetadataListItem>
    </MetadataList>
  );
}

const EVENT_WORD: Record<string, string> = {
  CREATE_REQUESTED: 'Asked to create the ad', META_OBJECT_CREATED: 'Made a part of the ad on Meta', CREATED_PAUSED: 'Created, paused',
  META_REFUSED: 'Meta refused a step', OUTCOME_UNKNOWN: 'Meta\'s answer was lost', RECONCILED: 'Checked with Meta', ACTIVATED: 'Activated',
  PAUSED: 'Paused', BUDGET_CHANGE_REQUESTED: 'Asked for a budget change', BUDGET_CHANGE_REJECTED: 'Budget change rejected',
  BUDGET_CHANGED: 'Budget changed', EMERGENCY_STOP: 'Emergency stop', EMERGENCY_STOP_LIFTED: 'Emergency stop lifted',
  STUDY_AD_SETTINGS_CHANGED: 'Study ad settings changed',
};

function History({ runId, currency }: { runId: string; currency: string }): ReactElement {
  const t = useT();
  const events = useAdRunEvents(runId);
  const columns: TableColumn<AdRunEvent & { key: string }>[] = [
    { key: 'occurred_at', header: t('When'), width: pixel(170), renderCell: (e) => <Text type="body" hasTabularNumbers>{fmtDateTime(e.occurred_at)}</Text> },
    { key: 'action', header: t('What'), width: proportional(2, { minWidth: 200 }), renderCell: (e) => <Text type="body">{EVENT_WORD[e.action] ? t(EVENT_WORD[e.action]) : e.action}{detailWords(e, currency, t)}</Text> },
    { key: 'actor', header: t('Who'), width: proportional(1, { minWidth: 160 }), renderCell: (e) => <Text type="body" wordBreak="break-word">{e.actor ? <Person id={e.actor} /> : actorWord(null, t)}</Text> },
  ];
  return (
    <Card aria-label={t('History')}>
      <CardHead title="History" icon="clock" />
      <CardBody>
        <QueryState query={events} what="the history">
          {(list) => <PagedRows rows={list.items.map((e, i) => ({ ...e, key: `${i}` }))} what="entries" size={10}>{(shown) => <Table data={shown} columns={columns} idKey="key" density="balanced" dividers="rows" />}</PagedRows>}
        </QueryState>
      </CardBody>
    </Card>
  );
}

function detailWords(e: AdRunEvent, currency: string, t: Tr): string {
  const d = (e.details ?? {}) as { budget_amount?: number; reason?: string };
  if (typeof d.budget_amount === 'number' && e.action.startsWith('BUDGET')) return `: ${fmtCents(d.budget_amount, currency)}`;
  if (e.action === 'PAUSED' && d.reason === 'RECRUITMENT_ENDED') return `: ${t('the study stopped recruiting')}`;
  return '';
}

function BudgetDialog({ run: r, onClose }: { run: AdRun; onClose: () => void }): ReactElement {
  const { toast } = useToast();
  const t = useT();
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<unknown>(null);
  const ask = useAdsMutation(adRunsApi.requestBudget);
  const cents = toCents(typed);
  const submit = () => {
    if (cents == null) return;
    setError(null);
    ask.mutate([r.ad_run_id, r.version, cents], {
      onSuccess: () => { toast(t('Budget change asked for'), 'done', t('A second person approves it before Meta uses it.')); onClose(); },
      onError: setError,
    });
  };
  return (
    <Modal open onClose={onClose} title="Change the budget" icon="sliders"
      subtitle={t("Now {budget}. The new budget waits for a second person, and is checked again against the study's monthly cap.", { budget: budgetWords(r.budget_type, r.budget_amount, r.currency, t) })}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={ask.isPending} disabled={cents == null || cents === r.budget_amount} onClick={submit}>Ask for approval</Button>
      </>}>
      <VStack gap={3}>
        <Input label={t(r.budget_type === 'DAILY' ? 'New budget a day ({currency})' : 'New total budget ({currency})', { currency: r.currency })} required value={typed}
          placeholder="0.00" onChange={(e) => setTyped(e.target.value)}
          info={t("The new budget for this ad, in {currency}. It waits for a second person and is checked against the study's monthly ad cap.", { currency: r.currency })}
          error={typed.trim() && cents == null ? 'Enter an amount like 25 or 25.50.' : undefined} />
        {!!error && <AdProblem error={error} />}
      </VStack>
    </Modal>
  );
}
