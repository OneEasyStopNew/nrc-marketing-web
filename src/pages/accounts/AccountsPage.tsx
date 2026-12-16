import { Person } from '@/lib/people';
import { dropTab, holdTab, leaveFor } from '@/lib/newTab';
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { PagedRows } from '@/components/ui/PagedRows';
import { RadioList, RadioListItem } from '@/components/ui/fields';
import { useCursorList } from '@/lib/useCursorList';
import { Heading, Text } from '@/components/ui/Text';
import { useAuth, useSession } from '@/auth/AuthProvider';
import {
  channelAccountsApi, newConnectKey, outcomeFromUrl,
  type ChannelAccountRead, type ConnectCandidate, type ListedAccount, type MetaConnectionRead, type ReturnedFromMeta,
} from '@/api/channelAccounts';
import { isNetwork, networkAccountsApi, type CheckedAccount, type NetworkConnection, type TikTokCreatorOptions } from '@/api/networkAccounts';
import { channelCapabilitiesApi, type ChannelStatus } from '@/api/channelCapabilities';
import { isApiError } from '@/api/errors';
import { networkReturnFromUrl, type Network, type ReturnedFromNetwork } from '@/lib/networkReturn';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Overlay';
import { Alert, EmptyState, ListArea, ListPager, PageHeader } from '@/components/ui/Misc';
import { InfoTip } from '@/components/ui/InfoTip';
import { PlatformLogo, platformMark, platformName, type Platform } from '@/components/ui/PlatformLogo';
import { useToast } from '@/components/ui/Toast';
import { fmtDateTime } from '@/lib/utils';
import { ProblemText } from '@/pages/publications/publishParts';
import { AccountBadge, QueryState, accountWord, useInDevelopment } from '@/pages/shared/ui';
import {
  LOGIN_NAME, accountProblem, failedMessage, loginTarget, pickedSelections, returnedMessage, type AccountProblem, type LoginNetwork,
} from './accountRules';

/**
 * Connected accounts (NRC-13, NRC-34 to NRC-37, in API main): the Facebook Pages, Instagram,
 * Threads, TikTok, LinkedIn and YouTube accounts Marketing may publish to. Connecting is a login
 * with the network in this browser tab: Marketing starts it, the browser goes to the network,
 * and the API sends it back here with an outcome in the address. The person then confirms the
 * profile (Threads, TikTok) or picks the accounts (Meta, LinkedIn) or the channel (YouTube), and
 * only those are bound. Access tokens stay on the server; the login address is used once and
 * never stored. Each network checks and reconnects its accounts on its own address.
 */

/** Where the network sends the browser back to: this page. */
const ACCOUNTS_PATH = '/marketing/integrations';
const PAGE_SIZES = [10, 25, 50, 100] as const;

/** What the Connect menu offers, in the order of the list. */
const CONNECT_OPTIONS: { network: LoginNetwork; label: string; logo: Platform }[] = [
  { network: 'meta', label: 'Facebook Page or Instagram account', logo: 'facebook' },
  { network: 'threads', label: 'Threads profile', logo: 'threads' },
  { network: 'tiktok', label: 'TikTok account', logo: 'tiktok' },
  { network: 'linkedin', label: 'LinkedIn Page', logo: 'linkedin' },
  { network: 'youtube', label: 'YouTube channel', logo: 'youtube' },
  { network: 'x', label: 'X account', logo: 'x' },
];

/** A dialog title with its explanation in a tooltip, not as sub-text. */
function TitleTip({ title, tip }: { title: string; tip: string }): ReactElement {
  return <HStack gap={2} vAlign="center"><Text>{title}</Text><InfoTip text={tip} label={`About ${title}`} /></HStack>;
}

type Returned = { kind: 'meta'; value: ReturnedFromMeta } | { kind: 'network'; value: ReturnedFromNetwork };
function returnedFrom(search: string): Returned | null {
  const meta = outcomeFromUrl(search);
  if (meta) return { kind: 'meta', value: meta };
  const net = networkReturnFromUrl(search);
  return net ? { kind: 'network', value: net } : null;
}

/** An address from the API this page will not open. */
const BAD_ADDRESS = (who: string): AccountProblem => ({ message: `Marketing got a ${who} login address it will not open. Nothing was changed. Try again; if it happens again, tell the team.` });
/** Forget the key unless the request may still have reached the API, so a retry repeats it. */
const keepKey = (e: unknown): boolean => isApiError(e) && (e.status === 0 || e.status >= 500 || e.status === 429);

export default function AccountsPage(): ReactElement {
  const { can } = useAuth();
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const manage = can('membership:manage');
  const location = useLocation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const { toast } = useToast();

  // The outcome is read once, then taken out of the address so a reload does not repeat it.
  const [returned, setReturned] = useState<Returned | null>(() => returnedFrom(location.search));
  useEffect(() => {
    if (returnedFrom(location.search)) void navigate(location.pathname, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival

  // Next turns on only when the next page really has accounts (the list reads it ahead).
  const accounts = useCursorList(['accounts', tenant, 'list'], (q, signal) => channelAccountsApi.list(q, signal), PAGE_SIZES[0]);
  const list = accounts.query;
  const items = accounts.items;
  // ?account=: the account a list of posts points to. It is marked and brought into view; while it is not on
  // this page of the list, the next one is opened.
  const wanted = new URLSearchParams(location.search).get('account');
  const here = !!wanted && items.some((a) => a.id === wanted);
  /** The last page looked through, or Infinity once found: going back a page by hand is then left alone. */
  const looked = useRef(0);
  useEffect(() => {
    if (!wanted) return;
    if (here) looked.current = Infinity;
    else if (list.isSuccess && accounts.hasMore && accounts.page > looked.current) { looked.current = accounts.page; accounts.toPage(accounts.page + 1); }
  }, [wanted, here, list.isSuccess, accounts]);
  const reload = () => {
    void client.invalidateQueries({ queryKey: ['accounts', tenant] });
    // The older screens read the same accounts under their own key.
    void client.invalidateQueries({ queryKey: ['ws', tenant, 'accounts'] });
  };
  const bound = (n: number) => {
    setReturned(null); accounts.restart(); reload();
    toast(n === 1 ? '1 account connected' : `${n} accounts connected`, 'done', 'It shows in the list below with its status.');
  };

  // X (NRC-71) waits for API PR #97: hidden in real builds until then (config/inDevelopment.ts xConnect).
  const xHidden = useInDevelopment('xConnect');
  const options = CONNECT_OPTIONS.filter((o) => o.network !== 'x' || !xHidden);
  const [problem, setProblem] = useState<{ network: LoginNetwork; problem: AccountProblem } | null>(null);
  const [showNetworks, setShowNetworks] = useState(false);
  const attempt = useRef<Partial<Record<LoginNetwork, string>>>({});
  const start = useMutation({
    mutationFn: (v: { network: LoginNetwork; key: string }) => v.network === 'meta'
      ? channelAccountsApi.connectStart(ACCOUNTS_PATH, v.key)
      : networkAccountsApi.start(v.network, ACCOUNTS_PATH, v.key),
  });
  const connect = async (network: LoginNetwork) => {
    setProblem(null);
    const key = (attempt.current[network] ??= newConnectKey());
    const tab = holdTab();
    try {
      const started = await start.mutateAsync({ network, key });
      attempt.current[network] = undefined;
      const target = loginTarget(started.authorization_url, window.location.origin);
      if (!target) { dropTab(tab); setProblem({ network, problem: BAD_ADDRESS(LOGIN_NAME[network]) }); return; }
      // The network's login opens in a new tab. The address is used here and not kept.
      leaveFor(target, tab, reload);
    } catch (e) {
      dropTab(tab);
      setProblem({ network, problem: accountProblem(e, network) });
      if (!keepKey(e)) attempt.current[network] = undefined;
    }
  };

  return (
    <VStack gap={8}>
      <PageHeader title="Connected accounts"
        info="The Facebook, Instagram, Threads, TikTok, LinkedIn and YouTube accounts Marketing may publish to. Access tokens stay on the server."
        actions={(
          <HStack gap={2} wrap="wrap">
            <Button variant="secondary" icon="globe" data-tour="network-capabilities" tip="What each network's API allows, and what Marketing publishes there"
              onClick={() => setShowNetworks(true)}>What each network supports</Button>
            {manage && (
              <DropdownMenu alignment="end" menuWidth={280} menuMaxHeight={360}
                items={options.map((o) => ({ label: o.label, icon: platformMark(o.logo), description: `Log in to ${LOGIN_NAME[o.network]}`, onClick: () => void connect(o.network) }))}
                renderTrigger={(t) => (
                  <Button {...t} variant="primary" icon="plus" data-tour="connect-account" loading={start.isPending}
                    tip="Pick the network, log in to it, then choose which accounts to connect">Connect an account</Button>
                )} />
            )}
          </HStack>
        )} />
      {showNetworks && <NetworkSupport onClose={() => setShowNetworks(false)} />}

      {problem && (
        <Alert tone="blocked" title={`Could not start the ${LOGIN_NAME[problem.network]} login`}>
          <ProblemText message={problem.problem.message} reference={problem.problem.reference} />
        </Alert>
      )}

      {returned?.kind === 'meta' && <MetaReturned returned={returned.value} manage={manage} onDone={() => setReturned(null)} onBound={bound} />}
      {returned?.kind === 'network' && !(returned.value.network === 'x' && xHidden) && <NetworkReturned returned={returned.value} manage={manage} onDone={() => setReturned(null)} onBound={bound} />}

      <ListArea pager={list.isSuccess ? (
        <ListPager page={accounts.page} pageSize={accounts.limit} shown={items.length} hasMore={accounts.hasMore} sizes={PAGE_SIZES} what="accounts"
          onPage={accounts.toPage} onPageSize={accounts.setLimit} />
      ) : null}>
        <QueryState query={list} what="connected accounts">
          {() => items.length ? (
            <Grid columns={{ minWidth: 340, repeat: 'fill' }} gap={4} data-tour="accounts-list">
              {items.map((a) => <AccountCard key={a.id} account={a} manage={manage} onChanged={reload} xHidden={xHidden} marked={a.id === wanted} />)}
            </Grid>
          ) : (
            <EmptyState icon="globe" title="No accounts connected"
              description={manage ? 'Marketing cannot publish anywhere yet. Use Connect an account to log in to a network and choose the accounts.' : 'Marketing cannot publish anywhere yet. An administrator who manages members connects the accounts.'} />
          )}
        </QueryState>
      </ListArea>
    </VStack>
  );
}

/* ---------- Coming back from a login ---------- */

interface ReturnProps { manage: boolean; onDone: () => void; onBound: (n: number) => void }

function MetaReturned({ returned, manage, onDone, onBound }: ReturnProps & { returned: ReturnedFromMeta }): ReactElement | null {
  const asked = manage && returned.outcome !== 'reconnected' && !!returned.connectionId;
  const connection = useQuery({
    queryKey: ['accounts', 'connection', returned.connectionId],
    queryFn: ({ signal }) => channelAccountsApi.connection(returned.connectionId!, signal),
    enabled: asked, retry: false,
  });
  const dismiss = <Button size="sm" variant="secondary" onClick={onDone}>Dismiss</Button>;

  if (returned.outcome === 'reconnected') {
    return <Alert tone="done" title="Account reconnected" action={dismiss}>{returnedMessage('reconnected')}</Alert>;
  }
  if (!manage) {
    return <Alert tone="waiting" title="Meta login finished" action={dismiss}>Your role cannot connect accounts, so nothing was connected. Ask an administrator who manages members.</Alert>;
  }
  if (returned.outcome === 'failed') {
    if (asked && connection.isPending) return null;
    return <Alert tone="blocked" title="Meta login did not finish" action={dismiss}>{failedMessage(connection.data?.error_code ?? null, returned.reason)}</Alert>;
  }
  // select_accounts
  if (!returned.connectionId) {
    return <Alert tone="blocked" title="Meta login did not finish" action={dismiss}>{failedMessage(null, returned.reason)}</Alert>;
  }
  if (connection.isPending) return null;
  if (connection.isError) {
    const p = accountProblem(connection.error);
    return <Alert tone="blocked" title="Could not read what the Meta login offers" action={dismiss}><ProblemText message={p.message} reference={p.reference} /></Alert>;
  }
  const c = connection.data;
  if (c.status === 'FAILED') return <Alert tone="blocked" title="Meta login did not finish" action={dismiss}>{failedMessage(c.error_code, undefined)}</Alert>;
  if (c.status !== 'AWAITING_SELECTION') {
    return <Alert tone="waiting" title="This Meta login was already used" action={dismiss}>Its accounts were already connected, or it expired. Nothing changed. Start another with Connect an account.</Alert>;
  }
  return <Picker connection={c} onClose={onDone} onBound={onBound} />;
}

/** Shows the accounts the login offers and binds only the ones the person picks. */
function Picker({ connection, onClose, onBound }: { connection: MetaConnectionRead; onClose: () => void; onBound: (n: number) => void }): ReactElement {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const bind = useMutation({ mutationFn: (v: { body: ReturnType<typeof pickedSelections>; key: string }) => channelAccountsApi.bind(connection.connection_id, v.body, v.key) });
  const chosen = pickedSelections(connection.candidates, picked);

  const toggle = (id: string, on: boolean) => setPicked((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const submit = async () => {
    if (!chosen.length) return;
    const payload = JSON.stringify(chosen);
    if (attempt.current?.payload !== payload) attempt.current = { payload, key: newConnectKey() };
    setProblem(null);
    try {
      const out = await bind.mutateAsync({ body: chosen, key: attempt.current.key });
      attempt.current = null;
      onBound(out.items.length);
    } catch (e) {
      setProblem(accountProblem(e));
      if (!keepKey(e)) attempt.current = null;
    }
  };

  return (
    <Modal open onClose={onClose} icon="globe"
      title={<TitleTip title="Choose the accounts to connect" tip="Meta listed these accounts for your login. Nothing is connected until you choose." />}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={bind.isPending} disabled={!chosen.length} onClick={() => void submit()}>
            {chosen.length === 1 ? 'Connect 1 account' : `Connect ${chosen.length} accounts`}
          </Button>
        </>
      )}>
      <VStack gap={4}>
        {problem && <Alert tone="blocked" title="Nothing was connected"><ProblemText message={problem.message} reference={problem.reference} /></Alert>}
        <VStack gap={3} role="group" aria-label="Accounts Meta listed">
          <PagedRows rows={connection.candidates} what="accounts" size={10}>{(shown) => shown.map((c) => <Candidate key={`${c.channel}-${c.provider_account_id}`} candidate={c} on={picked.has(c.provider_account_id)} onChange={(on) => toggle(c.provider_account_id, on)} />)}</PagedRows>
        </VStack>
        <Text type="supporting" color="secondary">Marketing keeps only the access Meta grants for each account you pick. Your Meta password is never seen.</Text>
      </VStack>
    </Modal>
  );
}

/** Why an account cannot publish yet, or that it is already connected. */
function notesOf(handle: string | null, alreadyConnected: boolean, canPublish: boolean, missing: string[], who: string): string {
  return [
    handle ? (handle.startsWith('@') ? handle : `@${handle}`) : null,
    alreadyConnected ? 'Already connected' : null,
    !canPublish && !alreadyConnected ? `Cannot publish yet: ${who} did not grant ${missing.join(', ') || 'a permission'}. It can still be connected and fixed later.` : null,
  ].filter(Boolean).join(' · ');
}

function Candidate({ candidate: c, on, onChange }: { candidate: ConnectCandidate; on: boolean; onChange: (on: boolean) => void }): ReactElement {
  const notes = notesOf(c.handle, c.already_connected, c.can_publish, c.missing_permissions, 'Meta');
  return (
    <CheckboxInput label={`${platformName(c.channel)}: ${c.name}`} labelIcon={<PlatformLogo platform={c.channel} size={16} decorative />} description={notes || undefined} value={on} onChange={onChange}
      isDisabled={c.already_connected} disabledMessage={c.already_connected ? 'Already connected to Marketing' : undefined} />
  );
}

/** Coming back from a Threads, TikTok, LinkedIn, Google or X login. */
function NetworkReturned({ returned, manage, onDone, onBound }: ReturnProps & { returned: ReturnedFromNetwork }): ReactElement | null {
  const network = returned.network;
  const who = LOGIN_NAME[network];
  const asked = manage && returned.outcome !== 'reconnected' && !!returned.connectionId;
  const connection = useQuery({
    queryKey: ['accounts', 'connection', network, returned.connectionId],
    queryFn: ({ signal }) => networkAccountsApi.connection(network, returned.connectionId!, signal),
    enabled: asked, retry: false,
  });
  const dismiss = <Button size="sm" variant="secondary" onClick={onDone}>Dismiss</Button>;
  const didNotFinish = (code: string | null, reason?: string) => (
    <Alert tone="blocked" title={`${who} login did not finish`} action={dismiss}>{failedMessage(code, reason, network)}</Alert>
  );

  if (returned.outcome === 'reconnected') {
    return <Alert tone="done" title="Account reconnected" action={dismiss}>{returnedMessage('reconnected')}</Alert>;
  }
  if (!manage) {
    return <Alert tone="waiting" title={`${who} login finished`} action={dismiss}>Your role cannot connect accounts, so nothing was connected. Ask an administrator who manages members.</Alert>;
  }
  if (returned.outcome === 'failed') {
    if (asked && connection.isPending) return null;
    return didNotFinish(connection.data?.read.error_code ?? null, returned.reason);
  }
  if (!returned.connectionId) return didNotFinish(null, returned.reason);
  if (connection.isPending) return null;
  if (connection.isError) {
    const p = accountProblem(connection.error);
    return <Alert tone="blocked" title={`Could not read what the ${who} login found`} action={dismiss}><ProblemText message={p.message} reference={p.reference} /></Alert>;
  }
  const c = connection.data;
  if (c.read.status === 'FAILED') return didNotFinish(c.read.error_code);
  if (c.read.status !== 'AWAITING_SELECTION' && c.read.status !== 'AWAITING_CONFIRMATION') {
    return <Alert tone="waiting" title={`This ${who} login was already used`} action={dismiss}>Its account was already connected, or the login expired. Nothing changed. Start another with Connect an account.</Alert>;
  }
  return <NetworkChooser connection={c} onClose={onDone} onBound={onBound} />;
}

/** What one network's login found, and how to bind it. */
interface ChooserPlan {
  title: string;
  subtitle: string;
  body: ReactNode;
  action: string;
  /** What is chosen, as text, or null when nothing can be bound yet. */
  payload: string | null;
  send: (key: string) => Promise<ChannelAccountRead[]>;
}

const MODE_WORD: Record<string, string> = { AVAILABLE: 'Available', PRIVATE_ONLY: 'Only the creator can see the post', NOT_GRANTED: 'Not allowed for this login', BLOCKED: 'Blocked' };
const modeText = (m: { status: string; reason: string | null }): string => `${MODE_WORD[m.status] ?? m.status}${m.reason ? `. ${m.reason}` : ''}`;

function planFor(c: NetworkConnection, picked: ReadonlySet<string>, toggle: (id: string, on: boolean) => void, pickOne: (id: string) => void): ChooserPlan {
  const id = c.read.connection_id;
  switch (c.network) {
    case 'threads': {
      const p = c.read.profile;
      return {
        title: 'Connect this Threads profile?', subtitle: 'Threads returned this profile for your login. Nothing is connected until you confirm.',
        action: 'Connect this profile', payload: p && !p.already_connected ? p.threads_user_id : null,
        send: (key) => networkAccountsApi.confirmThreads(id, p!.threads_user_id, key),
        body: p ? (
          <MetadataList columns={1}>
            <MetadataListItem label="Profile">{p.name ?? p.username ?? p.threads_user_id}</MetadataListItem>
            <MetadataListItem label="Notes">{notesOf(p.username, p.already_connected, p.can_publish, p.missing_permissions, 'Threads') || 'Can publish'}</MetadataListItem>
          </MetadataList>
        ) : <Alert tone="blocked" title="No profile returned">Threads did not return a profile for this login. Nothing can be connected. Start again with Connect an account.</Alert>,
      };
    }
    case 'x': {
      const p = c.read.profile;
      return {
        title: 'Connect this X account?', subtitle: 'X returned this account for your login. Nothing is connected until you confirm.',
        action: 'Connect this account', payload: p && !p.already_connected ? p.x_user_id : null,
        send: (key) => networkAccountsApi.confirmX(id, p!.x_user_id, key),
        body: p ? (
          <MetadataList columns={1}>
            <MetadataListItem label="Account">{p.name ?? p.username}</MetadataListItem>
            <MetadataListItem label="Notes">{notesOf(p.username, p.already_connected, p.can_publish, p.missing_permissions, 'X') || 'Can publish'}</MetadataListItem>
          </MetadataList>
        ) : <Alert tone="blocked" title="No account returned">X did not return an account for this login. Nothing can be connected. Start again with Connect an account.</Alert>,
      };
    }
    case 'tiktok': {
      const t = c.read.candidate;
      return {
        title: 'Connect this TikTok account?', subtitle: 'TikTok found this account for your login. Nothing is connected until you confirm.',
        action: 'Connect this account', payload: t && !t.already_connected ? 'tiktok' : null,
        send: async (key) => networkAccountsApi.confirmTikTok(id, key),
        body: t ? (
          <MetadataList columns={1}>
            <MetadataListItem label="Account">{`${t.nickname ?? t.username ?? 'TikTok account'}${t.username ? ` · @${t.username}` : ''}`}</MetadataListItem>
            <MetadataListItem label="Status">{t.already_connected ? 'Already connected' : accountWord(t.state)}</MetadataListItem>
            <MetadataListItem label="Post directly">{modeText(t.direct_post)}</MetadataListItem>
            <MetadataListItem label="Send to TikTok as a draft">{modeText(t.upload)}</MetadataListItem>
            {t.missing_permissions.length > 0 && <MetadataListItem label="Missing permissions">{t.missing_permissions.join(', ')}</MetadataListItem>}
          </MetadataList>
        ) : <Alert tone="blocked" title="No account found">TikTok did not return an account for this login. Nothing can be connected. Start again with Connect an account.</Alert>,
      };
    }
    case 'linkedin': {
      const chosen = c.read.candidates.filter((x) => picked.has(x.provider_account_id) && !x.already_connected).map((x) => x.provider_account_id);
      return {
        title: 'Choose the LinkedIn Pages to connect', subtitle: 'LinkedIn listed these for your login. Nothing is connected until you choose.',
        action: chosen.length === 1 ? 'Connect 1 account' : `Connect ${chosen.length} accounts`, payload: chosen.length ? JSON.stringify(chosen) : null,
        send: (key) => networkAccountsApi.bindLinkedIn(id, chosen, key),
        body: (
          <VStack gap={3} role="group" aria-label="Accounts LinkedIn listed">
            <PagedRows rows={c.read.candidates} what="accounts" size={10}>{(shown) => shown.map((x) => (
              <CheckboxInput key={x.provider_account_id} label={`${x.kind === 'member' ? 'Your profile' : 'Page'}: ${x.name}`}
                description={[x.role ? `Your role: ${x.role.toLowerCase().replace(/_/g, ' ')}` : null, notesOf(x.handle, x.already_connected, x.can_publish, x.missing_permissions, 'LinkedIn') || null].filter(Boolean).join(' · ') || undefined}
                value={picked.has(x.provider_account_id)} onChange={(on) => toggle(x.provider_account_id, on)}
                isDisabled={x.already_connected} disabledMessage={x.already_connected ? 'Already connected to Marketing' : undefined} />
            ))}</PagedRows>
          </VStack>
        ),
      };
    }
    case 'youtube': {
      const one = c.read.candidates.find((x) => picked.has(x.channel_id) && !x.already_connected);
      return {
        title: 'Choose the YouTube channel to connect', subtitle: 'Google listed these channels for your login. One channel is connected per login.',
        action: 'Connect this channel', payload: one ? one.channel_id : null,
        send: (key) => networkAccountsApi.bindYouTube(id, one!.channel_id, key),
        body: c.read.candidates.length ? (
          <RadioList label="Channels Google listed" labelTooltip="The YouTube channels your Google login can post to. Pick the one to connect." value={one?.channel_id ?? ''} onChange={pickOne}>
            {c.read.candidates.map((x) => (
              <RadioListItem key={x.channel_id} value={x.channel_id} label={x.title} isDisabled={x.already_connected}
                description={notesOf(x.handle, x.already_connected, x.can_publish, x.missing_permissions, 'Google') || undefined} />
            ))}
          </RadioList>
        ) : <Alert tone="blocked" title="No channel found">Google found no YouTube channel for this login. Nothing can be connected. Log in with the account that owns the channel.</Alert>,
      };
    }
  }
}

function NetworkChooser({ connection, onClose, onBound }: { connection: NetworkConnection; onClose: () => void; onBound: (n: number) => void }): ReactElement {
  const who = LOGIN_NAME[connection.network];
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const toggle = (id: string, on: boolean) => setPicked((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const plan = planFor(connection, picked, toggle, (id) => setPicked(new Set([id])));
  const bind = useMutation({ mutationFn: (key: string) => plan.send(key) });

  const submit = async () => {
    if (!plan.payload) return;
    if (attempt.current?.payload !== plan.payload) attempt.current = { payload: plan.payload, key: newConnectKey() };
    setProblem(null);
    try {
      const out = await bind.mutateAsync(attempt.current.key);
      attempt.current = null;
      onBound(out.length);
    } catch (e) {
      setProblem(accountProblem(e));
      if (!keepKey(e)) attempt.current = null;
    }
  };

  return (
    <Modal open onClose={onClose} title={<TitleTip title={plan.title} tip={plan.subtitle} />} icon="globe"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={bind.isPending} disabled={!plan.payload} onClick={() => void submit()}>{plan.action}</Button>
        </>
      )}>
      <VStack gap={4}>
        {problem && <Alert tone="blocked" title="Nothing was connected"><ProblemText message={problem.message} reference={problem.reference} /></Alert>}
        {plan.body}
        <Text type="supporting" color="secondary">{`Marketing keeps only the access ${who} grants. Your ${who} password is never seen.`}</Text>
      </VStack>
    </Modal>
  );
}

/* ---------- One account ---------- */

/** An X account waits for NRC's X app to get X API access (NRC-71), not for an app review. */
const X_WAITING = 'Waiting for platform access';
const stateWord = (a: Pick<ChannelAccountRead, 'channel' | 'state'>): string => (a.channel === 'x' && a.state === 'PENDING_APP_REVIEW' ? X_WAITING : accountWord(a.state));
function StateBadge({ account: a }: { account: Pick<ChannelAccountRead, 'channel' | 'state'> }): ReactElement {
  return a.channel === 'x' && a.state === 'PENDING_APP_REVIEW' ? <Badge variant="waiting">{X_WAITING}</Badge> : <AccountBadge value={a.state} />;
}

function AccountCard({ account: a, manage, onChanged, xHidden, marked }: { account: ChannelAccountRead & Partial<Pick<ListedAccount, 'connection_state'>>; manage: boolean; onChanged: () => void; xHidden: boolean; marked: boolean }): ReactElement {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => { if (marked) card.current?.scrollIntoView?.({ block: 'center' }); }, [marked]);
  const { toast } = useToast();
  const network: Network | null = isNetwork(a.channel) ? a.channel : null;
  const who = LOGIN_NAME[network ?? 'meta'];
  const [confirm, setConfirm] = useState(false);
  const [showCaps, setShowCaps] = useState(false);
  const [tiktok, setTikTok] = useState<TikTokCreatorOptions | null>(null);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  // One key per action the person takes; kept only while the same action is retried.
  const keys = useRef<Record<string, string | null>>({});
  const keyFor = (action: string): string => (keys.current[action] ??= newConnectKey());
  const settle = (action: string, e: unknown) => { if (!keepKey(e)) keys.current[action] = null; };
  const ref = network ? { id: a.id, channel: network } : null;
  // Before API PR #97 there is no X check or reconnect address; the shared disconnect works.
  const ownActions = !(a.channel === 'x' && xHidden);

  const check = useMutation({
    mutationFn: async (): Promise<CheckedAccount> => (ref ? networkAccountsApi.check(ref, keyFor('check')) : { account: await channelAccountsApi.check(a.id, keyFor('check')) }),
  });
  const disconnect = useMutation({ mutationFn: () => (ref ? networkAccountsApi.disconnect(ref, keyFor('disconnect')) : channelAccountsApi.disconnect(a.id, keyFor('disconnect'))) });
  const reconnect = useMutation({ mutationFn: () => (ref ? networkAccountsApi.reconnect(ref, ACCOUNTS_PATH, keyFor('reconnect')) : channelAccountsApi.reconnect(a.id, ACCOUNTS_PATH, keyFor('reconnect'))) });

  const doCheck = async () => {
    setProblem(null);
    try {
      const r = await check.mutateAsync();
      keys.current.check = null;
      if (r.tiktok) setTikTok(r.tiktok);
      toast(`${r.account.name} checked with ${who}`, 'done', `Status: ${stateWord(r.account)}.`);
      onChanged();
    } catch (e) { settle('check', e); setProblem(accountProblem(e, network ?? 'meta')); }
  };
  const doReconnect = async () => {
    setProblem(null);
    const tab = holdTab();
    try {
      const started = await reconnect.mutateAsync();
      const target = loginTarget(started.authorization_url, window.location.origin);
      keys.current.reconnect = null;
      if (!target) { dropTab(tab); setProblem(BAD_ADDRESS(who)); return; }
      leaveFor(target, tab, onChanged);
    } catch (e) { dropTab(tab); settle('reconnect', e); setProblem(accountProblem(e, network ?? 'meta')); }
  };
  const doDisconnect = async () => {
    setProblem(null);
    try {
      const r = await disconnect.mutateAsync();
      keys.current.disconnect = null;
      setConfirm(false);
      toast(`${r.name} disconnected`, 'done', 'It stays in the list as Disconnected. Posts already live were not removed.');
      onChanged();
    } catch (e) { settle('disconnect', e); setConfirm(false); setProblem(accountProblem(e)); }
  };

  const gone = a.state === 'DISCONNECTED';
  const platform = platformName(a.channel);
  return (
    <Card ref={card} selected={marked} aria-label={`${a.name}, ${platform}`} data-tour="account-card">
      <HStack gap={3} vAlign="center">
        <PlatformLogo platform={a.channel} size={24} />
        <StackItem size="fill">
          <VStack gap={0}>
            <Heading level={3}>{a.name}</Heading>
            <Text type="supporting" color="secondary">{platform}{a.handle ? ` · ${a.handle.startsWith('@') ? a.handle : `@${a.handle}`}` : ''}</Text>
          </VStack>
        </StackItem>
      </HStack>
      <HStack gap={2} vAlign="center"><StateBadge account={a} /><Text type="supporting" color="secondary">{publishWord(a, platform)}</Text></HStack>
      {a.state_reason && <Text type="supporting" color={a.can_publish ? 'secondary' : undefined}>{a.state_reason}</Text>}
      {problem && <Alert tone="blocked" title="Nothing was changed"><ProblemText message={problem.message} reference={problem.reference} /></Alert>}
      <MetadataList columns={2}>
        <MetadataListItem label="Connected"><Person id={a.connected_by} /> · {fmtDateTime(a.connected_at)}</MetadataListItem>
        <MetadataListItem label="Access expires">{a.expires_at ? fmtDateTime(a.expires_at) : `${who} did not say`}</MetadataListItem>
        <MetadataListItem label={`Last checked with ${who}`}>{a.last_checked_at ? fmtDateTime(a.last_checked_at) : 'Not checked yet'}</MetadataListItem>
        {a.disconnected_at && <MetadataListItem label="Disconnected">{fmtDateTime(a.disconnected_at)}</MetadataListItem>}
        {a.missing_permissions.length > 0 && <MetadataListItem label="Missing permissions">{a.missing_permissions.join(', ')}</MetadataListItem>}
      </MetadataList>
      {tiktok && <TikTokOptions options={tiktok} />}
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Button size="sm" variant="secondary" data-tour="account-capabilities" onClick={() => setShowCaps(true)} aria-label={`What ${a.name} can publish`}>What it can publish</Button>
        {manage && !gone && ownActions && <Button size="sm" variant="secondary" data-tour="account-check" loading={check.isPending} onClick={() => void doCheck()} aria-label={`Check ${a.name} with ${who}`}
          tip={`Ask ${who} for the account's current access and permissions`}>Check</Button>}
        {manage && ownActions && <Button size="sm" variant="secondary" data-tour="account-reconnect" loading={reconnect.isPending} onClick={() => void doReconnect()} aria-label={`Reconnect ${a.name}`}
          tip={`Log in to ${who} again to refresh this account's access`}>Reconnect</Button>}
        {manage && !gone && <Button size="sm" variant="ghost" data-tour="account-disconnect" onClick={() => setConfirm(true)} aria-label={`Disconnect ${a.name}`}
          tip="Stop Marketing publishing to this account. You confirm first.">Disconnect</Button>}
      </HStack>
      <AlertDialog isOpen={confirm} onOpenChange={setConfirm} title={`Disconnect ${a.name}?`}
        description={`Marketing stops publishing to this account and forgets its ${who} access. It stays in the list as Disconnected. Posts already live on ${platform} are not removed. To publish again, reconnect it.`}
        actionLabel="Disconnect" isActionLoading={disconnect.isPending} onAction={() => doDisconnect()} />
      {showCaps && <Capabilities account={a} who={who} onClose={() => setShowCaps(false)} />}
    </Card>
  );
}

const PRIVACY_WORD: Record<string, string> = {
  PUBLIC_TO_EVERYONE: 'Everyone', MUTUAL_FOLLOW_FRIENDS: 'Friends', FOLLOWER_OF_CREATOR: 'Followers', SELF_ONLY: 'Only the creator',
};

/** What TikTok said its post screen may offer for this creator, at the last check. */
function TikTokOptions({ options: t }: { options: TikTokCreatorOptions }): ReactElement {
  const off = [t.comment_disabled && 'comments', t.duet_disabled && 'duets', t.stitch_disabled && 'stitches'].filter(Boolean).join(', ');
  return (
    <VStack gap={2}>
      <Heading level={4}>TikTok post options</Heading>
      <MetadataList columns={2}>
        <MetadataListItem label="Who can see posts">{t.privacy_level_options.map((p) => PRIVACY_WORD[p] ?? p).join(', ') || 'None offered'}</MetadataListItem>
        <MetadataListItem label="TikTok app">{t.app_audit === 'audited' ? 'Audited' : 'Not audited yet'}</MetadataListItem>
        <MetadataListItem label="Post directly">{modeText(t.direct_post)}</MetadataListItem>
        <MetadataListItem label="Send as a draft">{modeText(t.upload)}</MetadataListItem>
        <MetadataListItem label="Longest video">{t.max_video_post_duration_sec != null ? `${t.max_video_post_duration_sec} seconds` : 'TikTok does not say'}</MetadataListItem>
        <MetadataListItem label="Turned off by the creator">{off || 'Nothing'}</MetadataListItem>
      </MetadataList>
    </VStack>
  );
}

/* ---------- What an account can publish ---------- */

const AVAILABILITY_WORD: Record<string, string> = {
  available: 'Available', test_only: 'Test accounts only', app_review_pending: 'App review pending', scope_missing: 'Permission missing',
  expired: 'Expired', revoked: 'Revoked', disconnected: 'Disconnected', not_built: 'Not built yet',
};
const CONTENT_WORD: Record<string, string> = {
  text: 'Text', image: 'Image', multi_image: 'Several images', video: 'Video', short_video: 'Short video', story: 'Story', link: 'Link',
};
const SUPPORT_WORD: Record<string, string> = { supported: 'Supported', restricted: 'Restricted', unsupported: 'Not supported' };

/** Whether the account can publish; NRC-31 names the wait for the platform's approval (X today). */
function publishWord(a: Pick<ChannelAccountRead, 'can_publish'> & { connection_state?: ListedAccount['connection_state'] }, platform: string): string {
  if (a.connection_state === 'waiting_for_platform_approval') return `Waiting for ${platform}'s approval`;
  return a.can_publish ? 'Can publish' : 'Cannot publish';
}

/** NRC-31: whether Marketing publishes to the channel now. Null: the API does not say yet. */
const CHANNEL_STATUS: Record<ChannelStatus, { word: string; variant: BadgeVariant }> = {
  ready: { word: 'Publishing works', variant: 'done' },
  waiting_for_platform_approval: { word: 'Waiting for platform approval', variant: 'waiting' },
  not_built: { word: 'Not built yet', variant: 'neutral' },
};

/** Every network's record: what its API allows and what Marketing has built there. A network listed here is not an account that can publish. */
function NetworkSupport({ onClose }: { onClose: () => void }): ReactElement {
  const { context } = useSession();
  const registry = useQuery({ queryKey: ['channel-capabilities', context.tenant.tenant_id], queryFn: ({ signal }) => channelCapabilitiesApi.registry(signal) });
  return (
    <Modal open onClose={onClose} icon="globe" size="lg" readOnlyBody
      title={<TitleTip title="What each network supports" tip="What each network's API allows and what Marketing publishes there. Whether one account can publish now is on its own card." />}
      footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      <QueryState query={registry} what="the network records">
        {(r) => (
          <VStack gap={4}>
            {r.items.map((n, i) => {
              const notStated = `${n.display_name} does not say`;
              const built = n.formats.filter((f) => f.enabled).map((f) => CONTENT_WORD[f.content_type] ?? f.content_type);
              return (
                <VStack key={n.network} gap={4}>
                  {i > 0 && <Divider />}
                  <VStack gap={2}>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <PlatformLogo platform={n.network as Platform} size={20} decorative />
                    <Heading level={3}>{n.display_name}</Heading>
                    {n.status && <Badge variant={CHANNEL_STATUS[n.status].variant}>{CHANNEL_STATUS[n.status].word}</Badge>}
                  </HStack>
                  {n.status !== 'ready' && n.status_reason && <Text type="supporting">{n.status_reason}</Text>}
                  <MetadataList columns={2}>
                    <MetadataListItem label="Marketing publishes">{built.length ? built.join(', ') : 'Nothing yet'}</MetadataListItem>
                    <MetadataListItem label="Caption limit">{n.text_max_chars != null ? `${n.text_max_chars} characters` : notStated}</MetadataListItem>
                    <MetadataListItem label="Posts a day">{n.daily_post_cap != null ? String(n.daily_post_cap) : notStated}</MetadataListItem>
                    <MetadataListItem label="Scheduling">{SUPPORT_WORD[n.operations.schedule]}</MetadataListItem>
                    <MetadataListItem label="Access lasts">{n.access_expiry}</MetadataListItem>
                    <MetadataListItem label="Record">{`${n.api_version} · checked ${n.verified_on}`}</MetadataListItem>
                  </MetadataList>
                  {n.restrictions.map((x) => <Text key={x} type="supporting" color="secondary">{x}</Text>)}
                  </VStack>
                </VStack>
              );
            })}
          </VStack>
        )}
      </QueryState>
    </Modal>
  );
}

function Capabilities({ account: a, who, onClose }: { account: ChannelAccountRead; who: string; onClose: () => void }): ReactElement {
  const caps = useQuery({ queryKey: ['accounts', 'capabilities', a.id], queryFn: ({ signal }) => channelAccountsApi.capabilities(a.id, signal) });
  const notStated = `${who} does not say`;
  return (
    <Modal open onClose={onClose} icon="globe" size="lg"
      title={<TitleTip title={`What ${a.name} can publish`} tip={`What the app can publish to this account now, from ${who}'s limits and the access this account has.`} />}
      footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      <QueryState query={caps} what="what this account can publish">
        {(c) => (
          <VStack gap={5}>
            {c.capability_stale && (
              <Alert tone="waiting" title="Connected under an older record">
                What this network allows was checked again after this account was connected. Reconnect it to use the latest check.
              </Alert>
            )}
            <MetadataList columns={2}>
              <MetadataListItem label="Availability">{AVAILABILITY_WORD[c.availability] ?? c.availability}</MetadataListItem>
              <MetadataListItem label="Can publish now">{c.can_publish ? 'Yes' : 'No'}</MetadataListItem>
              <MetadataListItem label="Kinds of post">{c.publishable_content_types.length ? c.publishable_content_types.map((t) => CONTENT_WORD[t] ?? t).join(', ') : 'None until fixed'}</MetadataListItem>
              <MetadataListItem label="Permissions granted">{c.granted_scopes.length ? c.granted_scopes.join(', ') : 'None'}</MetadataListItem>
              {c.missing_permissions.length > 0 && <MetadataListItem label="Missing permissions">{c.missing_permissions.join(', ')}</MetadataListItem>}
              <MetadataListItem label="Caption limit">{c.record.text_max_chars != null ? `${c.record.text_max_chars} characters` : notStated}</MetadataListItem>
              <MetadataListItem label="Posts a day">{c.record.daily_post_cap != null ? String(c.record.daily_post_cap) : notStated}</MetadataListItem>
              <MetadataListItem label="Scheduling">{SUPPORT_WORD[c.record.operations.schedule]}</MetadataListItem>
              <MetadataListItem label="Record">{`${c.record.display_name} · ${c.record.api_version} · checked ${c.record.verified_on}`}</MetadataListItem>
            </MetadataList>
            {a.channel === 'linkedin' && <LinkedInFacts accountId={a.id} />}
            <VStack gap={2}>
              <Heading level={4}>Kinds of post</Heading>
              {c.record.formats.map((f) => (
                <Text key={f.content_type}>
                  {`${CONTENT_WORD[f.content_type] ?? f.content_type}: ${SUPPORT_WORD[f.support]}${f.enabled ? '' : ', not built in Marketing yet'}`}
                </Text>
              ))}
            </VStack>
            {c.record.restrictions.length > 0 && (
              <VStack gap={2}>
                <Heading level={4}>Limits to know</Heading>
                {c.record.restrictions.map((r) => <Text key={r} type="supporting" color="secondary">{r}</Text>)}
              </VStack>
            )}
          </VStack>
        )}
      </QueryState>
    </Modal>
  );
}

/** A LinkedIn account's author and which statistics it may read. Not granted means unknown, never zero. */
function LinkedInFacts({ accountId }: { accountId: string }): ReactElement {
  const detail = useQuery({ queryKey: ['accounts', 'linkedin', accountId], queryFn: ({ signal }) => networkAccountsApi.linkedInAccount(accountId, signal) });
  const yes = (v: boolean) => (v ? 'Yes' : 'Not granted, shown as unknown');
  return (
    <VStack gap={2}>
      <Heading level={4}>LinkedIn details</Heading>
      <QueryState query={detail} what="the LinkedIn details">
        {(d) => (
          <MetadataList columns={2}>
            <MetadataListItem label="Posts as">{d.kind === 'member' ? 'The member\'s own profile' : 'The organisation Page'}</MetadataListItem>
            <MetadataListItem label="Author">{d.author_urn}</MetadataListItem>
            <MetadataListItem label="LinkedIn API version">{d.api_version}</MetadataListItem>
            <MetadataListItem label="Post ids kept">{yes(d.metrics.post_ids_available)}</MetadataListItem>
            <MetadataListItem label="Page statistics">{yes(d.metrics.organization_statistics)}</MetadataListItem>
            <MetadataListItem label="Member statistics">{yes(d.metrics.member_statistics)}</MetadataListItem>
          </MetadataList>
        )}
      </QueryState>
    </VStack>
  );
}
