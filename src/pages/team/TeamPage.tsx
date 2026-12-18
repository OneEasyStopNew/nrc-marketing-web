import { useMemo, useState, type ReactElement } from 'react';
import { RolesLine, roleNames } from '@/components/layout/AppLayout';
import { CheckboxList, CheckboxListItem } from '@astryxdesign/core/CheckboxList';
import { Table, pixel, proportional, useTableSortable, type TableColumn } from '@astryxdesign/core/Table';
import { Selector } from '@/components/ui/Selector';
import { Text } from '@/components/ui/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { Avatar } from '@astryxdesign/core/Avatar';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { TextInput } from '@/components/ui/fields';
import { useSession } from '@/auth/AuthProvider';
import { fieldMessagesOf, isApiError } from '@/api/errors';
import { workspaceApi, type Member } from '@/api/workspace';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { InfoTip } from '@/components/ui/InfoTip';
import { TERMS } from '@/config/help';
import { Icon } from '@/components/ui/Icon';
import { EmptyState, ListArea, ListPager, PageHeader, Tabs } from '@/components/ui/Misc';
import { ListFilters, useListSearch } from '@/components/ui/ListFilters';
import { useUrlList, type SortEntry } from '@/lib/listState';
import { Modal } from '@/components/ui/Overlay';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/context/LanguageContext';
import { useMembers, useWorkspaceMutation } from '@/pages/shared/queries';
import { InDevelopment, QueryState, ROLE_LABEL, useInDevelopment } from '@/pages/shared/ui';

import {
  isRole, isTeamStatus, teamCounts, teamPage, TEAM_DEFAULT_SORT, TEAM_FILTER_KEYS, TEAM_ROLES, TEAM_SORTS,
  type Role, type TeamSort, type TeamStatus,
} from './teamList';

const ROLES: { value: Role; description: string }[] = [
  { value: 'creator', description: 'Writes posts, validates them and generates images.' },
  { value: 'reviewer', description: 'Validates and approves or rejects posts. Cannot approve their own.' },
  { value: 'policy_admin', description: 'Drafts, activates and retires policy rules.' },
  { value: 'publisher', description: 'Connects accounts and schedules approved posts.' },
  { value: 'admin', description: 'Manages this team and its roles. Does not approve, publish or edit rules.' },
];

const STATUS_BADGE: Record<Member['status'], { label: string; tone: 'done' | 'waiting' | 'blocked' }> = {
  ACTIVE: { label: 'Active', tone: 'done' },
  INVITED: { label: 'Invited', tone: 'waiting' },
  SUSPENDED: { label: 'Suspended', tone: 'blocked' },
};

/**
 * Team: who can work in this organisation's Marketing area and with which
 * roles. Sign-in itself is handled by the identity provider; this page only
 * manages roles inside the tenant.
 */
export default function TeamPage(): ReactElement {
  const t = useT();
  const teamInDev = useInDevelopment('team');
  // The API has the list but not inviting or changing roles yet, so real builds show the team to read only.
  const viewOnly = useInDevelopment('teamManage');
  // Not fetched while team management is in development: the backend has no /members yet.
  const members = useMembers(!teamInDev);
  // The tab, role, sort and page live in the address; the typed search stays on the page.
  const list = useUrlList({ filters: TEAM_FILTER_KEYS, sorts: TEAM_SORTS, defaultSort: TEAM_DEFAULT_SORT });
  const { setPage, setSort, setFilters } = list;
  const filter: TeamStatus = isTeamStatus(list.filters.status) ? list.filters.status : 'ACTIVE';
  const role = isRole(list.filters.role) ? list.filters.role : undefined;
  const { search, setSearch, settled } = useListSearch(setPage);
  const [dialog, setDialog] = useState<Member | 'new' | null>(null);
  const all = useMemo(() => members.data ?? [], [members.data]);
  const counts = useMemo(() => teamCounts(all, { role, search: settled }), [all, role, settled]);
  const page = useMemo(() => teamPage(all, { status: filter, role, search: settled, sort: list.sort, page: list.page, pageSize: list.pageSize }),
    [all, filter, role, settled, list.sort, list.page, list.pageSize]);
  const sortPlugin = useTableSortable<Member>({ sort: [list.sort], onSortChange: (st) => setSort(asTeamSort(st[0])), allowUnsortedState: false });
  const plugins = useMemo(() => ({ sort: sortPlugin }), [sortPlugin]);
  const filtered = !!role || !!search;

  // Team management is in no ticket yet (config/inDevelopment.ts).
  if (teamInDev) {
    return (
      <VStack gap={8}>
        <PageHeader title="Team" description="Who works in Marketing for this organisation, and what each person may do." />
        <InDevelopment feature="Team management" description="Inviting people and setting their roles is being built and will be available soon." />
      </VStack>
    );
  }

  return (
    <VStack gap={8}>
      <PageHeader title="Team" description="Who works in Marketing for this organisation, and what each person may do."
        actions={<Button variant="primary" icon="plus" data-tour="invite-person" tip="Add a person and choose their roles. They get an email with a sign-in link." onClick={() => setDialog('new')}>Invite someone</Button>} />
      <VStack gap={4}>
        <Tabs<TeamStatus> data-tour="team-tabs" value={filter} onChange={(v) => setFilters({ status: v === 'ACTIVE' ? undefined : v })} tabs={[
          { id: 'ACTIVE', label: 'Active', count: counts.ACTIVE },
          // The API says only whether a person is active, so real builds have two tabs.
          ...(viewOnly ? [] : [{ id: 'INVITED' as const, label: 'Invited', count: counts.INVITED }]),
          { id: 'SUSPENDED', label: viewOnly ? 'Not active' : 'Suspended', count: counts.SUSPENDED },
        ]} />
        <ListFilters data-tour="team-search" active={role ? 1 : 0}
          onClear={filtered ? () => { setSearch(''); setFilters({ role: undefined }); } : undefined}
          search={<TextInput label="Search people" plain type="search" placeholder={viewOnly ? 'Name' : 'Name or email'} value={search} onChange={setSearch} hasClear
            startIcon={<Icon name="search" />} />}>
          <Selector label="Role" plain width="100%" value={role ?? null} hasClear placeholder="Any role"
            onChange={(v) => setFilters({ role: isRole(v ?? undefined) ? (v ?? undefined) : undefined })}
            options={TEAM_ROLES.map((r) => ({ value: r, label: t(ROLE_LABEL[r]) }))} />
        </ListFilters>
        <QueryState query={members} what="the team">
          {() => page.items.length
            ? (
              <ListArea
                pager={<ListPager page={page.page} pageSize={page.page_size} total={page.total} what="people" onPage={setPage} onPageSize={list.setPageSize} />}>
                <Table<Member> data-tour="team-list" data={page.items} columns={columns((m) => setDialog(m), viewOnly, t)} idKey="user_id" density="balanced" dividers="rows" hasHover plugins={plugins} />
              </ListArea>
            )
            : <EmptyState icon="users" data-tour="team-list" title={filtered ? 'Nobody matches' : 'Nobody here'} description={filtered ? 'Change or clear the search and the role.' : undefined}
                action={filtered ? <Button variant="secondary" onClick={() => { setSearch(''); setFilters({ role: undefined }); }}>Clear filters</Button> : undefined} />}
        </QueryState>
      </VStack>
      {dialog && (viewOnly && dialog === 'new'
        ? <InviteInDevelopment onClose={() => setDialog(null)} />
        : <MemberDialog member={dialog === 'new' ? null : dialog} onClose={() => setDialog(null)} />)}
    </VStack>
  );
}

const asTeamSort = (e: { sortKey: string; direction: SortEntry['direction'] } | undefined): SortEntry<TeamSort> | undefined =>
  e && (TEAM_SORTS as readonly string[]).includes(e.sortKey) ? { sortKey: e.sortKey as TeamSort, direction: e.direction } : undefined;

function columns(onEdit: (m: Member) => void, viewOnly: boolean, t: ReturnType<typeof useT>): TableColumn<Member>[] {
  // To read only: the API sends no email, two-step sign-in or last-active time, and has no way to change roles.
  const cols: TableColumn<Member>[] = [
    {
      key: 'name', header: t('Person'), width: proportional(2, { minWidth: 220 }), sortable: true,
      renderCell: (m) => (
        <HStack gap={3} vAlign="center">
          <Avatar name={m.name} size="sm" />
          <VStack gap={0.5}>
            <Text type="body" weight="semibold">{m.name}</Text>
            {m.email && <Text type="supporting" color="secondary">{m.email}</Text>}
          </VStack>
        </HStack>
      ),
    },
    {
      key: 'roles', header: <HStack gap={1} vAlign="center">{t('Roles')}<InfoTip text={TERMS.team.roles.meaning} label={t('What "{label}" means', { label: t('Roles') })} /></HStack>, width: proportional(2, { minWidth: 200 }),
      // One line for every person, main role first, the rest behind Read more, so rows stay the same height (14 Dec 2026).
      renderCell: (m) => <RolesLine roles={roleNames(m.roles)} />,
    },
    { key: 'status', header: t('Status'), width: pixel(110), renderCell: (m) => <Badge variant={STATUS_BADGE[m.status].tone}>{viewOnly && m.status === 'SUSPENDED' ? 'Not active' : STATUS_BADGE[m.status].label}</Badge> },
    { key: 'mfa', header: <HStack gap={1} vAlign="center">{t('Two-step sign-in')}<InfoTip text={TERMS.team.twoStep.meaning} label={t('What "{label}" means', { label: t('Two-step sign-in') })} /></HStack>, width: pixel(170), renderCell: (m) => <Text type="body" color={m.mfa ? 'primary' : 'secondary'}>{m.mfa == null ? t('Not known') : m.mfa ? t('On') : t('Off')}</Text> },
    { key: 'last_active_at', header: t('Last active'), width: pixel(130), sortable: true, renderCell: (m) => (m.last_active_at ? <Timestamp value={m.last_active_at} format="relative" type="supporting" color="secondary" /> : <Text type="supporting" color="secondary">{t('Never')}</Text>) },
    {
      key: 'actions', header: <VisuallyHidden>{t('Actions')}</VisuallyHidden>, width: pixel(110), align: 'end',
      renderCell: (m) => <Button variant="ghost" size="sm" data-tour="change-roles" tip="Change what this person may do" aria-label={t('Change roles for {name}', { name: m.name })} onClick={() => onEdit(m)}>Roles</Button>,
    },
  ];
  return viewOnly ? cols.filter((c) => !['mfa', 'last_active_at', 'actions'].includes(String(c.key))) : cols;
}

/**
 * "Invite someone" while the API cannot invite yet (POST /members, config/inDevelopment.ts teamManage):
 * the button is there, and its card says the feature is being built (Praneeth, 15 Dec 2026).
 */
function InviteInDevelopment({ onClose }: { onClose: () => void }): ReactElement {
  return (
    <Modal open onClose={onClose} title="Invite someone" footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      <InDevelopment feature="Inviting people" description="Inviting someone and choosing their roles is being built and will be available soon. Until then, ask an administrator to add the person." />
    </Modal>
  );
}

function MemberDialog({ member, onClose }: { member: Member | null; onClose: () => void }) {
  const { toast } = useToast();
  const t = useT();
  const { context } = useSession();
  const [name, setName] = useState(member?.name ?? '');
  const [email, setEmail] = useState(member?.email ?? '');
  const [roles, setRoles] = useState<Role[]>(member?.roles ?? ['creator']);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const invite = useWorkspaceMutation((b: { name: string; email: string; roles: Role[] }) => workspaceApi.invite(b), ['members']);
  const update = useWorkspaceMutation((id: string, r: Role[]) => workspaceApi.updateRoles(id, r), ['members']);
  const busy = invite.isPending || update.isPending;

  const submit = async () => {
    const local: Record<string, string> = {};
    if (!member && !name.trim()) local.name = t('Enter their name.');
    if (!member && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) local.email = t('Enter a valid email address.');
    if (!roles.length) local.roles = t('Choose at least one role.');
    setErrors(local);
    if (Object.keys(local).length) return;
    try {
      if (member) {
        await update.mutateAsync([member.user_id, roles]);
        toast(t('Roles updated for {name}', { name: member.name }), 'done', 'The change applies the next time they load a page.');
      } else {
        const m = await invite.mutateAsync([{ name: name.trim(), email: email.trim(), roles }]);
        toast(t('{name} invited', { name: m.name }), 'done', 'They get an email with a sign-in link.');
      }
      onClose();
    } catch (e) {
      const f = fieldMessagesOf(e);
      if (Object.keys(f).length) setErrors(f);
      else toast(isApiError(e) ? e.message : 'The change could not be saved', 'blocked');
    }
  };

  return (
    <Modal open onClose={onClose} title={member ? t('Roles for {name}', { name: member.name }) : t('Invite someone')}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>{member ? 'Save roles' : 'Send invitation'}</Button>
        </>
      )}>
      <VStack gap={5}>
        {!member && (
          <>
            <TextInput label="Name" plain value={name} onChange={(v) => { setName(v); setErrors((e) => ({ ...e, name: '' })); }} isRequired
              status={errors.name ? { type: 'error', message: errors.name } : undefined} statusVariant="detached" />
            <TextInput label="Work email" labelTooltip={t('The email they use at work. They sign in with their {org} account.', { org: context.tenant.name })} type="email" value={email} onChange={(v) => { setEmail(v); setErrors((e) => ({ ...e, email: '' })); }} isRequired
              placeholder="name@organisation.org"
              status={errors.email ? { type: 'error', message: errors.email } : undefined} statusVariant="detached" />
          </>
        )}
        <CheckboxList label={t('Roles')} value={roles} onChange={(v) => { setRoles(v as Role[]); setErrors((e) => ({ ...e, roles: '' })); }}
          status={errors.roles ? { type: 'error', message: errors.roles } : undefined}>
          {ROLES.map((r) => <CheckboxListItem key={r.value} value={r.value} label={t(ROLE_LABEL[r.value])} description={t(r.description)} />)}
        </CheckboxList>
      </VStack>
    </Modal>
  );
}
