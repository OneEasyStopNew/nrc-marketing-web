import { useState, type ReactElement } from 'react';
import { useParams } from 'react-router-dom';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Text } from '@astryxdesign/core/Text';
import { useAuth } from '@/auth/AuthProvider';
import { adsApi, fmtCount, fmtMoney, type CampaignDetail, type ChangeKind } from '@/api/ads';
import { isApiError } from '@/api/errors';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Input, Textarea } from '@/components/ui/Form';
import { Alert, PageHeader, Seg } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { useToast } from '@/components/ui/Toast';
import { fmtDateTime } from '@/lib/utils';
import { QueryState, StatCard } from '@/pages/shared/ui';
import {
  ADS_PATH, CHANGE_LABEL, CampaignStatusBadge, LANGUAGE_LABEL, NextReleaseNote, audienceText, budgetText, changeText, freshnessText,
} from './parts';
import { useAdAccount, useAdsMutation, useCampaign } from './useAds';

/** One campaign: results, the change waiting for a second person, what can be asked next, and its history. */
export default function CampaignPage(): ReactElement {
  const { campaignId = '' } = useParams();
  const q = useCampaign(campaignId);
  return (
    <VStack gap={8}>
      <QueryState query={q} what="this campaign">
        {(c) => <Campaign c={c} />}
      </QueryState>
    </VStack>
  );
}

function Campaign({ c }: { c: CampaignDetail }) {
  const money = (v: string) => fmtMoney(v, c.currency);
  return (
    <VStack gap={6}>
      <PageHeader crumbs={[{ label: 'Ads', to: ADS_PATH }, { label: c.campaign_id, mono: true }]} title={c.name}
        badge={<CampaignStatusBadge value={c.status} />}
        description={c.status_reason ?? `${c.study_title} · created by ${c.created_by} on ${fmtDateTime(c.created_at)}`} />
      <NextReleaseNote />

      {c.pending_change && <PendingChangeCard c={c} />}

      <VStack gap={3}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Text type="label">Results</Text>
          <Text type="supporting" color="secondary">{freshnessText(c.results.freshness, c.results.last_synced_at)}</Text>
        </HStack>
        {c.results.freshness === 'STALE' && (
          <Alert tone="waiting" title="These figures are out of date">The last sync with Meta is old. Real spend may be higher than shown.</Alert>
        )}
        {c.results.pacing_alert && (
          <Alert tone="waiting" title="Spending ahead of budget">Spend is running faster than the budget for the days passed. Consider asking to pause or lower the budget.</Alert>
        )}
        <Grid columns={{ minWidth: 180 }} gap={4}>
          <StatCard label="Spend" value={money(c.results.spend)} note={budgetText(c.budget, c.currency)} />
          <StatCard label="Impressions" value={fmtCount(c.results.impressions)} note="Times the ad was shown." />
          <StatCard label="Clicks" value={fmtCount(c.results.clicks)} />
          <StatCard label={c.results.result_label} value={fmtCount(c.results.results)} note="What Meta counts as a result." />
          {c.monthly_cap && <StatCard label="Study monthly cap" value={`${money(c.monthly_cap.used)} used`} note={`Of ${money(c.monthly_cap.cap)} this month, across this study's campaigns.`} />}
        </Grid>
        <Text type="supporting" color="secondary">Cost per enrolled participant arrives after 15 December.</Text>
      </VStack>

      <ChangesCard c={c} />

      <Card>
        <CardHead title="Details" icon="doc" />
        <CardBody>
          <MetadataList aria-label="Campaign details">
            <MetadataListItem label="Audience">{audienceText(c)}</MetadataListItem>
            <MetadataListItem label="Budget">{budgetText(c.budget, c.currency)}</MetadataListItem>
            <MetadataListItem label="Dates">{c.start_date}{c.end_date ? ` to ${c.end_date}` : ', no end date'}</MetadataListItem>
            <MetadataListItem label="Study">{c.study_title}</MetadataListItem>
            <MetadataListItem label="IRB number">{c.irb_number ?? 'Missing'}</MetadataListItem>
            <MetadataListItem label="Ad text language">{LANGUAGE_LABEL[c.audience.language]}</MetadataListItem>
            <MetadataListItem label="From post">
              {c.source_post.creative_id} · version {c.source_post.creative_version} on {c.source_post.page_name}
            </MetadataListItem>
          </MetadataList>
          <VStack gap={1}>
            <Text type="label">Ad text (the published post)</Text>
            <Text type="body" wordBreak="break-word">{c.source_post.caption}</Text>
            {c.source_post.permalink && <Link href={c.source_post.permalink} target="_blank">Open the post on Facebook</Link>}
          </VStack>
        </CardBody>
      </Card>

      <Card>
        <CardHead title="History" icon="clock" />
        <CardBody>
          <VStack gap={3}>
            {c.audit.length === 0 && <Text type="body" color="secondary">Nothing recorded yet.</Text>}
            {c.audit.map((a, i) => (
              <VStack key={`${a.at}-${i}`} gap={0.5}>
                <Text type="body" wordBreak="break-word">{a.actor}: {a.action}</Text>
                <Text type="supporting" color="secondary" hasTabularNumbers>{fmtDateTime(a.at)}</Text>
              </VStack>
            ))}
          </VStack>
        </CardBody>
      </Card>
    </VStack>
  );
}

/* ---------- Second-person approval (NRC-52) ---------- */

function PendingChangeCard({ c }: { c: CampaignDetail }) {
  const { can } = useAuth();
  const { toast } = useToast();
  const p = c.pending_change!;
  const decide = useAdsMutation(adsApi.decide);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const run = (decision: 'approve' | 'reject') => decide.mutate([c.campaign_id, p.change_id, decision, note.trim() || undefined], {
    onSuccess: () => {
      toast(decision === 'approve' ? `${CHANGE_LABEL[p.kind]}: approved` : `${CHANGE_LABEL[p.kind]}: rejected`, 'done',
        decision === 'approve' ? 'The change is sent to Meta.' : 'Nothing changed in Meta.');
      setRejecting(false);
    },
    onError: (e) => toast('The decision was not saved', 'blocked', isApiError(e) ? e.message : 'Try again in a moment.'),
  });

  const canDecide = can('approval:decide') && !p.is_own;
  return (
    <Alert tone="waiting" title={`Waiting for a second person: ${changeText(p.kind, p.new_budget, c.currency)}`}
      action={canDecide ? (
        <HStack gap={2} wrap="wrap">
          <Button size="sm" variant="secondary" onClick={() => setRejecting(true)}>Reject</Button>
          <Button size="sm" variant="primary" icon="check" loading={decide.isPending && !rejecting} onClick={() => run('approve')}>Approve</Button>
        </HStack>
      ) : undefined}>
      {p.requested_by} asked on {fmtDateTime(p.requested_at)}.{p.note ? ` Note: “${p.note}”.` : ''}
      {' '}{p.is_own
        ? 'You asked for this change, so another person with approval rights must decide it.'
        : can('approval:decide') ? 'Approving sends the change to Meta.' : 'A person with approval rights decides it.'}
      {rejecting && (
        <Modal open onClose={() => setRejecting(false)} title={`Reject: ${changeText(p.kind, p.new_budget, c.currency)}?`}
          subtitle="Nothing changes in Meta. The person who asked sees your note."
          footer={<>
            <Button variant="secondary" onClick={() => setRejecting(false)}>Cancel</Button>
            <Button variant="danger" loading={decide.isPending} onClick={() => run('reject')}>Reject the request</Button>
          </>}>
          <Textarea label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
        </Modal>
      )}
    </Alert>
  );
}

/* ---------- Asking for a change ---------- */

/** What can be asked next, by status. A budget change fits any campaign that has not ended. */
function nextChanges(c: CampaignDetail): ChangeKind[] {
  if (c.pending_change) return [];
  switch (c.status) {
    case 'PENDING_ACTIVATION': return ['ACTIVATE', 'BUDGET'];
    case 'ACTIVE': return ['PAUSE', 'BUDGET'];
    case 'PAUSED': return ['RESUME', 'BUDGET'];
    default: return [];
  }
}

function ChangesCard({ c }: { c: CampaignDetail }) {
  const { can } = useAuth();
  const account = useAdAccount();
  const [asking, setAsking] = useState<ChangeKind | null>(null);
  const kinds = nextChanges(c);
  const stopped = !!account.data?.emergency_stop;
  if (!can('publication:manage')) return null;
  return (
    <Card>
      <CardHead title="Change this campaign" icon="sliders" />
      <CardBody>
        <VStack gap={3}>
          <Text type="supporting" color="secondary">Every change waits for a second person with approval rights. The emergency stop on the Ads page is the only change that applies at once.</Text>
          {c.pending_change && <Text type="body">One change is already waiting. It must be decided before another is asked.</Text>}
          {!c.pending_change && kinds.length === 0 && <Text type="body">This campaign has ended. Nothing more can be changed.</Text>}
          {kinds.length > 0 && (
            <HStack gap={2} wrap="wrap">
              {kinds.map((k) => (
                <Button key={k} variant="secondary" size="sm" icon={k === 'PAUSE' ? 'stop' : k === 'BUDGET' ? 'dollar' : 'play'}
                  disabled={stopped && (k === 'ACTIVATE' || k === 'RESUME')}
                  tip={stopped && (k === 'ACTIVATE' || k === 'RESUME') ? 'The emergency stop is on. It must be lifted first.' : undefined}
                  onClick={() => setAsking(k)}>Ask to {CHANGE_LABEL[k].toLowerCase()}</Button>
              ))}
            </HStack>
          )}
        </VStack>
      </CardBody>
      {asking && <AskDialog c={c} kind={asking} onClose={() => setAsking(null)} />}
    </Card>
  );
}

function AskDialog({ c, kind, onClose }: { c: CampaignDetail; kind: ChangeKind; onClose: () => void }) {
  const { toast } = useToast();
  const ask = useAdsMutation(adsApi.requestChange);
  const [note, setNote] = useState('');
  const [type, setType] = useState(c.budget.type);
  const [amount, setAmount] = useState(c.budget.amount);
  const budget = kind === 'BUDGET';
  const submit = () => ask.mutate([c.campaign_id, { kind, note: note.trim() || undefined, new_budget: budget ? { type, amount: amount.trim() } : undefined }], {
    onSuccess: () => { toast('Request sent for approval', 'done', 'A second person must approve it before anything changes in Meta.'); onClose(); },
    onError: (e) => toast('The request was not sent', 'blocked', isApiError(e) ? e.message : 'Try again in a moment.'),
  });
  return (
    <Modal open onClose={onClose} title={`Ask to ${CHANGE_LABEL[kind].toLowerCase()}`}
      subtitle="Nothing changes until a second person approves it."
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={ask.isPending} disabled={budget && !(/^\d+(\.\d{1,2})?$/.test(amount.trim()) && Number(amount) > 0)} onClick={submit}>Send for approval</Button>
      </>}>
      <VStack gap={4}>
        {budget && (
          <>
            <Text type="body">Now: {budgetText(c.budget, c.currency)}</Text>
            <VStack gap={1}>
              <Text type="label">Budget type</Text>
              <Seg label="Budget type" value={type} onChange={setType} options={[{ id: 'DAILY', label: 'Daily' }, { id: 'LIFETIME', label: 'Total' }]} />
            </VStack>
            <Input label={type === 'DAILY' ? 'New budget a day (USD)' : 'New total budget (USD)'} required value={amount} onChange={(e) => setAmount(e.target.value)}
              error={/^\d+(\.\d{1,2})?$/.test(amount.trim()) ? undefined : 'Enter an amount like 25 or 25.50.'} />
          </>
        )}
        <Textarea label="Note for the approver (optional)" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
      </VStack>
    </Modal>
  );
}
