import { useMemo, useState, type ReactElement } from 'react';
import { DateRangeInput } from '@astryxdesign/core/DateRangeInput';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Table, pixel, proportional, useTableSortable, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { adsApi, CAMPAIGN_SORTS, fmtCount, fmtMoney, type AdAccount, type Campaign, type CampaignSort, type CampaignStatus } from '@/api/ads';
import { isApiError } from '@/api/errors';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Textarea } from '@/components/ui/Form';
import { Icon } from '@/components/ui/Icon';
import { DATE_PRESETS, ListFilters, rangeOf, useListSearch } from '@/components/ui/ListFilters';
import { Alert, EmptyState, ListPager, Tabs } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { Selector } from '@/components/ui/Selector';
import { useToast } from '@/components/ui/Toast';
import { sortParam, useUrlList, type SortEntry } from '@/lib/listState';
import { fmtDateTime } from '@/lib/utils';
import { QueryState } from '@/pages/shared/ui';
import {
  AdAccountBadge, CampaignStatusBadge, audienceText, budgetText, campaignHref, changeText, freshnessText,
} from './parts';
import { useAdAccount, useAdsMutation, useCampaigns, useSitePresets } from './useAds';

type View = 'ALL' | 'NEEDS_APPROVAL' | CampaignStatus;
const VIEWS: { id: View; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'NEEDS_APPROVAL', label: 'Needs approval' },
  { id: 'ACTIVE', label: 'Running' },
  { id: 'PENDING_ACTIVATION', label: 'Waiting for activation' },
  { id: 'PAUSED', label: 'Paused' },
  { id: 'STOPPED', label: 'Stopped' },
  { id: 'COMPLETED', label: 'Finished' },
  { id: 'REJECTED', label: 'Rejected' },
];
const isView = (v: string | undefined): v is View => VIEWS.some((x) => x.id === v);

const FILTER_KEYS = ['view', 'study', 'site', 'from', 'to'] as const;
const DEFAULT_SORT: SortEntry<CampaignSort> = { sortKey: 'updated_at', direction: 'descending' };

/** The ad account, the emergency stop and every campaign, paged on the server. */
export default function CampaignsPage(): ReactElement {
  const account = useAdAccount();
  return (
    <VStack gap={8}>
      <QueryState query={account} what="the ad account">
        {(a) => <AccountCard account={a} />}
      </QueryState>
      <CampaignList />
    </VStack>
  );
}

/* ---------- Ad account and emergency stop (NRC-51, NRC-52) ---------- */

function AccountCard({ account: a }: { account: AdAccount }) {
  const { can } = useAuth();
  const { toast } = useToast();
  const [stopping, setStopping] = useState(false);
  const lift = useAdsMutation(adsApi.liftEmergencyStop);
  const money = (v: string | null) => (v != null ? fmtMoney(v, a.currency ?? 'USD') : 'Not set');

  return (
    <Card data-tour="ads-account">
      <CardHead title="Ad account" icon="mega" badge={<AdAccountBadge value={a.state} />} />
      <CardBody>
        <VStack gap={4}>
          {a.emergency_stop && (
            <Alert tone="blocked" title="Emergency stop is on. No ad can run."
              action={can('approval:decide')
                ? <Button size="sm" variant="secondary" loading={lift.isPending}
                    onClick={() => lift.mutate([], {
                      onSuccess: () => toast('Emergency stop lifted', 'done', 'Campaigns stay paused. Ask to resume each one; a second person approves it.'),
                      onError: (e) => toast('The stop could not be lifted', 'blocked', isApiError(e) ? e.message : 'Try again in a moment.'),
                    })}>Lift the stop</Button>
                : undefined}>
              {a.emergency_stop.stopped_by} stopped all ads on {fmtDateTime(a.emergency_stop.stopped_at)}: “{a.emergency_stop.reason}”.
              {' '}{a.emergency_stop.campaigns_paused} {a.emergency_stop.campaigns_paused === 1 ? 'campaign was' : 'campaigns were'} paused. Lifting the stop does not restart them.
            </Alert>
          )}
          {a.state === 'NOT_CONNECTED' && (
            <Alert tone="waiting" title="No ad account is connected">
              An administrator connects NRC's Meta ad account under Connected accounts. Until then no post can run as an ad.
            </Alert>
          )}
          {(a.state === 'PERMISSION_MISSING' || a.state === 'EXPIRED') && (
            <Alert tone="blocked" title="Ads cannot run">
              {a.state === 'EXPIRED' ? 'The connection to Meta expired.' : 'Meta did not grant the ads permissions.'} An administrator reconnects the ad account. Running campaigns keep their last status in Meta.
            </Alert>
          )}
          {a.ad_account_id && (
            <MetadataList aria-label="Ad account details">
              <MetadataListItem label="Account">{a.name ?? a.ad_account_id}</MetadataListItem>
              <MetadataListItem label="Account id">{a.ad_account_id}</MetadataListItem>
              <MetadataListItem label="Meta status">{a.meta_status ?? 'Not reported'}{a.disable_reason ? ` · ${a.disable_reason}` : ''}</MetadataListItem>
              <MetadataListItem label="Currency and time zone">{a.currency ?? '—'} · {a.timezone ?? '—'}</MetadataListItem>
              <MetadataListItem label="Spent of account cap">{money(a.amount_spent)} of {money(a.spend_cap)}</MetadataListItem>
              <MetadataListItem label="Permissions">{a.permissions.length ? a.permissions.join(', ') : 'None'}</MetadataListItem>
              <MetadataListItem label="Checked">{fmtDateTime(a.checked_at)}</MetadataListItem>
            </MetadataList>
          )}
          {a.state === 'CONNECTED' && !a.emergency_stop && (
            <HStack gap={3} vAlign="center" wrap="wrap">
              <Button variant="danger-outline" size="sm" icon="stop" tip="Pauses every running campaign in this organisation at once. No second person is needed." onClick={() => setStopping(true)}>
                Emergency stop
              </Button>
              <Text type="supporting" color="secondary">Pauses every campaign at once. Use it if something is wrong with an ad.</Text>
            </HStack>
          )}
          {a.recent_rejections.length > 0 && (
            <VStack gap={2}>
              <Text type="label">Recent rejections by Meta</Text>
              {a.recent_rejections.map((r) => (
                <HStack key={`${r.ad_name}-${r.at}`} gap={2} vAlign="start">
                  <Icon name="x-circle" color="secondary" />
                  <VStack gap={0.5}>
                    {r.campaign_id ? <Link href={campaignHref(r.campaign_id)}>{r.ad_name}</Link> : <Text type="body">{r.ad_name}</Text>}
                    <Text type="supporting" color="secondary" wordBreak="break-word">{r.reason} · {fmtDateTime(r.at)}</Text>
                  </VStack>
                </HStack>
              ))}
            </VStack>
          )}
        </VStack>
      </CardBody>
      {stopping && <EmergencyStopDialog onClose={() => setStopping(false)} />}
    </Card>
  );
}

function EmergencyStopDialog({ onClose }: { onClose: () => void }) {
  const { toast } = useToast();
  const [reason, setReason] = useState('');
  const stop = useAdsMutation(adsApi.emergencyStop);
  const submit = () => stop.mutate([reason.trim()], {
    onSuccess: (a) => {
      toast('Every ad is stopped', 'done', `${a.emergency_stop?.campaigns_paused ?? 0} campaigns paused. Nothing runs until the stop is lifted.`);
      onClose();
    },
    onError: (e) => toast('The ads could not be stopped', 'blocked', isApiError(e) ? e.message : 'Try again now, or pause the campaigns in Meta Ads Manager.'),
  });
  return (
    <Modal open onClose={onClose} title="Stop every ad now?" icon="stop"
      subtitle="Every running or waiting campaign in this organisation is paused at once. Restarting needs a resume request and a second person's approval."
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button variant="danger" icon="stop" loading={stop.isPending} disabled={!reason.trim()} onClick={submit}>Stop every ad</Button>
      </>}>
      <Textarea label="Reason" required value={reason} onChange={(e) => setReason(e.target.value)} rows={3}
        placeholder="What happened, for the audit log" help="Saved with your name and the time." />
    </Modal>
  );
}

/* ---------- Campaign list ---------- */

const asSort = (e: { sortKey: string; direction: SortEntry['direction'] } | undefined): SortEntry<CampaignSort> | undefined =>
  e && (CAMPAIGN_SORTS as readonly string[]).includes(e.sortKey) ? { sortKey: e.sortKey as CampaignSort, direction: e.direction } : undefined;

function CampaignList() {
  const { context } = useSession();
  const sites = useSitePresets();
  const list = useUrlList({ filters: FILTER_KEYS, dates: ['from', 'to'], sorts: CAMPAIGN_SORTS, defaultSort: DEFAULT_SORT });
  const { setPage, setSort, setFilters } = list;
  const view: View = isView(list.filters.view) ? list.filters.view : 'ALL';
  const { search, setSearch, settled } = useListSearch(setPage);
  const q = useCampaigns({
    status: view === 'ALL' ? undefined : view,
    study_id: list.filters.study, site_preset_id: list.filters.site, from: list.filters.from, to: list.filters.to,
    q: settled || undefined, sort: sortParam(list.sort), page: list.page, page_size: list.pageSize,
  });
  const sortPlugin = useTableSortable<Campaign>({ sort: [list.sort], onSortChange: (s) => setSort(asSort(s[0])), allowUnsortedState: false });
  const plugins = useMemo(() => ({ sort: sortPlugin }), [sortPlugin]);
  const columns = useMemo(() => campaignColumns(), []);
  const active = [list.filters.study, list.filters.site, list.filters.from].filter(Boolean).length;
  const filtered = active > 0 || !!search;
  const counts = q.data?.counts ?? {};

  return (
    <Card data-tour="ads-campaigns">
      <CardHead title="Campaigns" icon="chart" />
      <CardBody>
        <VStack gap={4}>
          <Tabs<View> value={view} onChange={(v) => setFilters({ view: v === 'ALL' ? undefined : v })}
            tabs={VIEWS.map((v) => ({ id: v.id, label: v.label, count: counts[v.id], attention: v.id === 'NEEDS_APPROVAL' && (counts.NEEDS_APPROVAL ?? 0) > 0 }))} />
          <ListFilters active={active}
            onClear={filtered ? () => { setSearch(''); setFilters({ study: undefined, site: undefined, from: undefined, to: undefined }); } : undefined}
            search={<TextInput label="Search campaigns" type="search" placeholder="Name, study or campaign id" value={search} onChange={setSearch} hasClear startIcon={<Icon name="search" />} />}>
            <Selector label="Study" width="100%" value={list.filters.study ?? null} hasClear placeholder="Any study"
              onChange={(v) => setFilters({ study: v ?? undefined })}
              options={context.studies.map((s) => ({ value: s.study_id, label: s.study_title }))} />
            <Selector label="Site" width="100%" value={list.filters.site ?? null} hasClear placeholder="Any site"
              onChange={(v) => setFilters({ site: v ?? undefined })}
              options={(sites.data ?? []).map((s) => ({ value: s.preset_id, label: s.label }))} />
            <DateRangeInput label="Start date" width="100%" placeholder="Any date" presets={DATE_PRESETS}
              value={rangeOf(list.filters.from, list.filters.to)}
              onChange={(r) => setFilters({ from: r?.start, to: r?.end })} />
          </ListFilters>
          <QueryState query={q} what="campaigns">
            {(page) => (page.items.length
              ? (
                <VStack gap={4}>
                  <Table<Campaign> data={page.items} columns={columns} idKey="campaign_id" density="balanced" dividers="rows" hasHover plugins={plugins} />
                  <ListPager page={page.page} pageSize={page.page_size} total={page.total} what="campaigns" onPage={setPage} onPageSize={list.setPageSize} />
                </VStack>
              )
              : <EmptyState icon="mega" title="No campaigns" description={filtered || view !== 'ALL' ? 'Try another tab, search or filter.' : 'Run an approved Facebook post as an ad to start one.'} />)}
          </QueryState>
        </VStack>
      </CardBody>
    </Card>
  );
}

function campaignColumns(): TableColumn<Campaign>[] {
  return [
    {
      key: 'name', header: 'Campaign', width: proportional(3, { minWidth: 240 }), sortable: true,
      renderCell: (c) => (
        <VStack gap={0.5} hAlign="start">
          <Link href={campaignHref(c.campaign_id)}>{c.name}</Link>
          <Text type="supporting" color="secondary" wordBreak="break-word">{c.study_title} · {c.campaign_id}</Text>
        </VStack>
      ),
    },
    {
      key: 'status', header: 'Status', width: proportional(2, { minWidth: 200 }),
      renderCell: (c) => (
        <VStack gap={1} hAlign="start">
          <CampaignStatusBadge value={c.status} />
          {c.pending_change && (
            <Text type="supporting" color="secondary" wordBreak="break-word">
              Waiting for approval: {changeText(c.pending_change.kind, c.pending_change.new_budget, c.currency)}
            </Text>
          )}
          {c.results.pacing_alert && <Text type="supporting" color="secondary">Spending ahead of budget</Text>}
        </VStack>
      ),
    },
    {
      key: 'audience', header: 'Audience and budget', width: proportional(2, { minWidth: 220 }),
      renderCell: (c) => (
        <VStack gap={0.5}>
          <Text type="body" wordBreak="break-word">{audienceText(c)}</Text>
          <Text type="supporting" color="secondary">{budgetText(c.budget, c.currency)} · from {c.start_date}{c.end_date ? ` to ${c.end_date}` : ', no end date'}</Text>
        </VStack>
      ),
    },
    {
      key: 'spend', header: 'Spend and results', width: proportional(2, { minWidth: 200 }), sortable: true,
      renderCell: (c) => (
        <VStack gap={0.5}>
          <Text type="body" hasTabularNumbers>{fmtMoney(c.results.spend, c.currency)} · {fmtCount(c.results.results)} {c.results.result_label.toLowerCase()}</Text>
          <Text type="supporting" color="secondary" hasTabularNumbers>{fmtCount(c.results.impressions)} impressions · {fmtCount(c.results.clicks)} clicks</Text>
          <Text type="supporting" color="secondary">{freshnessText(c.results.freshness, c.results.last_synced_at)}</Text>
        </VStack>
      ),
    },
    {
      key: 'updated_at', header: 'Updated', width: pixel(140), sortable: true,
      renderCell: (c) => <Text type="body" hasTabularNumbers>{fmtDateTime(c.updated_at)}</Text>,
    },
  ];
}
