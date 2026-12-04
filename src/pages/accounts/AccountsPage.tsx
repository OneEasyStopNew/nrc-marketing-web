import { useMemo, useState, type ReactElement } from 'react';
import { PLATFORM_NAME, PlatformLogo } from '@/components/ui/PlatformLogo';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Popover } from '@astryxdesign/core/Popover';
import { List, ListItem } from '@astryxdesign/core/List';
import { Selector } from '@/components/ui/Selector';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { useAuth } from '@/auth/AuthProvider';
import { fieldMessagesOf, isApiError } from '@/api/errors';
import { AccountState, SocialChannel, workspaceApi, type RequiredField, type SocialAccount, type SocialSet } from '@/api/workspace';
import { Button } from '@/components/ui/Button';
import { Card, CardFoot } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { InfoTip } from '@/components/ui/InfoTip';
import { TERMS } from '@/config/help';
import { Alert, EmptyState, ListPager, PageHeader, ProgressBar } from '@/components/ui/Misc';
import { Icon } from '@/components/ui/Icon';
import { ListFilters, useListSearch } from '@/components/ui/ListFilters';
import { pageOf, useUrlList } from '@/lib/listState';
import { Modal } from '@/components/ui/Overlay';
import { useToast } from '@/components/ui/Toast';
import { fmtDateTime } from '@/lib/utils';
import { useAccounts, useSocialSets, useWorkspaceMutation } from '@/pages/shared/queries';
import { AccountBadge, accountWord, InDevelopment, QueryState, SectionTitle, useInDevelopment } from '@/pages/shared/ui';

export const FIELD_LABEL: Record<RequiredField, string> = { title: 'Title', privacy: 'Privacy setting', ai_disclosure: 'AI-content answer' };

/**
 * Connected accounts (NRC-24, eight networks NRC-39): the accounts Marketing
 * may post to, grouped by social set (a brand or region), with what each
 * account can do and what needs fixing. Tokens never reach the browser;
 * connecting goes through the backend's sign-in flow (simulated here).
 */
export default function AccountsPage(): ReactElement {
  const accountsInDev = useInDevelopment('accounts');
  const { can } = useAuth();
  // Not fetched while connected accounts are in development: the backend has no /accounts yet.
  const accounts = useAccounts(!accountsInDev);
  const sets = useSocialSets(!accountsInDev);
  const [connecting, setConnecting] = useState<string | null>(null);
  const manage = can('publication:manage');
  // The set, network and status filters and the page live in the address; the typed search stays on the page.
  const list = useUrlList({ filters: ACCOUNT_FILTER_KEYS, sorts: ['name'], defaultSort: { sortKey: 'name', direction: 'ascending' } });
  const { setPage, setFilters } = list;
  const { search, setSearch, settled } = useListSearch(setPage);
  const f = list.filters;
  const network = SocialChannel.safeParse(f.network).data;
  const state = AccountState.safeParse(f.state).data;
  const narrowed = !!network || !!state || !!settled.trim();
  const matching = useMemo(() => {
    const words = settled.trim().toLowerCase();
    return (accounts.data ?? []).filter((a) => (!network || a.channel === network) && (!state || a.state === state)
      && (!words || `${a.name} ${a.handle}`.toLowerCase().includes(words)));
  }, [accounts.data, network, state, settled]);
  // Sets with no matching account are left out while an account filter is set; the set filter shows one set.
  const shownSets = useMemo(() => (sets.data ?? []).filter((s) => (!f.set || s.social_set_id === f.set)
    && (!narrowed || matching.some((a) => a.social_set_id === s.social_set_id))), [sets.data, f.set, narrowed, matching]);
  const setsPage = pageOf(shownSets, list.page, SETS_PER_PAGE);
  const filtered = !!f.set || narrowed || !!search;
  const clearFilters = (): void => { setSearch(''); setFilters({ set: undefined, network: undefined, state: undefined }); };

  if (accountsInDev) {
    return (
      <VStack gap={8}>
        <PageHeader title="Connected accounts" description="The pages and profiles Marketing may post to. Access tokens stay on the server." />
        <InDevelopment feature="Connected accounts" description="Connecting social accounts is being built and will be available soon." />
      </VStack>
    );
  }

  return (
    <VStack gap={8}>
      <PageHeader title="Connected accounts" description="The pages and profiles Marketing may post to, by social set. Access tokens stay on the server."
        actions={manage ? <Button variant="primary" icon="plus" data-tour="connect-account" onClick={() => setConnecting('')}>Connect an account</Button> : undefined} />
      {accounts.data && sets.data && <Summary accounts={accounts.data} sets={sets.data.length} />}
      <ListFilters data-tour="accounts-filters" active={[f.set, network, state].filter(Boolean).length}
        onClear={filtered ? clearFilters : undefined}
        search={<TextInput label="Search accounts" type="search" placeholder="Page or profile name" value={search} onChange={setSearch} hasClear
          startIcon={<Icon name="search" />} />}>
        {(sets.data?.length ?? 0) > 1 && (
          <Selector label="Social set" width="100%" value={f.set ?? null} hasClear placeholder="Every social set"
            onChange={(v) => setFilters({ set: v ?? undefined })}
            options={(sets.data ?? []).map((s) => ({ value: s.social_set_id, label: s.name }))} />
        )}
        <Selector label="Network" width="100%" value={network ?? null} hasClear placeholder="Every network"
          onChange={(v) => setFilters({ network: v ?? undefined })}
          options={SocialChannel.options.map((c) => ({ value: c, label: PLATFORM_NAME[c] }))} />
        <Selector label="Status" width="100%" value={state ?? null} hasClear placeholder="Any status"
          onChange={(v) => setFilters({ state: v ?? undefined })}
          options={AccountState.options.map((s) => ({ value: s, label: accountWord(s) }))} />
      </ListFilters>
      <QueryState query={sets} what="social sets"
        empty={<EmptyState icon="globe" title="No social sets" description="An administrator creates a social set (a brand or region) before accounts are connected." />}>
        {() => setsPage.items.length ? (
          <VStack gap={10}>
            {setsPage.items.map((s) => (
              <SetSection key={s.social_set_id} set={s} accounts={matching.filter((a) => a.social_set_id === s.social_set_id)}
                loading={accounts.isPending} manage={manage} onConnect={() => setConnecting(s.social_set_id)} />
            ))}
            <ListPager page={setsPage.page} pageSize={SETS_PER_PAGE} total={setsPage.total} sizes={[SETS_PER_PAGE]} what="social sets"
              onPage={setPage} onPageSize={() => undefined} />
          </VStack>
        ) : (
          <EmptyState icon="globe" title="No accounts match" description="Try another search, network or status."
            action={<Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button>} />
        )}
      </QueryState>
      {connecting != null && sets.data && <ConnectDialog sets={sets.data} initialSet={connecting} onClose={() => setConnecting(null)} />}
    </VStack>
  );
}

/** The address keys of the filters: a social set, a network and an account status. */
const ACCOUNT_FILTER_KEYS = ['set', 'network', 'state'] as const;
/** Each set can hold many accounts, so a page holds a few sets. */
const SETS_PER_PAGE = 5;

/** Accounts that cannot take a post until someone fixes them. */
const CANT_POST: ReadonlySet<AccountState> = new Set(['PERMISSION_MISSING', 'PENDING_APP_REVIEW', 'EXPIRED', 'REVOKED']);

/** The numbers above the sets: how many accounts there are and how many can take a post now. */
function Summary({ accounts, sets }: { accounts: SocialAccount[]; sets: number }) {
  const connected = accounts.filter((a) => a.state === 'CONNECTED');
  const stats = [
    { label: 'Accounts', value: accounts.length, note: `in ${sets} social ${sets === 1 ? 'set' : 'sets'}`, info: TERMS.accounts.socialSet.meaning },
    { label: 'Ready to post', value: connected.filter((a) => a.publish_mode === 'API').length, note: 'sent by Marketing', info: TERMS.accounts.readyToPost.meaning },
    { label: 'By hand', value: connected.filter((a) => a.publish_mode === 'MANUAL').length, note: 'no publishing API', info: TERMS.accounts.byHand.meaning },
    { label: 'Test only', value: accounts.filter((a) => a.state === 'TEST_ONLY').length, note: 'only test users see posts', info: TERMS.accounts.testOnly.meaning },
    { label: "Can't post", value: accounts.filter((a) => CANT_POST.has(a.state)).length, note: 'need a fix', info: TERMS.accounts.cantPost.meaning },
  ];
  return (
    <section aria-label="Summary" data-tour="accounts-summary">
      <AxCard padding={5}>
        <Grid columns={{ minWidth: 120, repeat: 'fit' }} gap={5}>
          {stats.map((st) => (
            <VStack key={st.label} gap={1}>
              <HStack gap={1} vAlign="center">
                <Text type="label" color="secondary">{st.label}</Text>
                <InfoTip text={st.info} label={`What "${st.label}" means`} />
              </HStack>
              <Text type="display-3" hasTabularNumbers>{st.value}</Text>
              <Text type="supporting" color="secondary">{st.note}</Text>
            </VStack>
          ))}
        </Grid>
      </AxCard>
    </section>
  );
}

function SetSection({ set: s, accounts, loading, manage, onConnect }: {
  set: SocialSet; accounts: SocialAccount[]; loading: boolean; manage: boolean; onConnect: () => void;
}) {
  const full = s.account_count >= s.account_limit;
  const over = s.account_count > s.account_limit;
  return (
    <section aria-label={s.name} data-tour="social-set">
      <VStack gap={4}>
        <SectionTitle title={s.name}
          description={`${s.region} · used by ${s.access_groups.join(', ') || 'nobody yet'}`}
          actions={(
            <>
              <Grid columns={{ minWidth: 100 }}>
                <ProgressBar value={Math.min(s.account_count, s.account_limit)} max={s.account_limit} tone={over ? 'blocked' : 'brand'} ariaLabel={`${s.name}: ${s.account_count} of ${s.account_limit} accounts`} />
              </Grid>
              <Text type="supporting" weight="semibold" hasTabularNumbers>{s.account_count} of {s.account_limit} accounts</Text>
              {over && <Badge variant="blocked">Over the limit</Badge>}
              {manage && !full && <Button variant="secondary" size="sm" icon="plus" onClick={onConnect} tip={`Add an account to ${s.name}`}>Connect to this set</Button>}
            </>
          )} />
        {over && <Alert tone="waiting">No account can be added to this set until one is disconnected or an administrator raises the limit. Nothing was removed and history is kept.</Alert>}
        {full && !over && <Text type="supporting" color="secondary">This set is at its limit. Disconnect an account, or ask an administrator to raise the limit, to add another.</Text>}
        {loading ? null : accounts.length
          ? <Grid columns={{ minWidth: 300, repeat: 'fill' }} gap={4}>{accounts.map((a) => <AccountCard key={a.account_id} account={a} manage={manage} />)}</Grid>
          : <EmptyState icon="globe" title="No accounts in this set" description="Connect an account to post to it." />}
      </VStack>
    </section>
  );
}

function AccountCard({ account: a, manage }: { account: SocialAccount; manage: boolean }) {
  const { toast } = useToast();
  const [confirm, setConfirm] = useState(false);
  const reconnect = useWorkspaceMutation((id: string) => workspaceApi.reconnectAccount(id), ['accounts', 'social-sets']);
  const disconnect = useWorkspaceMutation((id: string) => workspaceApi.disconnectAccount(id), ['accounts', 'social-sets']);
  const healthy = a.state === 'CONNECTED' || a.state === 'TEST_ONLY';

  const doReconnect = () => {
    void (async () => {
      try { await reconnect.mutateAsync([a.account_id]); toast(`${a.name} reconnected`, 'done'); }
      catch (e) { toast(isApiError(e) ? e.message : 'Could not reconnect', 'blocked'); }
    })();
  };

  return (
    <Card aria-label={`${a.name}, ${PLATFORM_NAME[a.channel]}`} data-tour="account-card">
      <HStack gap={3} vAlign="center">
        <PlatformLogo platform={a.channel} size={24} />
        <StackItem size="fill">
          <VStack gap={0}>
            <Heading level={3}>{a.name}</Heading>
            <Text type="supporting" color="secondary">{PLATFORM_NAME[a.channel]} · {a.handle}</Text>
          </VStack>
        </StackItem>
      </HStack>
      <HStack><AccountBadge value={a.state} /></HStack>
      {a.state_reason && (
        <Alert tone={healthy ? 'info' : 'blocked'} title={a.state_reason}
          action={manage && !healthy ? <Button variant="secondary" size="sm" loading={reconnect.isPending} data-tour="reconnect" onClick={doReconnect} tip={`Sign in to ${PLATFORM_NAME[a.channel]} again to renew the app's access`}>Reconnect</Button> : undefined} />
      )}
      <VStack gap={2}>
        <HStack gap={1} vAlign="center">
          <Text type="label" color="secondary">Can post</Text>
          <InfoTip text={TERMS.accounts.canPost.meaning} label={`What "Can post" means for ${a.name}`} />
        </HStack>
        {a.formats.length
          ? <HStack gap={2} wrap="wrap">{a.formats.map((f) => <Token key={f} label={f} size="sm" />)}</HStack>
          : <Text color="secondary">Nothing until fixed</Text>}
      </VStack>
      <MetadataList columns={2}>
        <MetadataListItem label="Caption limit">{a.caption_max != null ? `${a.caption_max} characters` : 'No caption'}</MetadataListItem>
        <MetadataListItem label="Access expires">{a.expires_at ? fmtDateTime(a.expires_at) : 'Not set'}</MetadataListItem>
        <MetadataListItem label="Posting">{a.publish_mode === 'MANUAL' ? 'By hand: no publishing API' : 'Sent by Marketing'}</MetadataListItem>
        <MetadataListItem label="Connected">{a.connected_by} · {fmtDateTime(a.connected_at)}</MetadataListItem>
      </MetadataList>
      {a.required_fields.length > 0 && (
        <MetadataList label={{ position: 'top' }}>
          <MetadataListItem label="Needs with each post">{a.required_fields.map((f) => FIELD_LABEL[f]).join(', ')}</MetadataListItem>
        </MetadataList>
      )}
      <CardFoot>
        <StackItem size="fill">
          <Popover label={`Permissions for ${a.name}`} content={(
            <VStack gap={2}>
              <Text type="label">Permissions granted</Text>
              <Text type="supporting" color="secondary">{TERMS.accounts.permissions.meaning}</Text>
              {a.permissions.length
                ? <VStack gap={1}>{a.permissions.map((p) => <Text key={p}>{p}</Text>)}</VStack>
                : <Text color="secondary">None granted</Text>}
            </VStack>
          )}>
            <Link label={`Permissions for ${a.name}`}>Permissions</Link>
          </Popover>
        </StackItem>
        {manage && <Button variant="ghost" size="sm" data-tour="disconnect" onClick={() => setConfirm(true)} tip="Stop Marketing posting to this account. You confirm first.">Disconnect</Button>}
      </CardFoot>
      <AlertDialog isOpen={confirm} onOpenChange={setConfirm} title={`Disconnect ${a.name}?`}
        description="Marketing will no longer be able to post to it. Posts already live stay live and history is kept; scheduled posts must be cancelled first."
        actionLabel="Disconnect" isActionLoading={disconnect.isPending}
        onAction={async () => {
          try { await disconnect.mutateAsync([a.account_id]); setConfirm(false); toast(`${a.name} disconnected`, 'done'); }
          catch (e) { setConfirm(false); toast(isApiError(e) ? e.message : 'Could not disconnect', 'blocked'); }
        }} />
    </Card>
  );
}

const CHANNEL_HINT: Record<SocialChannel, string> = {
  facebook: 'A Facebook page.', instagram: 'An Instagram professional profile. Text-only posts are not possible.',
  threads: 'A Threads profile linked to Instagram.', tiktok: 'A TikTok business account. Videos only.',
  linkedin: 'A LinkedIn company page.', youtube: 'A YouTube channel. Videos and Shorts.',
  pinterest: 'A Pinterest business account. Pins.', snapchat: 'A Snapchat public profile.',
};

/**
 * Connect an account, in two steps ("Connect 3" prototype, 3 Dec 2026): first the network, from a
 * searchable list with each network's logo and what it can post; then the details (social set and
 * page name) under a card of the chosen network that can be changed, and the sign-in.
 */
function ConnectDialog({ sets, initialSet, onClose }: { sets: SocialSet[]; initialSet: string; onClose: () => void }) {
  const { toast } = useToast();
  const open = sets.filter((s) => s.account_count < s.account_limit);
  const [setId, setSetId] = useState(open.some((s) => s.social_set_id === initialSet) ? initialSet : open[0]?.social_set_id ?? '');
  const [channel, setChannel] = useState<SocialChannel | null>(null);
  const [find, setFind] = useState('');
  const [name, setName] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const connect = useWorkspaceMutation((c: SocialChannel, n: string, s: string) => workspaceApi.connectAccount(c, n, s), ['accounts', 'social-sets']);
  const words = find.trim().toLowerCase();
  const networks = SocialChannel.options.filter((c) => !words || `${PLATFORM_NAME[c]} ${CHANNEL_HINT[c]}`.toLowerCase().includes(words));

  const submit = async () => {
    if (!channel) return;
    const e: Record<string, string> = {};
    if (!setId) e.social_set_id = 'Choose a social set.';
    if (!name.trim()) e.name = 'Name the page or profile.';
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      const acc = await connect.mutateAsync([channel, name.trim(), setId]);
      toast(`${acc.name} connected`, 'done');
      onClose();
    } catch (err) {
      const f = fieldMessagesOf(err);
      if (Object.keys(f).length) setErrors(f);
      else setErrors({ name: isApiError(err) ? err.message : 'Could not connect' });
    }
  };

  const full = !open.length && (
    <Alert tone="waiting" title="Every social set is at its limit">Disconnect an account, or ask an administrator to raise a limit, before connecting another.</Alert>
  );

  if (!channel) {
    return (
      <Modal open onClose={onClose} title="Connect an account" subtitle="Choose the network to connect." size="lg">
        <VStack gap={3}>
          {full}
          <TextInput label="Search networks" isLabelHidden type="search" placeholder="Search networks" value={find} onChange={setFind} hasClear
            startIcon={<Icon name="search" />} width="100%" />
          {networks.length ? (
            <List hasDividers aria-label="Networks">
              {networks.map((c) => (
                <ListItem key={c} label={<Text type="body" weight="semibold">{PLATFORM_NAME[c]}</Text>} description={CHANNEL_HINT[c]}
                  startContent={<PlatformLogo platform={c} size={24} decorative />}
                  endContent={<Icon name="chev-right" color="secondary" />}
                  onClick={() => { setChannel(c); setErrors({}); }} />
              ))}
            </List>
          ) : (
            <Text type="body" color="secondary">No network matches "{find.trim()}".</Text>
          )}
        </VStack>
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} title="Connect an account" subtitle="Add the details, then sign in." size="lg"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={connect.isPending} disabled={!open.length} onClick={() => void submit()}>Continue to sign in</Button>
        </>
      )}>
      <VStack gap={5}>
        {full}
        <AxCard padding={3} aria-label={`Network: ${PLATFORM_NAME[channel]}`}>
          <HStack gap={3} vAlign="center">
            <PlatformLogo platform={channel} size={24} decorative />
            <StackItem size="fill">
              <VStack gap={0}>
                <Text type="body" weight="semibold">{PLATFORM_NAME[channel]}</Text>
                <Text type="supporting" color="secondary">{CHANNEL_HINT[channel]}</Text>
              </VStack>
            </StackItem>
            <Link aria-label={`Change the network (now ${PLATFORM_NAME[channel]})`} onClick={() => setChannel(null)}>Change</Link>
          </HStack>
        </AxCard>
        <Selector label="Social set" isRequired width="100%" value={setId || undefined} placeholder="Choose a social set"
          options={open.map((s) => ({ value: s.social_set_id, label: s.name, description: `${s.account_count} of ${s.account_limit} accounts` }))}
          onChange={(v) => setSetId(v ?? '')}
          status={errors.social_set_id ? { type: 'error', message: errors.social_set_id } : undefined} statusVariant="detached" />
        <TextInput label="Page or profile name" value={name} onChange={(v) => { setName(v); setErrors((x) => ({ ...x, name: '' })); }} isRequired width="100%"
          placeholder="For example, NRC Research" status={errors.name ? { type: 'error', message: errors.name } : undefined} statusVariant="detached" />
        <AxCard padding={3} variant="muted">
          <HStack gap={2} vAlign="start">
            <Icon name="lock" color="secondary" />
            <Text type="supporting" color="secondary">
              You sign in to {PLATFORM_NAME[channel]} and choose the account. Marketing never sees your password or the access token. What the account can post is read from the network after sign-in.
            </Text>
          </HStack>
        </AxCard>
      </VStack>
    </Modal>
  );
}
