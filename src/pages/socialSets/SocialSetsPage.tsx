import { useState, type ReactElement } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { useSession } from '@/auth/AuthProvider';
import { channelAccountsApi, type ChannelAccountRead } from '@/api/channelAccounts';
import {
  accessGroupsApi, socialAdminApi, socialSetsApi,
  type AccessEventRead, type AccessGroupDetail, type AccessGroupRead, type EventFilter, type PageQuery, type SetPermission, type SocialSetRead,
} from '@/api/socialAccess';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert, EmptyState, ListPager, PageHeader, Tabs } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { PLATFORM_NAME } from '@/components/ui/PlatformLogo';
import { Selector } from '@/components/ui/Selector';
import { useToast } from '@/components/ui/Toast';
import { ProblemText } from '@/pages/publications/publishParts';
import { QueryState } from '@/pages/shared/ui';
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

/** A list the API pages with a cursor: the page number is how many cursors deep we are. */
function useCursorList<T>(key: unknown[], fetch: (q: PageQuery, signal: AbortSignal) => Promise<{ items: T[]; next_cursor: string | null }>) {
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [limit, setLimit] = useState<number>(PAGE_SIZES[0]);
  const cursor = cursors[cursors.length - 1];
  const query = useQuery({ queryKey: [...key, cursor, limit], queryFn: ({ signal }) => fetch({ cursor: cursor ?? undefined, limit }, signal) });
  const next = query.data?.next_cursor ?? null;
  return {
    query, items: query.data?.items ?? [], page: cursors.length, limit, hasMore: !!next,
    toPage: (n: number) => { if (n > cursors.length) { if (next) setCursors([...cursors, next]); } else setCursors(cursors.slice(0, Math.max(1, n))); },
    setLimit: (n: number) => { setLimit(n); setCursors([null]); },
    restart: () => setCursors([null]),
  };
}

export default function SocialSetsPage(): ReactElement {
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const [params, setParams] = useSearchParams();
  const tab: TabId = TAB_IDS.find((t) => t !== 'sets' && t === params.get('tab')) ?? 'sets';
  const [openSet, setOpenSet] = useState<SocialSetRead | 'new' | null>(null);
  const [openGroup, setOpenGroup] = useState<AccessGroupRead | 'new' | null>(null);
  const sets = useCursorList(['social-sets', tenant, 'list'], (q, s) => socialSetsApi.list(q, s));
  const groups = useCursorList(['access-groups', tenant, 'list'], (q, s) => accessGroupsApi.list(q, s));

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
          <>
            <QueryState query={sets.query} what="the social sets">
              {() => sets.items.length
                ? <Table<SocialSetRead> data-tour="social-sets-list" data={sets.items} columns={setColumns(setOpenSet)} idKey="id" density="balanced" dividers="rows" hasHover />
                : <EmptyState icon="globe" title="No social sets yet" description="Make one with New social set, then put connected accounts in it. Nobody can publish to an account that is in no set." />}
            </QueryState>
            {sets.query.isSuccess && (
              <ListPager page={sets.page} pageSize={sets.limit} shown={sets.items.length} hasMore={sets.hasMore} sizes={PAGE_SIZES} what="social sets" onPage={sets.toPage} onPageSize={sets.setLimit} />
            )}
          </>
        ) : (
          <>
            <QueryState query={groups.query} what="the access groups">
              {() => groups.items.length
                ? <Table<AccessGroupRead> data-tour="access-groups-list" data={groups.items} columns={groupColumns(setOpenGroup)} idKey="id" density="balanced" dividers="rows" hasHover />
                : <EmptyState icon="users" title="No access groups yet" description="Make one with New access group, add people to it, and give it view or publish on some sets." />}
            </QueryState>
            {groups.query.isSuccess && (
              <ListPager page={groups.page} pageSize={groups.limit} shown={groups.items.length} hasMore={groups.hasMore} sizes={PAGE_SIZES} what="access groups" onPage={groups.toPage} onPageSize={groups.setLimit} />
            )}
          </>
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
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const limits = useQuery({ queryKey: ['social-limits', tenant], queryFn: ({ signal }) => socialAdminApi.limits(signal) });
  const sets = useQuery({ queryKey: ['social-sets', tenant, 'list', null, 100], queryFn: ({ signal }) => socialSetsApi.list({ limit: 100 }, signal) });
  if (!limits.data) return null;
  const setName = (id: string | null) => (id ? (sets.data?.items.find((s) => s.id === id)?.name ?? 'One set') : null);
  return (
    <VStack gap={3} data-tour="social-limits">
      <Text type="supporting" color="secondary">{limitsLine(limits.data).join(' · ')}</Text>
      {limits.data.overages.map((o) => (
        <Alert key={`${o.limit}-${o.social_set_id ?? ''}`} tone="waiting" title={`${setName(o.social_set_id) ?? LIMIT_NAME[o.limit]}: ${o.used} of ${o.configured}, over by ${o.over_by}`}>
          {`Nothing was deleted; only new additions are refused. ${o.remedy}`}
        </Alert>
      ))}
    </VStack>
  );
}

function HistoryTab(): ReactElement {
  const { context, me } = useSession();
  const tenant = context.tenant.tenant_id;
  const [filter, setFilter] = useState<EventFilter>({});
  // The API has no search over sets or groups, so the filters and names use the first 100 of each.
  const sets = useQuery({ queryKey: ['social-sets', tenant, 'list', null, 100], queryFn: ({ signal }) => socialSetsApi.list({ limit: 100 }, signal) });
  const groups = useQuery({ queryKey: ['access-groups', tenant, 'list', null, 100], queryFn: ({ signal }) => accessGroupsApi.list({ limit: 100 }, signal) });
  const accounts = useQuery({ queryKey: ['accounts', tenant, 'list', null, 100], queryFn: ({ signal }) => channelAccountsApi.list({ limit: 100 }, signal) });
  const events = useCursorList(['social-access-events', tenant, filter], (q, s) => socialAdminApi.events({ ...q, ...filter }, s));
  const names: EventNames = {
    set: (id) => sets.data?.items.find((x) => x.id === id)?.name ?? null,
    group: (id) => groups.data?.items.find((x) => x.id === id)?.name ?? null,
    account: (id) => accounts.data?.items.find((x) => x.id === id)?.name ?? null,
  };
  const who = (e: AccessEventRead) => (e.actor === null ? 'System' : e.actor === me.user_id ? 'You' : e.actor);
  const columns: TableColumn<AccessEventRead>[] = [
    { key: 'occurred_at', header: 'When', width: pixel(150), renderCell: (e) => <Timestamp value={e.occurred_at} format="relative" type="supporting" color="secondary" /> },
    { key: 'action', header: 'What happened', width: proportional(3, { minWidth: 240 }), renderCell: (e) => <Text type="body">{eventText(e, names)}</Text> },
    { key: 'actor', header: 'Who', width: proportional(1, { minWidth: 120 }), renderCell: (e) => <Text type="supporting" color="secondary">{who(e)}</Text> },
  ];
  const change = (next: EventFilter) => { setFilter(next); events.restart(); };
  return (
    <VStack gap={4} data-tour="social-history">
      <HStack gap={3} wrap="wrap" vAlign="end">
        <Selector label="Social set" width={240} value={filter.social_set_id ?? null} hasClear placeholder="Every set"
          onChange={(v) => change({ ...filter, social_set_id: v ?? undefined })} options={(sets.data?.items ?? []).map((x) => ({ value: x.id, label: x.name }))} />
        <Selector label="Access group" width={240} value={filter.group_id ?? null} hasClear placeholder="Every group"
          onChange={(v) => change({ ...filter, group_id: v ?? undefined })} options={(groups.data?.items ?? []).map((x) => ({ value: x.id, label: x.name }))} />
      </HStack>
      <QueryState query={events.query} what="the history">
        {() => events.items.length
          ? <Table<AccessEventRead> data-tour="social-history-list" data={events.items} columns={columns} idKey="id" density="balanced" dividers="rows" />
          : <EmptyState kind="none" icon="clock" title="Nothing recorded" description="Changes to sets, groups and accounts show here, newest first." />}
      </QueryState>
      {events.query.isSuccess && (
        <ListPager page={events.page} pageSize={events.limit} shown={events.items.length} hasMore={events.hasMore} sizes={PAGE_SIZES} what="entries" onPage={events.toPage} onPageSize={events.setLimit} />
      )}
    </VStack>
  );
}

function setColumns(onOpen: (s: SocialSetRead) => void): TableColumn<SocialSetRead>[] {
  return [
    {
      key: 'name', header: 'Social set', width: proportional(3, { minWidth: 220 }),
      renderCell: (s) => (
        <VStack gap={0.5}>
          <Text type="body" weight="semibold">{s.name}</Text>
          {s.description && <Text type="supporting" color="secondary">{s.description}</Text>}
        </VStack>
      ),
    },
    { key: 'account_count', header: 'Accounts', width: pixel(110), renderCell: (s) => <Text type="body">{s.account_count}</Text> },
    { key: 'updated_at', header: 'Changed', width: pixel(130), renderCell: (s) => <Timestamp value={s.updated_at} format="relative" type="supporting" color="secondary" /> },
    {
      key: 'actions', header: <VisuallyHidden>Actions</VisuallyHidden>, width: pixel(110), align: 'end',
      renderCell: (s) => <Button variant="ghost" size="sm" aria-label={`Open ${s.name}`} tip="Rename it and choose its accounts" onClick={() => onOpen(s)}>Open</Button>,
    },
  ];
}

function groupColumns(onOpen: (g: AccessGroupRead) => void): TableColumn<AccessGroupRead>[] {
  return [
    {
      key: 'name', header: 'Access group', width: proportional(3, { minWidth: 220 }),
      renderCell: (g) => (
        <VStack gap={0.5}>
          <Text type="body" weight="semibold">{g.name}</Text>
          {g.description && <Text type="supporting" color="secondary">{g.description}</Text>}
        </VStack>
      ),
    },
    { key: 'member_count', header: 'People', width: pixel(100), renderCell: (g) => <Text type="body">{g.member_count}</Text> },
    { key: 'grant_count', header: 'Sets', width: pixel(90), renderCell: (g) => <Text type="body">{g.grant_count}</Text> },
    {
      key: 'actions', header: <VisuallyHidden>Actions</VisuallyHidden>, width: pixel(110), align: 'end',
      renderCell: (g) => <Button variant="ghost" size="sm" aria-label={`Open ${g.name}`} tip="Rename it, choose its people and its sets" onClick={() => onOpen(g)}>Open</Button>,
    },
  ];
}

/** The name and description form both dialogs share. */
function NameFields({ name, description, errors, onName, onDescription }: {
  name: string; description: string; errors: NameErrors; onName: (v: string) => void; onDescription: (v: string) => void;
}): ReactElement {
  return (
    <VStack gap={4}>
      <TextInput label="Name" value={name} onChange={onName} isRequired status={errors.name ? { type: 'error', message: errors.name } : undefined} statusVariant="detached" />
      <TextInput label="Description" value={description} onChange={onDescription} placeholder="Optional"
        status={errors.description ? { type: 'error', message: errors.description } : undefined} statusVariant="detached" />
    </VStack>
  );
}

/** Saves a name and description; tells the form which field the API refused. */
function useNameForm(initial: { name: string; description: string | null } | null) {
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [errors, setErrors] = useState<NameErrors>({});
  const [problem, setProblem] = useState<AccessProblem | null>(null);
  const changed = name.trim() !== initial?.name || (description.trim() || null) !== initial.description;
  const run = async (save: (body: { name: string; description: string | null }) => Promise<unknown>): Promise<boolean> => {
    const local = checkName(name, description);
    setErrors(local); setProblem(null);
    if (Object.keys(local).length) return false;
    try {
      await save({ name: name.trim(), description: description.trim() || null });
      return true;
    } catch (e) {
      const p = accessProblem(e);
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
      toast(set ? 'Social set saved' : `${form.name.trim()} made`, 'done', set ? undefined : 'Open it to put connected accounts in it.');
      onClose();
    }
  };
  return (
    <Modal open onClose={onClose} size={set ? 'xl' : 'md'} title={set ? set.name : 'New social set'}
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
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const client = useQueryClient();
  const { toast } = useToast();
  const inSet = useCursorList(['social-sets', tenant, 'accounts', set.id], (q, s) => socialSetsApi.accounts(set.id, q, s));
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
  const options = (all.data?.items ?? []).filter((a) => !here.has(a.id)).map((a) => ({ value: a.id, label: `${a.name} (${PLATFORM_NAME[a.channel]})` }));
  const setName = (id: string | null) => (id ? (allSets.data?.items.find((s) => s.id === id)?.name ?? 'another set') : null);

  const doAdd = async () => {
    if (!pick) return;
    setProblem(null);
    const account = all.data?.items.find((a) => a.id === pick);
    try {
      const bound = await add.mutateAsync(pick);
      setPick(null); changed();
      toast(movedNote(account?.name ?? 'The account', setName(bound.moved_from)), 'done');
    } catch (e) { setProblem(accessProblem(e)); }
  };
  const doRemove = async () => {
    if (!removing) return;
    try {
      await remove.mutateAsync(removing.id);
      toast(`${removing.name} taken out of ${set.name}`, 'done', 'It stays connected. Nobody can publish to it until it is in a set.');
      changed();
    } catch (e) { setProblem(accessProblem(e)); }
    setRemoving(null);
  };

  return (
    <VStack gap={4} data-tour="set-accounts">
      <Heading level={3}>Accounts in this set</Heading>
      <ProblemAlert problem={problem} title="The accounts did not change" />
      <HStack gap={2} vAlign="end" wrap="wrap">
        <StackItem size="fill">
          <Selector label="Add an account" width="100%" value={pick} hasClear placeholder="Pick a connected account" onChange={(v) => setPick(v ?? null)} options={options}
            description="An account is in one set only. Adding it here moves it out of its current set." />
        </StackItem>
        <Button variant="secondary" icon="plus" disabled={!pick} loading={add.isPending} onClick={() => void doAdd()}>Add</Button>
      </HStack>
      <QueryState query={inSet.query} what="the accounts in this set">
        {() => inSet.items.length ? (
          <VStack gap={2}>
            {inSet.items.map((a) => (
              <HStack key={a.id} gap={3} vAlign="center">
                <StackItem size="fill">
                  <VStack gap={0.5}>
                    <Text type="body" weight="semibold">{a.name}</Text>
                    <Text type="supporting" color="secondary">{PLATFORM_NAME[a.channel]}</Text>
                  </VStack>
                </StackItem>
                <Button variant="ghost" size="sm" aria-label={`Take ${a.name} out of this set`} onClick={() => setRemoving(a)}>Take out</Button>
              </HStack>
            ))}
          </VStack>
        ) : <EmptyState kind="none" icon="globe" title="No accounts in this set" description="Nobody can publish through this set until it holds an account." />}
      </QueryState>
      {inSet.query.isSuccess && (inSet.page > 1 || inSet.hasMore) && (
        <ListPager page={inSet.page} pageSize={inSet.limit} shown={inSet.items.length} hasMore={inSet.hasMore} sizes={PAGE_SIZES} what="accounts" onPage={inSet.toPage} onPageSize={inSet.setLimit} />
      )}
      <AlertDialog isOpen={!!removing} onOpenChange={(o) => { if (!o) setRemoving(null); }} title={`Take ${removing?.name ?? 'this account'} out of ${set.name}?`}
        description="The account stays connected and keeps its history. Nobody can publish to it until it is in a set again. Posts already scheduled to it are checked again before they are sent."
        actionLabel="Take out" isActionLoading={remove.isPending} onAction={() => void doRemove()} />
    </VStack>
  );
}

/* ---------- Access group ---------- */

function GroupDialog({ group, onClose, onCreated }: { group: AccessGroupRead | null; onClose: () => void; onCreated: () => void }): ReactElement {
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
      toast(group ? 'Access group saved' : `${form.name.trim()} made`, 'done', group ? undefined : 'Open it to add people and give it sets.');
      onClose();
    }
  };
  return (
    <Modal open onClose={onClose} size={group ? 'xl' : 'md'} title={group ? group.name : 'New access group'}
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

function GroupMembers({ group }: { group: AccessGroupDetail }): ReactElement {
  const { toast } = useToast();
  const changed = useGroupChanged();
  const [userSub, setUserSub] = useState('');
  const [problem, setProblem] = useState<AccessProblem | null>(null);
  const add = useMutation({ mutationFn: (sub: string) => accessGroupsApi.addMember(group.id, sub) });
  const remove = useMutation({ mutationFn: (sub: string) => accessGroupsApi.removeMember(group.id, sub) });
  const doAdd = async () => {
    const sub = userSub.trim();
    if (!sub) return;
    setProblem(null);
    try {
      const m = await add.mutateAsync(sub);
      setUserSub(''); changed();
      toast(`${m.display_name ?? m.user_sub} added to ${group.name}`, 'done');
    } catch (e) { setProblem(accessProblem(e)); }
  };
  const doRemove = async (sub: string, name: string) => {
    setProblem(null);
    try {
      await remove.mutateAsync(sub);
      changed();
      toast(`${name} taken out of ${group.name}`, 'done');
    } catch (e) { setProblem(accessProblem(e)); }
  };
  return (
    <VStack gap={4} data-tour="group-members">
      <Heading level={3}>People</Heading>
      <ProblemAlert problem={problem} title="The people did not change" />
      <HStack gap={2} vAlign="end" wrap="wrap">
        <StackItem size="fill">
          {/* The API has no list of the organisation's members yet, so the person is added by their sign-in id. */}
          <TextInput label="Add a person by their user id" value={userSub} onChange={setUserSub} placeholder="Their sign-in user id"
            description="An active member of this organisation. Being in a group never adds a role." />
        </StackItem>
        <Button variant="secondary" icon="plus" disabled={!userSub.trim()} loading={add.isPending} onClick={() => void doAdd()}>Add</Button>
      </HStack>
      {group.members.length ? (
        <VStack gap={2}>
          {group.members.map((m) => (
            <HStack key={m.user_sub} gap={3} vAlign="center">
              <StackItem size="fill">
                <VStack gap={0.5}>
                  <Text type="body" weight="semibold">{m.display_name ?? m.user_sub}</Text>
                  <Text type="supporting" color="secondary">{m.user_sub}</Text>
                </VStack>
              </StackItem>
              <Button variant="ghost" size="sm" aria-label={`Take ${m.display_name ?? m.user_sub} out of this group`}
                onClick={() => void doRemove(m.user_sub, m.display_name ?? m.user_sub)}>Take out</Button>
            </HStack>
          ))}
        </VStack>
      ) : <EmptyState kind="none" icon="users" title="Nobody in this group" description="Its sets reach nobody until a person is added." />}
    </VStack>
  );
}

function GroupGrants({ group }: { group: AccessGroupDetail }): ReactElement {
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
      toast(`${group.name}: ${PERMISSION_LABEL[g.permission].toLowerCase()} on ${g.social_set_name}`, 'done', 'Posts already scheduled are checked again right before sending.');
    } catch (e) { setProblem(accessProblem(e)); }
  };
  const doRevoke = async (setId: string, name: string) => {
    setProblem(null);
    try {
      await revoke.mutateAsync(setId);
      changed();
      toast(`${group.name} no longer reaches ${name}`, 'done');
    } catch (e) { setProblem(accessProblem(e)); }
  };

  return (
    <VStack gap={4} data-tour="group-grants">
      <Heading level={3}>Social sets this group may use</Heading>
      <ProblemAlert problem={problem} title="The sets did not change" />
      <HStack gap={2} vAlign="end" wrap="wrap">
        <StackItem size="fill">
          <Selector label="Give a set" width="100%" value={pick} hasClear placeholder="Pick a social set" onChange={(v) => setPick(v ?? null)} options={options} />
        </StackItem>
        <Selector label="Permission" width={160} value={permission} onChange={(v) => setPermission(v === 'publish' ? 'publish' : 'view')} options={permissionOptions} />
        <Button variant="secondary" icon="plus" disabled={!pick} loading={grant.isPending} onClick={() => pick && void doGrant(pick, permission)}>Give</Button>
      </HStack>
      {group.grants.length ? (
        <VStack gap={2}>
          {group.grants.map((g) => (
            <HStack key={g.social_set_id} gap={3} vAlign="center" wrap="wrap">
              <StackItem size="fill">
                <HStack gap={2} vAlign="center">
                  <Text type="body" weight="semibold">{g.social_set_name}</Text>
                  <Badge variant={g.permission === 'publish' ? 'brand' : 'neutral'}>{PERMISSION_LABEL[g.permission]}</Badge>
                </HStack>
              </StackItem>
              <Selector label={`Permission on ${g.social_set_name}`} isLabelHidden width={160} value={g.permission}
                onChange={(v) => { const p: SetPermission = v === 'publish' ? 'publish' : 'view'; if (p !== g.permission) void doGrant(g.social_set_id, p); }} options={permissionOptions} />
              <Button variant="ghost" size="sm" aria-label={`Take ${g.social_set_name} away from this group`} onClick={() => void doRevoke(g.social_set_id, g.social_set_name)}>Take away</Button>
            </HStack>
          ))}
        </VStack>
      ) : <EmptyState kind="none" icon="globe" title="No sets given" description="The people in this group see no accounts through it yet." />}
    </VStack>
  );
}
