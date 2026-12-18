import type { ReactElement } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@/components/ui/Text';
import { isApiError } from '@/api/errors';
import { policyAlertsApi, type PolicyAlertRead, type PolicyReviewLink } from '@/api/policyAlerts';
import { useSession } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Alert } from '@/components/ui/Misc';
import { useToast } from '@/components/ui/Toast';
import { fmtDateTime } from '@/lib/utils';
import { useT } from '@/context/LanguageContext';

/**
 * Meta policy alerts on Home (NRC-70), for the logins that manage rules (policy administrators) and
 * administrators. Everything comes from the API (PR #126): the hourly ad spend sync opens an alert
 * when Meta disapproves an ad, with Meta's reasons, and the weekly reminder to review Meta's rules
 * is kept per login on the server. Home only reads that list and records dismissals, so a reload,
 * another tab or a second admin never makes anyone ask Meta again.
 *
 * Before the API has the endpoint (404, or 501 in simulation) the section shows nothing.
 */

const ADS_PATH = '/marketing/ads';
/** The alerts change at most once an hour (the sync); a few minutes old is fine. */
const FRESH_MS = 5 * 60 * 1000;

const useTenant = (): string => useSession().context.tenant.tenant_id;
const alertsKey = (tenant: string): unknown[] => ['policy-alerts', tenant];

export function MetaPolicyAlerts(): ReactElement | null {
  const { context } = useSession();
  const roles = context.roles;
  const managesRules = roles.includes('admin') || roles.includes('policy_admin');
  if (!managesRules) return null;
  return <Alerts />;
}

function Alerts(): ReactElement | null {
  const t = useT();
  const tenant = useTenant();
  const list = useQuery({
    queryKey: alertsKey(tenant),
    queryFn: ({ signal }) => policyAlertsApi.list(signal),
    staleTime: FRESH_MS,
    retry: false,
  });

  if (list.isPending) return null;
  if (list.isError) {
    // Not deployed yet (404, or 501 in simulation), or this login lacks the capability: nothing to show.
    if (isApiError(list.error) && [403, 404, 501].includes(list.error.status)) return null;
    return (
      <Alert tone="waiting" title={t('Meta policy alerts could not be loaded')}
        action={<Button size="sm" variant="secondary" onClick={() => void list.refetch()}>Try again</Button>}>
        {t("The Ads page still shows each ad account's state.")}
      </Alert>
    );
  }

  const { items, review_links: links, reminder } = list.data;
  if (!items.length && !reminder.due) return null;
  return (
    <section aria-label={t('Meta policy alerts')}>
      <VStack gap={3}>
        {items.map((a) => <PolicyAlert key={a.id} alert={a} rulesLink={links[0]} />)}
        {reminder.due && <WeeklyReview links={links} />}
      </VStack>
    </section>
  );
}

function PolicyAlert({ alert, rulesLink }: { alert: PolicyAlertRead; rulesLink?: PolicyReviewLink }): ReactElement {
  const t = useT();
  const tenant = useTenant();
  const client = useQueryClient();
  const { toast } = useToast();
  const dismiss = useMutation({
    mutationFn: () => policyAlertsApi.dismiss(alert.id),
    onSuccess: () => client.invalidateQueries({ queryKey: alertsKey(tenant) }),
    onError: () => toast(t('Could not dismiss the alert'), 'blocked', t('Nothing changed. Try again.')),
  });
  const resolved = alert.resolved_at !== null;
  const title = resolved
    ? t('Meta accepts "{name}" again', { name: alert.ad_name })
    : alert.kind === 'META_AD_DISAPPROVED' ? t('Meta rejected the ad "{name}"', { name: alert.ad_name }) : t('Meta flagged the ad "{name}"', { name: alert.ad_name });
  return (
    <Alert tone={resolved ? 'info' : 'waiting'} title={title}
      action={(
        <HStack gap={2} wrap="wrap">
          <Button size="sm" variant="secondary" href={ADS_PATH}>Open Ads</Button>
          {rulesLink && (
            <Button size="sm" variant="secondary" endIcon="link" href={rulesLink.url} target="_blank" rel="noopener noreferrer"
              tip={t('Opens {name} in a new tab.', { name: rulesLink.label })}>Review the rules</Button>
          )}
          <Button size="sm" variant="ghost" loading={dismiss.isPending} onClick={() => dismiss.mutate()}
            tip={t('Hides this alert for everyone in your organisation.')}>Dismiss</Button>
        </HStack>
      )}>
      <VStack gap={2}>
        <Text type="supporting" color="secondary">
          {resolved
            ? t('Resolved {when}. Dismiss it once the team has seen it.', { when: fmtDateTime(alert.resolved_at!) })
            : t('First seen {when}. Check whether a rule in Marketing needs to change, then fix the ad on the Ads page.', { when: fmtDateTime(alert.opened_at) })}
        </Text>
        {alert.reasons.length
          ? alert.reasons.map((reason) => (
            <HStack key={reason} gap={2} vAlign="start">
              <Icon name="x-circle" color="secondary" />
              <Text type="supporting" wordBreak="break-word">{reason}</Text>
            </HStack>
          ))
          : <Text type="supporting" color="secondary">{t('Meta gave no reason.')}</Text>}
      </VStack>
    </Alert>
  );
}

function WeeklyReview({ links }: { links: PolicyReviewLink[] }): ReactElement {
  const t = useT();
  const tenant = useTenant();
  const client = useQueryClient();
  const { toast } = useToast();
  const done = useMutation({
    mutationFn: () => policyAlertsApi.dismissReminder(),
    onSuccess: () => client.invalidateQueries({ queryKey: alertsKey(tenant) }),
    onError: () => toast(t('Could not save that'), 'blocked', t('The reminder stays until it is saved. Try again.')),
  });
  return (
    <Alert tone="info" title={t("Weekly check: Meta's ad rules")}
      action={<Button size="sm" variant="secondary" loading={done.isPending} onClick={() => done.mutate()}>Done for this week</Button>}>
      <VStack gap={2}>
        <Text type="supporting">{t('Meta changes its ad rules often and does not announce each change. Look over them this week, and tell the policy team if a rule in Marketing needs to change.')}</Text>
        {links.length > 0 && (
          <HStack gap={2} wrap="wrap">
            {links.map((l) => (
              <Button key={l.url} size="sm" variant="ghost" endIcon="link" href={l.url} target="_blank" rel="noopener noreferrer">{l.label}</Button>
            ))}
          </HStack>
        )}
      </VStack>
    </Alert>
  );
}
