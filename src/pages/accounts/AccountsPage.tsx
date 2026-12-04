import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Heading, Text } from '@astryxdesign/core/Text';
import { useAuth, useSession } from '@/auth/AuthProvider';
import {
  channelAccountsApi, newConnectKey, outcomeFromUrl,
  type ChannelAccountRead, type ConnectCandidate, type MetaConnectionRead, type ReturnedFromMeta,
} from '@/api/channelAccounts';
import { isApiError } from '@/api/errors';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Overlay';
import { Alert, EmptyState, ListPager, PageHeader } from '@/components/ui/Misc';
import { PLATFORM_NAME, PlatformLogo } from '@/components/ui/PlatformLogo';
import { useToast } from '@/components/ui/Toast';
import { fmtDateTime } from '@/lib/utils';
import { ProblemText } from '@/pages/publications/publishParts';
import { AccountBadge, QueryState, accountWord } from '@/pages/shared/ui';
import { accountProblem, failedMessage, loginTarget, pickedSelections, returnedMessage, type AccountProblem } from './accountRules';

/**
 * Connected accounts (NRC-13, in API main): the Facebook Pages and Instagram accounts Marketing
 * may publish to. Connecting is a Meta login in this browser tab: Marketing starts it, the
 * browser goes to Meta, and Meta sends it back here with an outcome in the address. The person
 * then picks which of the listed accounts to connect, and only those are bound. Access tokens
 * stay on the server; the address Meta needs is used once and never stored.
 */

/** Where Meta sends the browser back to: this page. */
const ACCOUNTS_PATH = '/marketing/integrations';
const PAGE_SIZES = [10, 25, 50, 100] as const;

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
  const [returned, setReturned] = useState<ReturnedFromMeta | null>(() => outcomeFromUrl(location.search));
  useEffect(() => {
    if (outcomeFromUrl(location.search)) navigate(location.pathname, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival

  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [limit, setLimit] = useState<number>(PAGE_SIZES[0]);
  const cursor = cursors[cursors.length - 1];
  const list = useQuery({
    queryKey: ['accounts', tenant, 'list', cursor, limit],
    queryFn: ({ signal }) => channelAccountsApi.list({ cursor: cursor ?? undefined, limit }, signal),
  });
  const items = list.data?.items ?? [];
  const next = list.data?.next_cursor ?? null;
  const toPage = (n: number) => {
    if (n > cursors.length) { if (next) setCursors([...cursors, next]); } else setCursors(cursors.slice(0, Math.max(1, n)));
  };
  const reload = () => {
    void client.invalidateQueries({ queryKey: ['accounts', tenant] });
    // The older screens read the same accounts under their own key.
    void client.invalidateQueries({ queryKey: ['ws', tenant, 'accounts'] });
  };

  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const attempt = useRef<string | null>(null);
  const start = useMutation({ mutationFn: (key: string) => channelAccountsApi.connectStart(ACCOUNTS_PATH, key) });
  const connect = async () => {
    setProblem(null);
    attempt.current ??= newConnectKey();
    try {
      const started = await start.mutateAsync(attempt.current);
      const target = loginTarget(started.authorization_url, window.location.origin);
      if (!target) { attempt.current = null; setProblem({ message: 'Marketing got a Meta login address it will not open. Nothing was changed. Try again; if it happens again, tell the team.' }); return; }
      attempt.current = null;
      // A full-page navigation, as Meta requires. The address is used here and not kept.
      window.location.assign(target);
    } catch (e) {
      setProblem(accountProblem(e));
      if (isApiError(e) && e.status !== 0 && e.status < 500 && e.status !== 429) attempt.current = null;
    }
  };

  return (
    <VStack gap={8}>
      <PageHeader title="Connected accounts"
        description="The Facebook Pages and Instagram accounts Marketing may publish to. Access tokens stay on the server."
        actions={manage ? <Button variant="primary" icon="plus" data-tour="connect-account" loading={start.isPending} onClick={() => void connect()}
          tip="Log in to Meta, then choose which Pages and Instagram accounts to connect">Connect a Page</Button> : undefined} />

      {problem && <Alert tone="blocked" title="Could not start the Meta login"><ProblemText message={problem.message} reference={problem.reference} /></Alert>}

      {returned && <Returned returned={returned} manage={manage} onDone={() => setReturned(null)}
        onBound={(n) => { setReturned(null); setCursors([null]); reload(); toast(n === 1 ? '1 account connected' : `${n} accounts connected`, 'done', 'It shows in the list below with its status.'); }} />}

      <VStack gap={4}>
        <QueryState query={list} what="connected accounts">
          {() => items.length ? (
            <Grid columns={{ minWidth: 340, repeat: 'fill' }} gap={4} data-tour="accounts-list">
              {items.map((a) => <AccountCard key={a.id} account={a} manage={manage} onChanged={reload} />)}
            </Grid>
          ) : (
            <EmptyState icon="globe" title="No accounts connected"
              description={manage ? 'Marketing cannot publish anywhere yet. Use Connect a Page to log in to Meta and choose the accounts.' : 'Marketing cannot publish anywhere yet. An administrator who manages members connects the accounts.'} />
          )}
        </QueryState>
        {list.isSuccess && (
          <ListPager page={cursors.length} pageSize={limit} shown={items.length} hasMore={!!next} sizes={PAGE_SIZES} what="accounts"
            onPage={toPage} onPageSize={(n) => { setLimit(n); setCursors([null]); }} />
        )}
      </VStack>
    </VStack>
  );
}

/* ---------- Coming back from Meta ---------- */

function Returned({ returned, manage, onDone, onBound }: { returned: ReturnedFromMeta; manage: boolean; onDone: () => void; onBound: (n: number) => void }): ReactElement | null {
  const asked = manage && returned.outcome !== 'reconnected' && !!returned.connectionId;
  const connection = useQuery({
    queryKey: ['accounts', 'connection', returned.connectionId],
    queryFn: ({ signal }) => channelAccountsApi.connection(returned.connectionId as string, signal),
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
    return <Alert tone="waiting" title="This Meta login was already used" action={dismiss}>Its accounts were already connected, or it expired. Nothing changed. Start another with Connect a Page.</Alert>;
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
      if (isApiError(e) && e.status !== 0 && e.status < 500 && e.status !== 429) attempt.current = null;
    }
  };

  return (
    <Modal open onClose={onClose} title="Choose the accounts to connect" icon="globe"
      subtitle="Meta listed these accounts for your login. Nothing is connected until you choose."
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
          {connection.candidates.map((c) => <Candidate key={`${c.channel}-${c.provider_account_id}`} candidate={c} on={picked.has(c.provider_account_id)} onChange={(on) => toggle(c.provider_account_id, on)} />)}
        </VStack>
        <Text type="supporting" color="secondary">Marketing keeps only the access Meta grants for each account you pick. Your Meta password is never seen.</Text>
      </VStack>
    </Modal>
  );
}

function Candidate({ candidate: c, on, onChange }: { candidate: ConnectCandidate; on: boolean; onChange: (on: boolean) => void }): ReactElement {
  const notes = [
    c.handle ? `@${c.handle}` : null,
    c.already_connected ? 'Already connected' : null,
    !c.can_publish && !c.already_connected ? `Cannot publish yet: Meta did not grant ${c.missing_permissions.join(', ') || 'a permission'}. It can still be connected and fixed later.` : null,
  ].filter(Boolean).join(' · ');
  return (
    <CheckboxInput label={`${PLATFORM_NAME[c.channel]}: ${c.name}`} description={notes || undefined} value={on} onChange={onChange}
      isDisabled={c.already_connected} disabledMessage={c.already_connected ? 'Already connected to Marketing' : undefined} />
  );
}

/* ---------- One account ---------- */

function AccountCard({ account: a, manage, onChanged }: { account: ChannelAccountRead; manage: boolean; onChanged: () => void }): ReactElement {
  const { toast } = useToast();
  const [confirm, setConfirm] = useState(false);
  const [showCaps, setShowCaps] = useState(false);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  // One key per action the person takes; kept only while the same action is retried.
  const keys = useRef<Record<string, string | null>>({});
  const keyFor = (action: string): string => (keys.current[action] ??= newConnectKey());
  const settle = (action: string, e: unknown) => { if (!isApiError(e) || (e.status !== 0 && e.status < 500 && e.status !== 429)) keys.current[action] = null; };

  const check = useMutation({ mutationFn: () => channelAccountsApi.check(a.id, keyFor('check')) });
  const disconnect = useMutation({ mutationFn: () => channelAccountsApi.disconnect(a.id, keyFor('disconnect')) });
  const reconnect = useMutation({ mutationFn: () => channelAccountsApi.reconnect(a.id, ACCOUNTS_PATH, keyFor('reconnect')) });

  const doCheck = async () => {
    setProblem(null);
    try {
      const r = await check.mutateAsync();
      keys.current.check = null;
      toast(`${r.name} checked with Meta`, 'done', `Status: ${accountWord(r.state)}.`);
      onChanged();
    } catch (e) { settle('check', e); setProblem(accountProblem(e)); }
  };
  const doReconnect = async () => {
    setProblem(null);
    try {
      const started = await reconnect.mutateAsync();
      const target = loginTarget(started.authorization_url, window.location.origin);
      keys.current.reconnect = null;
      if (!target) { setProblem({ message: 'Marketing got a Meta login address it will not open. Nothing was changed. Try again; if it happens again, tell the team.' }); return; }
      window.location.assign(target);
    } catch (e) { settle('reconnect', e); setProblem(accountProblem(e)); }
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
  return (
    <Card aria-label={`${a.name}, ${PLATFORM_NAME[a.channel]}`} data-tour="account-card">
      <HStack gap={3} vAlign="center">
        <PlatformLogo platform={a.channel} size={24} />
        <StackItem size="fill">
          <VStack gap={0}>
            <Heading level={3}>{a.name}</Heading>
            <Text type="supporting" color="secondary">{PLATFORM_NAME[a.channel]}{a.handle ? ` · @${a.handle}` : ''}</Text>
          </VStack>
        </StackItem>
      </HStack>
      <HStack gap={2} vAlign="center"><AccountBadge value={a.state} /><Text type="supporting" color="secondary">{a.can_publish ? 'Can publish' : 'Cannot publish'}</Text></HStack>
      {a.state_reason && <Text type="supporting" color={a.can_publish ? 'secondary' : undefined}>{a.state_reason}</Text>}
      {problem && <Alert tone="blocked" title="Nothing was changed"><ProblemText message={problem.message} reference={problem.reference} /></Alert>}
      <MetadataList columns={2}>
        <MetadataListItem label="Connected">{a.connected_by} · {fmtDateTime(a.connected_at)}</MetadataListItem>
        <MetadataListItem label="Access expires">{a.expires_at ? fmtDateTime(a.expires_at) : 'Meta did not say'}</MetadataListItem>
        <MetadataListItem label="Last checked with Meta">{a.last_checked_at ? fmtDateTime(a.last_checked_at) : 'Not checked yet'}</MetadataListItem>
        {a.disconnected_at && <MetadataListItem label="Disconnected">{fmtDateTime(a.disconnected_at)}</MetadataListItem>}
        {a.missing_permissions.length > 0 && <MetadataListItem label="Missing permissions">{a.missing_permissions.join(', ')}</MetadataListItem>}
      </MetadataList>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Button size="sm" variant="secondary" data-tour="account-capabilities" onClick={() => setShowCaps(true)} aria-label={`What ${a.name} can publish`}>What it can publish</Button>
        {manage && !gone && <Button size="sm" variant="secondary" data-tour="account-check" loading={check.isPending} onClick={() => void doCheck()} aria-label={`Check ${a.name} with Meta`}
          tip="Ask Meta for the account's current access and permissions">Check</Button>}
        {manage && <Button size="sm" variant="secondary" data-tour="account-reconnect" loading={reconnect.isPending} onClick={() => void doReconnect()} aria-label={`Reconnect ${a.name}`}
          tip="Log in to Meta again to refresh this account's access">Reconnect</Button>}
        {manage && !gone && <Button size="sm" variant="ghost" data-tour="account-disconnect" onClick={() => setConfirm(true)} aria-label={`Disconnect ${a.name}`}
          tip="Stop Marketing publishing to this account. You confirm first.">Disconnect</Button>}
      </HStack>
      <AlertDialog isOpen={confirm} onOpenChange={setConfirm} title={`Disconnect ${a.name}?`}
        description="Marketing stops publishing to this account and forgets its Meta access. It stays in the list as Disconnected. Posts already live on Meta are not removed. To publish again, reconnect it."
        actionLabel="Disconnect" isActionLoading={disconnect.isPending} onAction={() => doDisconnect()} />
      {showCaps && <Capabilities account={a} onClose={() => setShowCaps(false)} />}
    </Card>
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
const NOT_STATED = 'Meta does not say';

function Capabilities({ account: a, onClose }: { account: ChannelAccountRead; onClose: () => void }): ReactElement {
  const caps = useQuery({ queryKey: ['accounts', 'capabilities', a.id], queryFn: ({ signal }) => channelAccountsApi.capabilities(a.id, signal) });
  return (
    <Modal open onClose={onClose} title={`What ${a.name} can publish`} icon="globe" size="lg"
      subtitle="What the app can publish to this account now, from Meta's limits and the access this account has."
      footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      <QueryState query={caps} what="what this account can publish">
        {(c) => (
          <VStack gap={5}>
            {c.capability_stale && (
              <Alert tone="waiting" title="Connected under an older record">
                This account was connected under {c.connected_under_version}; the current record is {c.capability_version}. Reconnect it to refresh.
              </Alert>
            )}
            <MetadataList columns={2}>
              <MetadataListItem label="Availability">{AVAILABILITY_WORD[c.availability] ?? c.availability}</MetadataListItem>
              <MetadataListItem label="Can publish now">{c.can_publish ? 'Yes' : 'No'}</MetadataListItem>
              <MetadataListItem label="Kinds of post">{c.publishable_content_types.length ? c.publishable_content_types.map((t) => CONTENT_WORD[t] ?? t).join(', ') : 'None until fixed'}</MetadataListItem>
              <MetadataListItem label="Permissions granted">{c.granted_scopes.length ? c.granted_scopes.join(', ') : 'None'}</MetadataListItem>
              {c.missing_permissions.length > 0 && <MetadataListItem label="Missing permissions">{c.missing_permissions.join(', ')}</MetadataListItem>}
              <MetadataListItem label="Caption limit">{c.record.text_max_chars != null ? `${c.record.text_max_chars} characters` : NOT_STATED}</MetadataListItem>
              <MetadataListItem label="Posts a day">{c.record.daily_post_cap != null ? String(c.record.daily_post_cap) : NOT_STATED}</MetadataListItem>
              <MetadataListItem label="Scheduling">{SUPPORT_WORD[c.record.operations.schedule]}</MetadataListItem>
              <MetadataListItem label="Record">{`${c.record.display_name} · ${c.record.api_version} · checked ${c.record.verified_on}`}</MetadataListItem>
            </MetadataList>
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
