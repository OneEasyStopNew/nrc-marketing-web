import { useState, type ReactElement } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { adAccountsApi, type RejectedAdRead, type SocialSetRead } from '@/api/adAccounts';
import { newConnectKey } from '@/api/channelAccounts';
import { isApiError } from '@/api/errors';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Alert } from '@/components/ui/Misc';
import { adAccountKey, useAdSocialSets } from '@/pages/ads/useAdAccount';
import { META_POLICY_LINKS, dismissWeek, dismissedWeek, isoWeek } from './reviewReminder';

/**
 * Meta policy alerts on Home (NRC-70), for the logins that manage rules (policy administrators)
 * and administrators.
 *
 * - Rejections: Meta's own verdict on NRC's ads. For each social set with an ad account, Home runs
 *   the ad account health check (the same one as Check now on the Ads page; it reads from Meta and
 *   changes nothing there) at most once every 6 hours, and lists the ads Meta disapproved with
 *   Meta's reasons. The check needs membership:manage, so only administrators see this part.
 * - Weekly reminder: Meta has no feed for policy changes, so once a week the reminder links to
 *   Meta's standards. "Done for this week" hides it in this browser until next Monday.
 */

/** The health check asks Meta; once every 6 hours per social set is enough for a reminder. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const ADS_PATH = '/marketing/ads';

export function MetaPolicyAlerts(): ReactElement | null {
  const { can } = useAuth();
  const { context } = useSession();
  const roles = context.roles;
  const isAdmin = roles.includes('admin') && can('membership:manage');
  const managesRules = isAdmin || roles.includes('policy_admin');
  if (!managesRules) return null;
  return (
    <section aria-label="Meta policy alerts">
      <VStack gap={3}>
        {isAdmin && <Rejections />}
        <WeeklyReview />
      </VStack>
    </section>
  );
}

interface SetRejections { set: SocialSetRead; ads: RejectedAdRead[] }

function Rejections(): ReactElement | null {
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const client = useQueryClient();
  const sets = useAdSocialSets();
  const checks = useQueries({
    queries: (sets.data?.items ?? []).map((set) => ({
      queryKey: ['ads', tenant, 'policy-alerts', set.id],
      queryFn: async ({ signal }: { signal: AbortSignal }): Promise<SetRejections | null> => {
        try {
          const account = await adAccountsApi.get(set.id, signal);
          if (account.state === 'DISCONNECTED') return null;
        } catch (e) {
          if (isApiError(e) && e.status === 404) return null;
          throw e;
        }
        const health = await adAccountsApi.check(set.id, newConnectKey());
        client.setQueryData(adAccountKey(tenant, set.id), health.ad_account);
        return health.checked && health.recent_rejections.length ? { set, ads: health.recent_rejections } : null;
      },
      staleTime: CHECK_EVERY_MS,
      gcTime: CHECK_EVERY_MS,
      refetchOnWindowFocus: false,
      retry: false,
    })),
  });

  // A check that fails (Meta did not answer, the token expired) is shown on the Ads page, where
  // the account is managed. Home only raises what Meta did answer.
  const found = checks.flatMap((c) => (c.data ? [c.data] : []));
  if (!found.length) return null;
  return (
    <VStack gap={3}>
      {found.map(({ set, ads }) => (
        <Alert key={set.id} tone="waiting"
          title={`Meta rejected ${ads.length === 1 ? '1 ad' : `${ads.length} ads`} in ${set.name}`}
          action={(
            <HStack gap={2}>
              <Button size="sm" variant="secondary" href={ADS_PATH}>Open Ads</Button>
              <Button size="sm" variant="secondary" endIcon="link" href={META_POLICY_LINKS[0].href} target="_blank" rel="noopener noreferrer"
                tip="Opens Meta's advertising standards in a new tab.">Review the rules</Button>
            </HStack>
          )}>
          <VStack gap={3}>
            <Text type="supporting">Meta's reasons are below. Check whether a rule in Marketing needs to change, then fix the ad on the Ads page.</Text>
            {ads.map((ad) => (
              <HStack key={ad.ad_id} gap={2} vAlign="start">
                <Icon name="x-circle" color="secondary" />
                <VStack gap={0.5}>
                  <Text type="label" wordBreak="break-word">{ad.name}</Text>
                  {ad.reasons.length
                    ? ad.reasons.map((reason) => <Text key={reason} type="supporting" color="secondary" wordBreak="break-word">{reason}</Text>)
                    : <Text type="supporting" color="secondary">Meta gave no reason.</Text>}
                </VStack>
              </HStack>
            ))}
          </VStack>
        </Alert>
      ))}
    </VStack>
  );
}

function WeeklyReview(): ReactElement | null {
  const { me, context } = useSession();
  const tenant = context.tenant.tenant_id;
  const [week] = useState(() => isoWeek(Date.now()));
  const [hidden, setHidden] = useState(() => dismissedWeek(tenant, me.user_id) === week);
  if (hidden) return null;
  const done = (): void => { dismissWeek(tenant, me.user_id, week); setHidden(true); };
  return (
    <Alert tone="info" title="Weekly check: Meta's ad rules"
      action={<Button size="sm" variant="secondary" onClick={done}>Done for this week</Button>}>
      <VStack gap={2}>
        <Text type="supporting">Meta changes its ad rules often and does not announce each change. Look over them this week, and tell the policy team if a rule in Marketing needs to change.</Text>
        <HStack gap={2} wrap="wrap">
          {META_POLICY_LINKS.map((l) => (
            <Button key={l.href} size="sm" variant="ghost" endIcon="link" href={l.href} target="_blank" rel="noopener noreferrer">{l.label}</Button>
          ))}
        </HStack>
      </VStack>
    </Alert>
  );
}
