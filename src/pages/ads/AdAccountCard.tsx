import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { PagedRows } from '@/components/ui/PagedRows';
import { RadioList, RadioListItem } from '@/components/ui/fields';
import { Text } from '@/components/ui/Text';
import { useAuth, useSession } from '@/auth/AuthProvider';
import {
  adAccountsApi, type AdAccountFacts, type AdAccountHealthRead, type MetaAdsConnectionRead, type SocialSetAdAccountRead, type SocialSetRead,
} from '@/api/adAccounts';
import { newConnectKey } from '@/api/channelAccounts';
import { http } from '@/api/http';
import { isApiError } from '@/api/errors';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHead } from '@/components/ui/Card';
import { MetaLogo } from '@/components/ui/PlatformLogo';
import { Select } from '@/components/ui/Form';
import { Icon } from '@/components/ui/Icon';
import { Alert, EmptyState, SkeletonRows } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { useToast } from '@/components/ui/Toast';
import { goToMeta, outcomeFromUrl, type ReturnedFromMeta } from '@/lib/metaReturn';
import { dropTab, holdTab } from '@/lib/newTab';
import { fmtDateTime } from '@/lib/utils';
import type { AccountProblem } from '@/pages/accounts/accountRules';
import { loginTarget } from '@/pages/accounts/accountRules';
import { ProblemText } from '@/pages/publications/publishParts';
import { AccountBadge, QueryState, accountWord, useSimTools } from '@/pages/shared/ui';
import { adAccountProblem, adsFailedMessage, adsSetPath, metaStatusText, paymentNotice, spendText } from './adAccountRules';
import { adAccountKey, useAdSocialSets, useAdsConnection, useSetAdAccount } from './useAdAccount';
import { Person } from '@/lib/people';
import { useT } from '@/context/LanguageContext';

/**
 * The Meta ad account of a social set (NRC-51, API PR #55), live in every build. An administrator
 * connects it with a Meta login that asks only for the ads permissions, picks one ad account,
 * sees its state and what Marketing may do with it, runs the health check and can disconnect it.
 * Nothing here creates, pays for or shows an ad. Every ad account call needs membership:manage,
 * so other roles see a note instead and nothing is asked.
 */
export function AdAccountCard({ setId, primary }: {
  /** The social set from the address (/marketing/ads/sets/:setId), else the first one. */
  setId?: string;
  /** Whether Connect is the page's one primary button. */
  primary: boolean;
}): ReactElement {
  const { can } = useAuth();
  const t = useT();
  if (!can('membership:manage')) {
    return (
      <Card aria-label={t('Ad account')} data-tour="ads-account">
        <CardHead title="Meta ad account" lead={<MetaLogo decorative />} />
        <Text type="supporting" color="secondary">{t("An administrator connects NRC's Meta ad account here and checks its health. Ask an administrator if you need its status.")}</Text>
      </Card>
    );
  }
  return <AdminAdAccount setId={setId} primary={primary} />;
}

const MISSING_SET = 'This social set is not available to you. Choose another one.';

function AdminAdAccount({ setId, primary }: { setId?: string; primary: boolean }): ReactElement {
  const location = useLocation();
  const navigate = useNavigate();
  const t = useT();
  const sets = useAdSocialSets();

  // The outcome of the ads login is read once, then taken out of the address so a reload does not repeat it.
  const [returned, setReturned] = useState<ReturnedFromMeta | null>(() => outcomeFromUrl(location.search));
  useEffect(() => {
    if (outcomeFromUrl(location.search)) void navigate(location.pathname, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival

  return (
    <Card aria-label={t('Ad account')} data-tour="ads-account">
      <CardHead title="Meta ad account" lead={<MetaLogo decorative />} />
      <QueryState query={sets} what="the social sets">
        {(page) => {
          const items = page.items;
          if (!items.length) {
            return (
              <EmptyState icon="globe" title="No social set yet"
                description="An ad account is connected to a social set, the group of accounts for one brand or region. This organisation has none yet, so there is nothing to connect it to." />
            );
          }
          const fromAddress = setId ? items.find((s) => s.id === setId) : undefined;
          const set = fromAddress ?? items[0];
          return (
            <VStack gap={4}>
              {setId && !fromAddress && <Alert tone="waiting" title={t('Social set not found')}>{t(MISSING_SET)}</Alert>}
              {items.length > 1 && (
                <Select label="Social set" info="The group of accounts whose ad account you want to see. Pick another set to switch." value={set.id} onChange={(e) => { const to = adsSetPath(e.target.value); if (to) void navigate(to); }}>
                  {items.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              )}
              {page.next_cursor && <Text type="supporting" color="secondary">{t('Showing the first {n} social sets.', { n: items.length })}</Text>}
              {returned && fromAddress && <Returned returned={returned} set={fromAddress} onDone={() => setReturned(null)} />}
              <SetAdAccount key={set.id} set={set} primary={primary} />
              <PaymentSimTools setId={set.id} />
            </VStack>
          );
        }}
      </QueryState>
    </Card>
  );
}

/** Simulation only (?simtools=1): the payment state Meta reports (API PR 84), to see each warning. */
function PaymentSimTools({ setId }: { setId: string }): ReactElement | null {
  const simTools = useSimTools();
  const { context } = useSession();
  const client = useQueryClient();
  const t = useT();
  if (!simTools) return null;
  const set = async (mode: 'OK' | 'NEAR_CAP' | 'PAYMENT_FAILED' | null) => {
    await http.post('/__sim/ad-account-payment', z.unknown(), { mode });
    await client.invalidateQueries({ queryKey: adAccountKey(context.tenant.tenant_id, setId) });
  };
  return (
    <VStack gap={2}>
      <Text type="label">{t('Simulation tools')}</Text>
      <HStack gap={2} wrap="wrap">
        <Button size="sm" variant="ghost" onClick={() => void set('PAYMENT_FAILED')}>Make Meta report a failed payment</Button>
        <Button size="sm" variant="ghost" onClick={() => void set('NEAR_CAP')}>Make the spending limit nearly reached</Button>
        <Button size="sm" variant="ghost" onClick={() => void set('OK')}>Payments fine</Button>
        <Button size="sm" variant="ghost" onClick={() => void set(null)}>API before PR 84</Button>
      </HStack>
    </VStack>
  );
}

/* ---------- One social set's ad account ---------- */

/** One key per action the person takes; kept only while the same action is retried. */
function useActionKeys() {
  const keys = useRef<Record<string, string | null>>({});
  return {
    keyFor: (action: string): string => (keys.current[action] ??= newConnectKey()),
    done: (action: string) => { keys.current[action] = null; },
    settle: (action: string, e: unknown) => { if (!isApiError(e) || (e.status !== 0 && e.status < 500 && e.status !== 429)) keys.current[action] = null; },
  };
}

function SetAdAccount({ set, primary }: { set: SocialSetRead; primary: boolean }): ReactElement {
  const { context } = useSession();
  const client = useQueryClient();
  const { toast } = useToast();
  const t = useT();
  const account = useSetAdAccount(set.id);
  const keys = useActionKeys();
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const [health, setHealth] = useState<AdAccountHealthRead | null>(null);
  const [confirm, setConfirm] = useState(false);
  const refused = (e: unknown, step: 'start' | 'other'): AccountProblem => { const p = adAccountProblem(e, step); return { ...p, message: t(p.message) }; };
  const store = (a: SocialSetAdAccountRead) => client.setQueryData(adAccountKey(context.tenant.tenant_id, set.id), a);

  const start = useMutation({ mutationFn: (returnPath: string) => adAccountsApi.connectStart(returnPath, keys.keyFor('connect')) });
  const check = useMutation({ mutationFn: () => adAccountsApi.check(set.id, keys.keyFor('check')) });
  const disconnect = useMutation({ mutationFn: () => adAccountsApi.disconnect(set.id, keys.keyFor('disconnect')) });

  const connect = async () => {
    setProblem(null);
    const returnPath = adsSetPath(set.id);
    if (!returnPath) { setProblem({ message: t('This social set has an id Marketing cannot return to after the Meta login. Nothing was changed. Tell the team.') }); return; }
    const tab = holdTab();
    try {
      const started = await start.mutateAsync(returnPath);
      keys.done('connect');
      const target = loginTarget(started.authorization_url, window.location.origin);
      if (!target) { dropTab(tab); setProblem({ message: t('Marketing got a Meta login address it will not open. Nothing was changed. Try again; if it happens again, tell the team.') }); return; }
      goToMeta(target, tab, () => { void client.invalidateQueries({ queryKey: adAccountKey(context.tenant.tenant_id, set.id) }); });
    } catch (e) { dropTab(tab); keys.settle('connect', e); setProblem(refused(e, 'start')); }
  };
  const doCheck = async () => {
    setProblem(null);
    try {
      const h = await check.mutateAsync();
      keys.done('check');
      store(h.ad_account);
      setHealth(h);
      toast(t('Ad account checked with Meta'), 'done', t('Status: {status}.', { status: t(accountWord(h.ad_account.state)) }));
    } catch (e) { keys.settle('check', e); setProblem(refused(e, 'other')); }
  };
  const doDisconnect = async () => {
    setProblem(null);
    try {
      const a = await disconnect.mutateAsync();
      keys.done('disconnect');
      setConfirm(false);
      setHealth(null);
      store(a);
      toast(t('{name} disconnected', { name: a.name }), 'done', t('Marketing forgot its Meta access. Nothing changed on Meta.'));
    } catch (e) { keys.settle('disconnect', e); setConfirm(false); setProblem(refused(e, 'other')); }
  };

  const problemBox = problem && <Alert tone="blocked" title={t('Nothing was changed')}><ProblemText message={problem.message} reference={problem.reference} /></Alert>;
  const connectButton = (label: string) => (
    <Button variant={primary ? 'primary' : 'secondary'} icon="mega" loading={start.isPending} onClick={() => void connect()}
      tip={t('Log in to Meta. Marketing asks only for the ads permissions, then you choose the ad account.')}>{label}</Button>
  );

  if (account.isPending) return <SkeletonRows rows={3} />;
  if (account.isError) {
    const e = account.error;
    if (isApiError(e) && e.status === 404) {
      return (
        <VStack gap={4}>
          <HStack gap={2} vAlign="center"><StackItem size="static"><Badge variant="neutral">Not connected</Badge></StackItem><StackItem size="fill"><Text type="supporting" color="secondary">{set.name}</Text></StackItem></HStack>
          <Text type="body">{t("No ad account is connected to {name}. Connect NRC's Meta ad account to see its status and check its health before ads go live.", { name: set.name })}</Text>
          <Text type="supporting" color="secondary">{t('The Meta login asks only for business_management, ads_read and ads_management. Nothing is created or spent.')}</Text>
          {problemBox}
          <HStack gap={2}>{connectButton('Connect ad account')}</HStack>
        </VStack>
      );
    }
    const p = refused(e, 'other');
    return (
      <Alert tone="blocked" title={t('Could not load the ad account')}
        action={<Button size="sm" variant="secondary" icon="refresh" onClick={() => void account.refetch()}>Try again</Button>}>
        <ProblemText message={p.message} reference={p.reference} />
      </Alert>
    );
  }

  const a = account.data;
  const gone = a.state === 'DISCONNECTED';
  return (
    <VStack gap={4}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <AccountBadge value={a.state} />
        <Text type="body" weight="semibold" wordBreak="break-word">{a.name}</Text>
        <Text type="supporting" color="secondary">{set.name}</Text>
      </HStack>
      {a.state_reason && <Text type="supporting">{a.state_reason}</Text>}
      {problemBox}
      <MetadataList columns={2} aria-label={t('Ad account details')} data-details="strong">
        <MetadataListItem label={t('Ad account id')}>{a.ad_account_id}</MetadataListItem>
        <MetadataListItem label={t('Business portfolio')}>{a.business_name ?? t('None')}</MetadataListItem>
        <MetadataListItem label={t('Meta status')}>{metaStatusText(a, t)}</MetadataListItem>
        <MetadataListItem label={t('Currency and time zone')}>{a.currency} · {a.timezone_name}</MetadataListItem>
        <MetadataListItem label={t('Spend')}>{spendText(a, undefined, t)}</MetadataListItem>
        <MetadataListItem label={t('Can run ads')}>{a.capabilities.can_deliver ? t('Yes') : t('No')}</MetadataListItem>
        <MetadataListItem label={t('Permissions')}>{a.permissions.length ? a.permissions.join(', ') : t('None')}</MetadataListItem>
        {a.missing_permissions.length > 0 && <MetadataListItem label={t('Missing permissions')}>{a.missing_permissions.join(', ')}</MetadataListItem>}
        <MetadataListItem label={t('Connected')}><Person id={a.connected_by} /> · {fmtDateTime(a.connected_at)}</MetadataListItem>
        <MetadataListItem label={t('Last checked with Meta')}>{a.last_checked_at ? fmtDateTime(a.last_checked_at) : t('Not checked yet')}</MetadataListItem>
        <MetadataListItem label={t('Access expires')}>{a.expires_at ? fmtDateTime(a.expires_at) : t('Meta did not say')}</MetadataListItem>
        {a.disconnected_at && <MetadataListItem label={t('Disconnected')}>{fmtDateTime(a.disconnected_at)}</MetadataListItem>}
      </MetadataList>
      {!gone && a.capabilities.reasons.length > 0 && (
        <Alert tone="waiting" title={t('Why ads cannot run yet')}>
          <VStack gap={1}>{a.capabilities.reasons.map((r) => <Text key={r} type="body">{t(r)}</Text>)}</VStack>
        </Alert>
      )}
      {!gone && <PaymentAlert account={a} />}
      {health && <HealthResult health={health} />}
      <HStack gap={2} vAlign="center" wrap="wrap">
        {gone ? connectButton('Connect ad account') : (
          <>
            <Button size="sm" variant="secondary" icon="refresh" loading={check.isPending} onClick={() => void doCheck()}
              tip={t("Ask Meta for the account's access, status and recently rejected ads. Nothing is changed on Meta.")}>Check now</Button>
            <Button size="sm" variant="secondary" loading={start.isPending} onClick={() => void connect()}
              tip={t('Log in to Meta again and choose an ad account. It replaces this one.')}>Connect another ad account</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(true)} tip={t("Marketing forgets this ad account's Meta access. You confirm first.")}>Disconnect</Button>
          </>
        )}
      </HStack>
      <AlertDialog isOpen={confirm} onOpenChange={setConfirm} title={t('Disconnect {name}?', { name: a.name })}
        description={t("Marketing forgets this ad account's Meta access. It stays listed as Disconnected. Nothing changes on Meta: ads and campaigns there are not touched. To use it again, connect it again.")}
        actionLabel={t('Disconnect')} isActionLoading={disconnect.isPending} onAction={() => doDisconnect()} />
    </VStack>
  );
}

/** Meta's payment state and spending limit (API PR 84). Nothing shows while all is fine. */
function PaymentAlert({ account }: { account: SocialSetAdAccountRead }): ReactElement | null {
  const t = useT();
  const n = paymentNotice(account.payment, account.currency, undefined, t);
  if (!n) return null;
  return (
    <Alert tone={n.tone} title={n.title}
      action={n.billing ? <Button size="sm" variant="secondary" endIcon="link" href={n.billing} target="_blank" rel="noopener noreferrer"
        tip={t("Opens Meta's billing settings in a new tab. Payment methods and limits are managed there.")}>Open Meta billing</Button> : undefined}>
      {n.text}
    </Alert>
  );
}

/** What the health check found: Meta's rejected ads with their review feedback, or none. */
function HealthResult({ health }: { health: AdAccountHealthRead }): ReactElement {
  const t = useT();
  if (!health.checked) return <Alert tone="info" title={t('Not checked')}>{t('The ad account is disconnected, so Meta was not asked.')}</Alert>;
  const r = health.recent_rejections;
  if (!r.length) return <Alert tone="done" title={t('Health check done')}>{t('Meta reports no recently rejected ads.')}</Alert>;
  return (
    <Alert tone="waiting" title={r.length === 1 ? t('Meta rejected 1 ad recently') : t('Meta rejected {n} ads recently', { n: r.length })}>
      <PagedRows rows={r} what="ads">{(shown) => shown.map((ad) => (
          <HStack key={ad.ad_id} gap={2} vAlign="start">
            <Icon name="x-circle" color="secondary" />
            <VStack gap={0.5}>
              <Text type="label" wordBreak="break-word">{ad.name}</Text>
              {ad.reasons.map((reason) => <Text key={reason} type="supporting" color="secondary" wordBreak="break-word">{reason}</Text>)}
            </VStack>
          </HStack>
        ))}</PagedRows>
    </Alert>
  );
}

/* ---------- Coming back from the ads login ---------- */

function Returned({ returned, set, onDone }: { returned: ReturnedFromMeta; set: SocialSetRead; onDone: () => void }): ReactElement | null {
  const t = useT();
  const connection = useAdsConnection(returned.connectionId, returned.outcome !== 'reconnected');
  const refused = (e: unknown): AccountProblem => { const p = adAccountProblem(e, 'other'); return { ...p, message: t(p.message) }; };
  const dismiss = <Button size="sm" variant="secondary" onClick={onDone}>Dismiss</Button>;

  if (returned.outcome === 'reconnected') return null;
  if (!returned.connectionId) return <Alert tone="blocked" title={t('Meta login did not finish')} action={dismiss}>{t(adsFailedMessage(null, returned.reason))}</Alert>;
  if (connection.isPending) return null;
  if (connection.isError) {
    const p = refused(connection.error);
    return <Alert tone="blocked" title={t('Could not read what the Meta login offers')} action={dismiss}><ProblemText message={p.message} reference={p.reference} /></Alert>;
  }
  const c = connection.data;
  if (returned.outcome === 'failed' || c.status === 'FAILED') {
    return <Alert tone="blocked" title={t('Meta login did not finish')} action={dismiss}>{t(adsFailedMessage(c.error_code, returned.reason))}</Alert>;
  }
  if (c.status !== 'AWAITING_SELECTION') {
    return <Alert tone="waiting" title={t('This Meta login was already used')} action={dismiss}>{t('Its ad account was already connected, or it expired. Nothing changed. Start another with Connect ad account.')}</Alert>;
  }
  return <Picker connection={c} set={set} onClose={onDone} />;
}

const facts = (f: AdAccountFacts, t: ReturnType<typeof useT>): string =>
  [t('Id {id}', { id: f.ad_account_id }), f.currency, f.business_name ?? t('No Business portfolio'), metaStatusText(f, t)].join(' · ');

/** Shows the ad accounts the login offers and binds the one the person picks to the social set. */
function Picker({ connection, set, onClose }: { connection: MetaAdsConnectionRead; set: SocialSetRead; onClose: () => void }): ReactElement {
  const { context } = useSession();
  const client = useQueryClient();
  const { toast } = useToast();
  const t = useT();
  const [picked, setPicked] = useState(connection.ad_accounts[0]?.ad_account_id ?? '');
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const attempt = useRef<{ picked: string; key: string } | null>(null);
  const bind = useMutation({ mutationFn: (v: { id: string; key: string }) => adAccountsApi.bind(set.id, { connection_id: connection.connection_id, ad_account_id: v.id }, v.key) });

  const submit = async () => {
    if (!picked) return;
    if (attempt.current?.picked !== picked) attempt.current = { picked, key: newConnectKey() };
    setProblem(null);
    try {
      const a = await bind.mutateAsync({ id: picked, key: attempt.current.key });
      attempt.current = null;
      client.setQueryData(adAccountKey(context.tenant.tenant_id, set.id), a);
      toast(t('Ad account connected'), 'done', t('{name} · {status}.', { name: a.name, status: t(accountWord(a.state)) }));
      onClose();
    } catch (e) {
      const p = adAccountProblem(e, 'other');
      setProblem({ ...p, message: t(p.message) });
      if (isApiError(e) && e.status !== 0 && e.status < 500 && e.status !== 429) attempt.current = null;
    }
  };

  return (
    <Modal open onClose={onClose} title="Choose the ad account" lead={<MetaLogo />}
      subtitle={t('Meta listed these ad accounts for your login. The one you choose is connected to {name}; nothing is connected until you choose.', { name: set.name })}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={bind.isPending} disabled={!picked} onClick={() => void submit()}>Connect this ad account</Button>
        </>
      )}>
      <VStack gap={4}>
        {problem && <Alert tone="blocked" title={t('Nothing was connected')}><ProblemText message={problem.message} reference={problem.reference} /></Alert>}
        {connection.missing_permissions.length > 0 && (
          <Alert tone="waiting" title={t('Meta did not grant every ads permission')}>
            {t('Missing: {list}. The ad account can be connected, but Marketing cannot manage ads until you log in again and allow them.', { list: connection.missing_permissions.join(', ') })}
          </Alert>
        )}
        <RadioList label="Ad accounts Meta listed" labelTooltip="The ad accounts your Meta login can manage. Pick the one this social set should use." value={picked} onChange={setPicked}>
          {connection.ad_accounts.map((f) => <RadioListItem key={f.ad_account_id} value={f.ad_account_id} label={f.name} description={facts(f, t)} />)}
        </RadioList>
        <Text type="supporting" color="secondary">{t('Marketing keeps only the access Meta grants. Your Meta password is never seen.')}</Text>
      </VStack>
    </Modal>
  );
}
