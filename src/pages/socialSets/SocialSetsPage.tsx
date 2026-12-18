import { workspaceApi, type Member } from '@/api/workspace';
import { useMemo, useState, type ComponentProps, type ReactElement } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@/components/ui/Text';
import { TextInput, Typeahead } from '@/components/ui/fields';
import { InfoTip } from '@/components/ui/InfoTip';
import { PagedRows } from '@/components/ui/PagedRows';
import { rowOpens } from '@/components/ui/rowOpens';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useSession } from '@/auth/AuthProvider';
import { channelAccountsApi, type ChannelAccountRead } from '@/api/channelAccounts';
import {
  accessGroupsApi, socialAdminApi, socialSetsApi,
  type AccessEventRead, type AccessGroupDetail, type AccessGroupRead, type EventFilter, type SetPermission, type SocialSetRead,
} from '@/api/socialAccess';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert, EmptyState, ListArea, ListPager, PageHeader, Tabs } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { PlatformName, platformName } from '@/components/ui/PlatformLogo';
import { Selector } from '@/components/ui/Selector';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/context/LanguageContext';
import type { Tx } from '@/pages/create/tx';
import { ProblemText } from '@/pages/publications/publishParts';
import { QueryState } from '@/pages/shared/ui';
import { useCursorList } from '@/lib/useCursorList';
import { useNames, useWho } from '@/lib/people';
import { PERMISSION_LABEL, accessProblem, checkName, eventText, limitsLine, movedNote, type AccessProblem, type EventNames, type NameErrors } from './socialSetRules';

/**
 * Social sets and access groups (NRC-31, in API main). A social set is a brand or region group of
 * connected accounts; an access group is a list of people with view or publish on some sets. An
 * administrator who manages members makes every change here; the API decides who sees what.
 * The API pages both lists with a cursor and has no search, sort or total yet.
 */

const PAGE_SIZES = [10, 25, 50, 100] as const;
type TabId = 'sets' | 'groups' | 'history';
const TAB_IDS: TabId[] = ['sets', 'groups', 'history'];
const PERMISSIONS: SetPermission[] = ['view', 'publish'];

export default function SocialSetsPage(): ReactElement {
  const t = useT();
  const setColumns = useMemo(() => setColumnsOf(t), [t]);
  const groupColumns = useMemo(() => groupColumnsOf(t), [t]);
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const [params, setParams] = useSearchParams();
  const tab: TabId = TAB_IDS.find((id) => id !== 'sets' && id === params.get('tab')) ?? 'sets';
  const [openSet, setOpenSet] = useState<SocialSetRead | 'new' | null>(null);
  const [openGroup, setOpenGroup] = useState<AccessGroupRead | 'new' | null>(null);
  const setPlugins = useMemo(() => ({ open: rowOpens<SocialSetRead>(setOpenSet) }), []);
  const groupPlugins = useMemo(() => ({ open: rowOpens<AccessGroupRead>(setOpenGroup) }), []);
  const sets = useCursorList(['social-sets', tenant, 'list'], (q, s) => socialSetsApi.list(q, s), PAGE_SIZES[0]);
  const groups = useCursorList(['access-groups', tenant, 'list'], (q, s) => accessGroupsApi.list(q, s), PAGE_SIZES[0]);

  return (
    <VStack gap={8}>
      <PageHeader title="Social sets"
        description="Group the connected accounts by brand or region, and choose which people may view or publish to each group."
        actions={tab === 'sets'
          ? <Button variant="primary" icon="plus" data-tour="new-social-set" tip="A brand or region group of connected accounts" onClick={() => setOpenSet('new')}>New social set</Button>
          : tab === 'groups'
            ? <Button variant="primary" icon="plus" data-tour="new-access-group" tip="A list of people with view or publish on some sets" onClick={() => setOpenGroup('new')}>New access group</Button>
            : undefined} />
      <LimitsSummary />
      <VStack gap={4}>
        <Tabs<TabId> data-tour="social-sets-tabs" value={tab} onChange={(v) => setParams(v === 'sets' ? {} : { tab: v }, { replace: true })} tabs={[
          { id: 'sets', label: 'Social sets' },
          { id: 'groups', label: 'Access groups' },
          { id: 'history', label: 'History' },
        ]} />
        {tab === 'history' ? <HistoryTab /> : tab === 'sets' ? (
          <ListArea pager={sets.query.isSuccess ? (
            <ListPager page={sets.page} pageSize={sets.limit} shown={sets.items.length} hasMore={sets.hasMore} sizes={PAGE_SIZES} what="social sets" onPage={sets.toPage} onPageSize={sets.setLimit} />
          ) : null}>
            <QueryState query={sets.query} what="the social sets">
              {() => sets.items.length
                ? <Table<SocialSetRead> data-tour="social-sets-list" data={sets.items} columns={setColumns} idKey="id" density="balanced" dividers="rows" hasHover plugins={setPlugins} />
                : <EmptyState icon="globe" title="No social sets yet" description="Make one with New social set, then put connected accounts in it. Nobody can publish to an account that is in no set." />}
            </QueryState>
          </ListArea>
        ) : (
          <ListArea pager={groups.query.isSuccess ? (
            <ListPager page={groups.page} pageSize={groups.limit} shown={groups.items.length} hasMore={groups.hasMore} sizes={PAGE_SIZES} what="access groups" onPage={groups.toPage} onPageSize={groups.setLimit} />
          ) : null}>
            <QueryState query={groups.query} what="the access groups">
              {() => groups.items.length
                ? <Table<AccessGroupRead> data-tour="access-groups-list" data={groups.items} columns={groupColumns} idKey="id" density="balanced" dividers="rows" hasHover plugins={groupPlugins} />
                : <EmptyState icon="users" title="No access groups yet" description="Make one with New access group, add people to it, and give it view or publish on some sets." />}
            </QueryState>
          </ListArea>
        )}
      </VStack>
      {openSet && <SetDialog set={openSet === 'new' ? null : openSet} onClose={() => setOpenSet(null)} onCreated={() => sets.restart()} />}
      {openGroup && <GroupDialog group={openGroup === 'new' ? null : openGroup} onClose={() => setOpenGroup(null)} onCreated={() => groups.restart()} />}
    </VStack>
  );
}

/* ---------- Limits and history ---------- */

const LIMIT_NAME = { max_connected_accounts: 'Connected accounts', max_social_sets: 'Social sets', max_accounts_per_set: 'Accounts in one set' } as const;

/** Usage against the organisation's limits, and each limit it is over (nothing over a limit is deleted). */
function LimitsSummary(): ReactElement | null {
  const t = useT();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const limits = useQuery({ queryKey: ['social-limits', tenant], queryFn: ({ signal }) => socialAdminApi.limits(signal) });
  const sets = useQuery({ queryKey: ['social-sets', tenant, 'list', null, 100], queryFn: ({ signal }) => socialSetsApi.list({ limit: 100 }, signal) });
  if (!limits.data) return null;
  const setName = (id: string | null) => (id ? (sets.data?.items.find((s) => s.id === id)?.name ?? t('One set')) : null);
  return (
    <VStack gap={3} data-tour="social-limits">
      <Text type="supporting" color="secondary">{limitsLine(limits.data, t).join(' · ')}</Text>
      {limits.data.overages.map((o) => (
        <Alert key={`${o.limit}-${o.social_set_id ?? ''}`} tone="waiting" title={t('{name}: {used} of {configured}, over by {over}', { name: setName(o.social_set_id) ?? t(LIMIT_NAME[o.limit]), used: o.used, configured: o.configured, over: o.over_by })}>
          {t('Nothing was deleted; only new additions are refused. {remedy}', { remedy: o.remedy })}
        </Alert>
      ))}
    </VStack>
  );
}

function HistoryTab(): ReactElement {
  const t = useT();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const [filter, setFilter] = useState<EventFilter>({});
  // The API has no search over sets or groups, so the filters and names use the first 100 of each.
  const sets = useQuery({ queryKey: ['social-sets', tenant, 'list', null, 100], queryFn: ({ signal }) => socialSetsApi.list({ limit: 100 }, signal) });
  const groups = useQuery({ queryKey: ['access-groups', tenant, 'list', null, 100], queryFn: ({ signal }) => accessGroupsApi.list({ limit: 100 }, signal) });
  const accounts = useQuery({ queryKey: ['accounts', tenant, 'list', null, 100], queryFn: ({ signal }) => channelAccountsApi.list({ limit: 100 }, signal) });
  const events = useCursorList(['social-access-events', tenant, filter], (q, s) => socialAdminApi.events({ ...q, ...filter }, s), PAGE_SIZES[0]);
  // Names for the people in the history (who did it, and who was added or taken out).
  const people = useNames(events.items.flatMap((e) => [e.actor, e.subject_sub]));
  const names: EventNames = {
    set: (id) => sets.data?.items.find((x) => x.id === id)?.name ?? null,
    group: (id) => groups.data?.items.find((x) => x.id === id)?.name ?? null,
    account: (id) => accounts.data?.items.find((x) => x.id === id)?.name ?? null,
    person: (sub) => people.get(sub) ?? null,
  };
  const whoIs = useWho();
  const who = (e: AccessEventRead) => whoIs(e.actor, people);
  const columns: TableColumn<AccessEventRead>[] = [
    { key: 'occurred_at', header: t('When'), width: pixel(150), renderCell: (e) => <Timestamp value={e.occurred_at} format="relative" type="supporting" color="secondary" /> },
    { key: 'action', header: t('What happened'), width: proportional(3, { minWidth: 240 }), renderCell: (e) => <Text type="body">{eventText(e, names, t)}</Text> },
    { key: 'actor', header: t('Who'), width: proportional(1, { minWidth: 120 }), renderCell: (e) => <Text type="supporting" color="secondary">{who(e)}</Text> },
  ];
  const change = (next: EventFilter) => { setFilter(next); events.restart(); };
  return (
    <ListArea pager={events.query.isSuccess ? (
      <ListPager page={events.page} pageSize={events.limit} shown={events.items.length} hasMore={events.hasMore} sizes={PAGE_SIZES} what="entries" onPage={events.toPage} onPageSize={events.setLimit} />
    ) : null}>
    <VStack gap={4} data-tour="social-history">
      <HStack gap={3} wrap="wrap" vAlign="end">
        <Selector label="Social set" labelTooltip="Show only the history of one social set. Clear it to see every set." width={240} value={filter.social_set_id ?? null} hasClear placeholder="Every set"
          onChange={(v) => change({ ...filter, social_set_id: v ?? undefined })} options={(sets.data?.items ?? []).map((x) => ({ value: x.id, label: x.name }))} />
        <Selector label="Access group" labelTooltip="Show only the history of one access group. Clear it to see every group." width={240} value={filter.group_id ?? null} hasClear placeholder="Every group"
          onChange={(v) => change({ ...filter, group_id: v ?? undefined })} options={(groups.data?.items ?? []).map((x) => ({ value: x.id, label: x.name }))} />
      </HStack>
      <QueryState query={events.query} what="the history">
        {() => events.items.length
          ? <Table<AccessEventRead> data-tour="social-history-list" data={events.items} columns={columns} idKey="id" density="balanced" dividers="rows" />
          : <EmptyState kind="none" icon="clock" title="Nothing recorded" description="Changes to sets, groups and accounts show here, newest first." />}
      </QueryState>
    </VStack>
    </ListArea>
  );
}

/** The whole row opens the set (rowOpens), so there is no Open button. */
const setColumnsOf = (t: Tx): TableColumn<SocialSetRead>[] => [
    {
      key: 'name', header: t('Social set'), width: proportional(3, { minWidth: 220 }),
      renderCell: (s) => (
        <VStack gap={0.5}>
          <Text type="body" weight="semibold">{s.name}</Text>
          {s.description && <Text type="supporting" color="secondary">{s.description}</Text>}
        </VStack>
      ),
    },
    { key: 'account_count', header: t('Accounts'), width: pixel(110), renderCell: (s) => <Text type="body">{s.account_count}</Text> },
    { key: 'updated_at', header: t('Changed'), width: pixel(130), renderCell: (s) => <Timestamp value={s.updated_at} format="relative" type="supporting" color="secondary" /> },
];

const groupColumnsOf = (t: Tx): TableColumn<AccessGroupRead>[] => [
    {
      key: 'name', header: t('Access group'), width: proportional(3, { minWidth: 220 }),
      renderCell: (g) => (
        <VStack gap={0.5}>
          <Text type="body" weight="semibold">{g.name}</Text>
          {g.description && <Text type="supporting" color="secondary">{g.description}</Text>}
        </VStack>
      ),
    },
    { key: 'member_count', header: t('People'), width: pixel(100), renderCell: (g) => <Text type="body">{g.member_count}</Text> },
    { key: 'grant_count', header: t('Sets'), width: pixel(90), renderCell: (g) => <Text type="body">{g.grant_count}</Text> },
];

/** A section heading with one short line under it and the longer explanation in an info tooltip. */
function SectionHead({ title, line, info }: { title: string; line: string; info: string }): ReactElement {
  const t = useT();
  return (
    <VStack gap={1}>
      <HStack gap={2} vAlign="center">
        <Heading level={3}>{t(title)}</Heading>
        <InfoTip text={info} label={t('About {title}', { title: t(title) })} />
      </HStack>
      <Text type="supporting" color="secondary">{t(line)}</Text>
    </VStack>
  );
}

/** The name and description form both dialogs share. */
function NameFields({ name, description, errors, onName, onDescription }: {
  name: string; description: string; errors: NameErrors; onName: (v: string) => void; onDescription: (v: string) => void;
}): ReactElement {
  return (
    <VStack gap={4}>
      <TextInput label="Name" width="100%" labelTooltip="The name people see for this. Keep it short, for example a brand or a region." value={name} onChange={onName} isRequired status={errors.name ? { type: 'error', message: errors.name } : undefined} statusVariant="detached" />
      <TextInput label="Description" width="100%" labelTooltip="A short note on what this is for. You can leave it empty." value={description} onChange={onDescription} placeholder="Optional"
        status={errors.description ? { type: 'error', message: errors.description } : undefined} statusVariant="detached" />
    </VStack>
  );
}

/** Saves a name and description; tells the form which field the API refused. */
function useNameForm(initial: { name: string; description: string | null } | null) {
  const t = useT();
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [errors, setErrors] = useState<NameErrors>({});
  const [problem, setProblem] = useState<AccessProblem | null>(null);
  const changed = name.trim() !== initial?.name || (description.trim() || null) !== initial.description;
  const run = async (save: (body: { name: string; description: string | null }) => Promise<unknown>): Promise<boolean> => {
    const local = checkName(name, description, t);
    setErrors(local); setProblem(null);
    if (Object.keys(local).length) return false;
    try {
      await save({ name: name.trim(), description: description.trim() || null });
      return true;
    } catch (e) {
      const p = accessProblem(e, t);
      if (p.field) setErrors({ name: p.message }); else setProblem(p);
      return false;
    }
  };
  return {
    name, description, errors, problem, changed, run,
    setName: (v: string) => { setName(v); setErrors((e) => ({ ...e, name: undefined })); },
    setDescription: (v: string) => { setDescription(v); setErrors((e) => ({ ...e, description: undefined })); },
  };
}

function ProblemAlert({ problem, title }: { problem: AccessProblem | null; title: string }): ReactElement | null {
  return problem ? <Alert tone="blocked" title={title}><ProblemText message={problem.message} reference={problem.reference} /></Alert> : null;
}

/* ---------- Social set ---------- */

function SetDialog({ set, onClose, onCreated }: { set: SocialSetRead | null; onClose: () => void; onCreated: () => void }): ReactElement {
  const t = useT();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const client = useQueryClient();
  const { toast } = useToast();
  const form = useNameForm(set);
  const save = useMutation({ mutationFn: (body: { name: string; description: string | null }) => (set ? socialSetsApi.update(set.id, body) : socialSetsApi.create(body)) });
  const submit = async () => {
    if (set && !form.changed) { onClose(); return; }
    if (await form.run((b) => save.mutateAsync(b))) {
      void client.invalidateQueries({ queryKey: ['social-sets', tenant] });
      void client.invalidateQueries({ queryKey: ['access-groups', tenant] });
      void client.invalidateQueries({ queryKey: ['social-limits', tenant] });
      void client.invalidateQueries({ queryKey: ['social-access-events', tenant] });
      if (!set) onCreated();
      toast(set ? 'Social set saved' : t('{name} made', { name: form.name.trim() }), 'done', set ? undefined : 'Open it to put connected accounts in it.');
      onClose();
    }
  };
  return (
    <Modal open onClose={onClose} size="md" title={set ? set.name : 'New social set'}
      subtitle={set ? 'A brand or region group of connected accounts' : undefined}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => void submit()}>{set ? 'Save' : 'Make the set'}</Button>
        </>
      )}>
      <VStack gap={6}>
        <ProblemAlert problem={form.problem} title="The set was not saved" />
        <NameFields name={form.name} description={form.description} errors={form.errors} onName={form.setName} onDescription={form.setDescription} />
        {set && <SetAccounts set={set} />}
      </VStack>
    </Modal>
  );
}

function SetAccounts({ set }: { set: SocialSetRead }): ReactElement {
  const t = useT();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const client = useQueryClient();
  const { toast } = useToast();
  const inSet = useCursorList(['social-sets', tenant, 'accounts', set.id], (q, s) => socialSetsApi.accounts(set.id, q, s), PAGE_SIZES[0]);
  // The API has no search over accounts, so the picker offers the first 100 connected accounts.
  const all = useQuery({ queryKey: ['accounts', tenant, 'list', null, 100], queryFn: ({ signal }) => channelAccountsApi.list({ limit: 100 }, signal) });
  const allSets = useQuery({ queryKey: ['social-sets', tenant, 'list', null, 100], queryFn: ({ signal }) => socialSetsApi.list({ limit: 100 }, signal) });
  const [pick, setPick] = useState<string | null>(null);
  const [problem, setProblem] = useState<AccessProblem | null>(null);
  const [removing, setRemoving] = useState<ChannelAccountRead | null>(null);
  const changed = () => {
    void client.invalidateQueries({ queryKey: ['social-sets', tenant] });
    void client.invalidateQueries({ queryKey: ['accounts', tenant] });
    void client.invalidateQueries({ queryKey: ['ws', tenant, 'accounts'] });
    void client.invalidateQueries({ queryKey: ['social-limits', tenant] });
    void client.invalidateQueries({ queryKey: ['social-access-events', tenant] });
  };
  const add = useMutation({ mutationFn: (accountId: string) => socialSetsApi.addAccount(set.id, accountId) });
  const remove = useMutation({ mutationFn: (accountId: string) => socialSetsApi.removeAccount(set.id, accountId) });
  const here = new Set(inSet.items.map((a) => a.id));
  const options = (all.data?.items ?? []).filter((a) => !here.has(a.id)).map((a) => ({ value: a.id, label: `${platformName(a.channel)} · ${a.name}` }));
  const setName = (id: string | null) => (id ? (allSets.data?.items.find((s) => s.id === id)?.name ?? t('another set')) : null);

  const doAdd = async () => {
    if (!pick) return;
    setProblem(null);
    const account = all.data?.items.find((a) => a.id === pick);
    try {
      const bound = await add.mutateAsync(pick);
      setPick(null); changed();
      toast(movedNote(account?.name ?? t('The account'), setName(bound.moved_from), t), 'done');
    } catch (e) { setProblem(accessProblem(e, t)); }
  };
  const doRemove = async () => {
    if (!removing) return;
    try {
      await remove.mutateAsync(removing.id);
      toast(t('{name} taken out of {set}', { name: removing.name, set: set.name }), 'done', 'It stays connected. Nobody can publish to it until it is in a set.');
      changed();
    } catch (e) { setProblem(accessProblem(e, t)); }
    setRemoving(null);
  };

  return (
    <VStack gap={4} data-tour="set-accounts">
      <SectionHead title="Accounts in this set" line="The accounts people can publish to through this set."
        info="An account is in one set only. Adding an account here moves it out of its current set. Taking it out keeps it connected, but nobody can publish to it until it is in a set." />
      <ProblemAlert problem={problem} title="The accounts did not change" />
      <HStack gap={2} vAlign="end">
        <StackItem size="fill">
          <Selector label="Add an account" width="100%" value={pick} hasClear placeholder="Pick a connected account" onChange={(v) => setPick(v ?? null)} options={options}
            labelTooltip="The connected account to put in this set. An account is in one set only, so adding it here moves it out of its current set." />
        </StackItem>
        <Button variant="secondary" icon="plus" disabled={!pick} loading={add.isPending} onClick={() => void doAdd()}>Add</Button>
      </HStack>
      <ListArea minHeight={inSet.page > 1 || inSet.hasMore ? 400 : undefined} pager={inSet.query.isSuccess && (inSet.page > 1 || inSet.hasMore) ? (
        <ListPager page={inSet.page} pageSize={inSet.limit} shown={inSet.items.length} hasMore={inSet.hasMore} sizes={PAGE_SIZES} what="accounts" onPage={inSet.toPage} onPageSize={inSet.setLimit} />
      ) : null}>
      <QueryState query={inSet.query} what="the accounts in this set">
        {() => inSet.items.length ? (
          <VStack gap={2}>
            {inSet.items.map((a) => (
              <HStack key={a.id} gap={3} vAlign="center">
                <StackItem size="fill">
                  <VStack gap={0.5}>
                    <Text type="body" weight="semibold">{a.name}</Text>
                    <PlatformName platform={a.channel} supporting />
                  </VStack>
                </StackItem>
                <Button variant="ghost" size="sm" aria-label={t('Take {name} out of this set', { name: a.name })} onClick={() => setRemoving(a)}>Take out</Button>
              </HStack>
            ))}
          </VStack>
        ) : <EmptyState kind="none" icon="globe" title="No accounts in this set" description="Nobody can publish through this set until it holds an account." />}
      </QueryState>
      </ListArea>
      <AlertDialog isOpen={!!removing} onOpenChange={(o) => { if (!o) setRemoving(null); }} title={t('Take {name} out of {set}?', { name: removing?.name ?? t('this account'), set: set.name })}
        description={t('The account stays connected and keeps its history. Nobody can publish to it until it is in a set again. Posts already scheduled to it are checked again before they are sent.')}
        actionLabel={t('Take out')} isActionLoading={remove.isPending} onAction={() => void doRemove()} />
    </VStack>
  );
}

/* ---------- Access group ---------- */

function GroupDialog({ group, onClose, onCreated }: { group: AccessGroupRead | null; onClose: () => void; onCreated: () => void }): ReactElement {
  const t = useT();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const client = useQueryClient();
  const { toast } = useToast();
  const form = useNameForm(group);
  const save = useMutation({ mutationFn: (body: { name: string; description: string | null }) => (group ? accessGroupsApi.update(group.id, body) : accessGroupsApi.create(body)) });
  const submit = async () => {
    if (group && !form.changed) { onClose(); return; }
    if (await form.run((b) => save.mutateAsync(b))) {
      void client.invalidateQueries({ queryKey: ['access-groups', tenant] });
      void client.invalidateQueries({ queryKey: ['social-limits', tenant] });
      void client.invalidateQueries({ queryKey: ['social-access-events', tenant] });
      if (!group) onCreated();
      toast(group ? 'Access group saved' : t('{name} made', { name: form.name.trim() }), 'done', group ? undefined : 'Open it to add people and give it sets.');
      onClose();
    }
  };
  return (
    <Modal open onClose={onClose} size={group ? 'lg' : 'md'} title={group ? group.name : 'New access group'}
      subtitle={group ? 'People with view or publish on some social sets' : undefined}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => void submit()}>{group ? 'Save' : 'Make the group'}</Button>
        </>
      )}>
      <VStack gap={6}>
        <ProblemAlert problem={form.problem} title="The group was not saved" />
        <NameFields name={form.name} description={form.description} errors={form.errors} onName={form.setName} onDescription={form.setDescription} />
        {group && <GroupParts groupId={group.id} />}
      </VStack>
    </Modal>
  );
}

function GroupParts({ groupId }: { groupId: string }): ReactElement {
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const detail = useQuery({ queryKey: ['access-groups', tenant, 'detail', groupId], queryFn: ({ signal }) => accessGroupsApi.get(groupId, signal) });
  return (
    <QueryState query={detail} what="this access group">
      {(g) => (
        <VStack gap={6}>
          <GroupMembers group={g} />
          <GroupGrants group={g} />
        </VStack>
      )}
    </QueryState>
  );
}

function useGroupChanged() {
  const { context } = useSession();
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: ['access-groups', context.tenant.tenant_id] });
    void client.invalidateQueries({ queryKey: ['social-sets', context.tenant.tenant_id] });
    void client.invalidateQueries({ queryKey: ['social-access-events', context.tenant.tenant_id] });
  };
}

/** A person in the "Add a person" box; the member rides along. */
interface PersonItem { id: string; label: string; auxiliaryData: Member }

/**
 * The people to add, searched by name on the server as the admin types (GET /members?q=), up to
 * 20 at a time (Praneeth, 15 Dec 2026: pick by name, search included; the request still sends the
 * id). People already in the group and people who are not active are left out. A newer search
 * cancels the one still on its way.
 */
function personSource(inGroup: ReadonlySet<string>): NonNullable<ComponentProps<typeof Typeahead<PersonItem>>['searchSource']> {
  let inFlight: AbortController | null = null;
  const find = async (q: string): Promise<PersonItem[]> => {
    inFlight?.abort();
    const ctrl = new AbortController();
    inFlight = ctrl;
    const people = await workspaceApi.searchMembers(q, ctrl.signal);
    return people.filter((m) => m.status === 'ACTIVE' && !inGroup.has(m.user_id))
      .map((m) => ({ id: m.user_id, label: m.name, auxiliaryData: m }));
  };
  return { search: (q: string) => find(q), bootstrap: () => find(''), cancel: () => inFlight?.abort() };
}

function GroupMembers({ group }: { group: AccessGroupDetail }): ReactElement {
  const t = useT();
  const { toast } = useToast();
  const changed = useGroupChanged();
  const [person, setPerson] = useState<PersonItem | null>(null);
  // Made again only when the group's people change, so someone just added drops out of the list.
  const memberKey = group.members.map((m) => m.user_sub).join(',');
  const source = useMemo(() => personSource(new Set(memberKey ? memberKey.split(',') : [])), [memberKey]);
  const [problem, setProblem] = useState<AccessProblem | null>(null);
  const people = useNames(group.members.map((m) => m.user_sub));
  const nameOf = (m: { user_sub: string; display_name: string | null }): string => m.display_name ?? people.get(m.user_sub) ?? m.user_sub;
  const add = useMutation({ mutationFn: (sub: string) => accessGroupsApi.addMember(group.id, sub) });
  const remove = useMutation({ mutationFn: (sub: string) => accessGroupsApi.removeMember(group.id, sub) });
  const doAdd = async () => {
    const sub = person?.id;
    if (!sub) return;
    setProblem(null);
    try {
      const m = await add.mutateAsync(sub);
      setPerson(null); changed();
      toast(t('{name} added to {group}', { name: m.display_name ?? person?.label ?? m.user_sub, group: group.name }), 'done');
    } catch (e) { setProblem(accessProblem(e, t)); }
  };
  const doRemove = async (sub: string, name: string) => {
    setProblem(null);
    try {
      await remove.mutateAsync(sub);
      changed();
      toast(t('{name} taken out of {group}', { name, group: group.name }), 'done');
    } catch (e) { setProblem(accessProblem(e, t)); }
  };
  return (
    <VStack gap={4} data-tour="group-members">
      <SectionHead title="People" line="The people in this group."
        info="People in a group get the view or publish permission the group has on each set. Being in a group never adds a role. Search for a person by name to add them." />
      <ProblemAlert problem={problem} title="The people did not change" />
      <HStack gap={2} vAlign="end">
        <StackItem size="fill">
          <Typeahead<PersonItem> label="Add a person" value={person} placeholder="Search by name"
            labelTooltip="Type part of a name, or open the list, then pick the person. Only active members of this organisation who are not in the group yet are listed."
            searchSource={source} hasEntriesOnFocus hasClear width="100%"
            emptySearchText="Nobody matches. Only active members who are not in this group yet are listed."
            onChange={(v) => { setPerson(v); setProblem(null); }} />
        </StackItem>
        <Button variant="secondary" icon="plus" disabled={!person} loading={add.isPending} onClick={() => void doAdd()}>Add</Button>
      </HStack>
      {group.members.length ? (
        <PagedRows rows={group.members} what="people">{(shown) => <VStack gap={2}>
          {shown.map((m) => (
            <HStack key={m.user_sub} gap={3} vAlign="center">
              <StackItem size="fill">
                <VStack gap={0.5}>
                  <Text type="body" weight="semibold">{nameOf(m)}</Text>
                  {nameOf(m) !== m.user_sub && <Text type="supporting" color="secondary">{m.user_sub}</Text>}
                </VStack>
              </StackItem>
              <Button variant="ghost" size="sm" aria-label={t('Take {name} out of this group', { name: nameOf(m) })}
                onClick={() => void doRemove(m.user_sub, nameOf(m))}>Take out</Button>
            </HStack>
          ))}
        </VStack>}</PagedRows>
      ) : <EmptyState kind="none" icon="users" title="Nobody in this group" description="Its sets reach nobody until a person is added." />}
    </VStack>
  );
}

function GroupGrants({ group }: { group: AccessGroupDetail }): ReactElement {
  const t = useT();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const { toast } = useToast();
  const changed = useGroupChanged();
  // The API has no search over sets, so the picker offers the first 100.
  const sets = useQuery({ queryKey: ['social-sets', tenant, 'list', null, 100], queryFn: ({ signal }) => socialSetsApi.list({ limit: 100 }, signal) });
  const [pick, setPick] = useState<string | null>(null);
  const [permission, setPermission] = useState<SetPermission>('view');
  const [problem, setProblem] = useState<AccessProblem | null>(null);
  const grant = useMutation({ mutationFn: (v: { setId: string; permission: SetPermission }) => accessGroupsApi.grant(group.id, v.setId, v.permission) });
  const revoke = useMutation({ mutationFn: (setId: string) => accessGroupsApi.revoke(group.id, setId) });
  const granted = new Set(group.grants.map((g) => g.social_set_id));
  const options = (sets.data?.items ?? []).filter((s) => !granted.has(s.id)).map((s) => ({ value: s.id, label: s.name }));
  const permissionOptions = PERMISSIONS.map((p) => ({ value: p, label: PERMISSION_LABEL[p] }));

  const doGrant = async (setId: string, p: SetPermission) => {
    setProblem(null);
    try {
      const g = await grant.mutateAsync({ setId, permission: p });
      setPick(null); changed();
      toast(t('{group}: {permission} on {set}', { group: group.name, permission: t(PERMISSION_LABEL[g.permission].toLowerCase()), set: g.social_set_name }), 'done', 'Posts already scheduled are checked again right before sending.');
    } catch (e) { setProblem(accessProblem(e, t)); }
  };
  const doRevoke = async (setId: string, name: string) => {
    setProblem(null);
    try {
      await revoke.mutateAsync(setId);
      changed();
      toast(t('{group} no longer reaches {set}', { group: group.name, set: name }), 'done');
    } catch (e) { setProblem(accessProblem(e, t)); }
  };

  return (
    <VStack gap={4} data-tour="group-grants">
      <SectionHead title="Social sets this group may use" line="The sets this group can view or publish to."
        info="View lets the people in the group see a set. Publish lets them publish to its accounts. Posts already scheduled are checked again right before sending." />
      <ProblemAlert problem={problem} title="The sets did not change" />
      <HStack gap={2} vAlign="end">
        <StackItem size="fill">
          <Selector label="Give a set" labelTooltip="The social set this group may use. Pick the set, then the permission, then Give." width="100%" value={pick} hasClear placeholder="Pick a social set" onChange={(v) => setPick(v ?? null)} options={options} />
        </StackItem>
        <Selector label="Permission" labelTooltip="View lets the people in the group see the set. Publish lets them publish to it." width={160} value={permission} onChange={(v) => setPermission(v === 'publish' ? 'publish' : 'view')} options={permissionOptions} />
        <Button variant="secondary" icon="plus" disabled={!pick} loading={grant.isPending} onClick={() => pick && void doGrant(pick, permission)}>Give</Button>
      </HStack>
      {group.grants.length ? (
        <PagedRows rows={group.grants} what="social sets">{(shown) => <VStack gap={2}>
          {shown.map((g) => (
            <HStack key={g.social_set_id} gap={3} vAlign="end" wrap="wrap">
              <StackItem size="fill">
                <HStack gap={2} vAlign="center">
                  <Text type="body" weight="semibold">{g.social_set_name}</Text>
                  <Badge variant={g.permission === 'publish' ? 'brand' : 'neutral'}>{PERMISSION_LABEL[g.permission]}</Badge>
                </HStack>
              </StackItem>
              <Selector label="Permission" labelTooltip={t('What this group may do on {name}. View lets people see it, publish lets them publish to it.', { name: g.social_set_name })} width={160} value={g.permission}
                onChange={(v) => { const p: SetPermission = v === 'publish' ? 'publish' : 'view'; if (p !== g.permission) void doGrant(g.social_set_id, p); }} options={permissionOptions} />
              <Button variant="ghost" size="sm" aria-label={t('Take {name} away from this group', { name: g.social_set_name })} onClick={() => void doRevoke(g.social_set_id, g.social_set_name)}>Take away</Button>
            </HStack>
          ))}
        </VStack>}</PagedRows>
      ) : <EmptyState kind="none" icon="globe" title="No sets given" description="The people in this group see no accounts through it yet." />}
    </VStack>
  );
}
