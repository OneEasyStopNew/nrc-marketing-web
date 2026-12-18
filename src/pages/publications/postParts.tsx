import { useMemo, useState, type ReactElement } from 'react';
import { useQuery } from '@tanstack/react-query';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { useTableRowExpansion, type TablePlugin } from '@astryxdesign/core/Table';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { creativesApi } from '@/api/creatives';
import { socialSetsApi } from '@/api/socialAccess';
import { PlatformLogo, platformName, type Platform } from '@/components/ui/PlatformLogo';
import { rowOpens } from '@/components/ui/rowOpens';
import { Text } from '@/components/ui/Text';
import { Person } from '@/lib/people';
import { postTitle } from '@/lib/postTitle';
import { fmtMoment, zoneWords, deviceZone } from '@/lib/moment';
import { useMembers } from '@/pages/shared/queries';
import { roleNames } from '@/components/layout/AppLayout';
import { useT } from '@/context/LanguageContext';
import { plainTx, type Tx } from '@/pages/create/tx';
import type { WhenShown } from './pubList';

/**
 * The cells every list of posts shares (client review, 16 Dec 2026): Scheduled and published, and the
 * planner's tabs. The post by its brief, the account with its social set, the real time with its
 * time zone, who posted it, and the reason a post failed or was blocked.
 */

const KEEP = 5 * 60_000;

/* ---------- The post ---------- */

/**
 * The first line of a post's brief. The lists of publications send no brief, so it is read from the
 * post; `fallback` is shown when it cannot be read (a post the person may not open).
 */
export function usePostName(creativeId: string, fallback: string, enabled = true): string {
  const t = useT();
  const tenant = useSession().context.tenant.tenant_id;
  const post = useQuery({
    queryKey: ['creative-for-validation', tenant, creativeId],
    queryFn: ({ signal }) => creativesApi.get(creativeId, signal),
    enabled, staleTime: KEEP, retry: false,
  });
  if (enabled && post.isPending) return t('Loading the brief');
  const brief = post.data?.creative.current_prompt;
  return brief?.trim() ? postTitle({ prompt: brief }) : fallback;
}

/* ---------- The account ---------- */

/** At most this many social sets are read for their accounts: the API has no set on an account yet. */
const MAX_SETS = 25;

/** The social set of each account, by account id. Empty when the person cannot see the sets. */
export function useAccountSets(): ReadonlyMap<string, string> {
  const tenant = useSession().context.tenant.tenant_id;
  const sets = useQuery({
    queryKey: ['social-sets', tenant, 'of-accounts'],
    queryFn: async ({ signal }) => {
      const { items } = await socialSetsApi.list({ limit: 100 }, signal);
      const named = await Promise.all(items.filter((s) => s.account_count > 0).slice(0, MAX_SETS)
        .map(async (s) => (await socialSetsApi.accounts(s.id, { limit: 100 }, signal)).items.map((a) => [a.id, s.name] as const)));
      return named.flat();
    },
    staleTime: KEEP, retry: false,
  });
  return useMemo(() => new Map(sets.data ?? []), [sets.data]);
}

/** "Doral" reads "Doral set" under an account, so it is not taken for a place or a person. */
export const setWords = (name: string, t: Tx = plainTx): string => (/\bset$/i.test(name.trim()) ? name.trim() : t('{name} set', { name: name.trim() }));

/** Connected accounts, with this account marked (AccountsPage reads `account`). */
export const accountHref = (accountId: string): string => `/marketing/integrations?account=${encodeURIComponent(accountId)}`;

/** Logo and account (opens it in Connected accounts), with its social set and the live post under the name. */
export function AccountCell({ channel, accountId, name, set, permalink }: {
  channel: Platform; accountId: string; name: string | undefined; set: string | undefined; permalink?: string | null;
}): ReactElement {
  const t = useT();
  const { can } = useAuth();
  const opens = !!name && (can('publication:manage') || can('membership:manage'));
  return (
    <HStack gap={2} vAlign="start">
      <PlatformLogo platform={channel} size={16} />
      <VStack gap={0.5} hAlign="start">
        {opens ? <Link href={accountHref(accountId)}>{name}</Link> : <Text type="body">{name ?? t('An account you cannot see')}</Text>}
        {set && <Text type="supporting" color="secondary">{setWords(set, t)}</Text>}
        {permalink && <Link href={permalink} target="_blank" type="supporting" aria-label={name ? t('Open the post on {platform} ({name})', { platform: platformName(channel), name }) : t('Open the post on {platform}', { platform: platformName(channel) })}>{t('Open on {platform}', { platform: platformName(channel) })}</Link>}
      </VStack>
    </HStack>
  );
}

/* ---------- When, and who ---------- */

/** The time, with the clock it is on under it. */
export function WhenText({ when: w }: { when: WhenShown }): ReactElement {
  const t = useT();
  switch (w.kind) {
    case 'published':
    case 'due': return <TwoLines first={fmtMoment(w.at)} second={zoneWords(deviceZone(), t)} />;
    case 'planned': return <TwoLines first={fmtMoment(w.time, true)} second={zoneWords(w.zone, t)} />;
    case 'reading': return <Text type="body" color="secondary">{t('Loading the time')}</Text>;
    case 'unknown': return <Text type="body" color="secondary">{t('Time not available')}</Text>;
    case 'not-sent': return <Text type="body">{t('Not sent')}</Text>;
    default: return <Text type="body">{t('As soon as possible')}</Text>;
  }
}

function TwoLines({ first, second }: { first: string; second: string }): ReactElement {
  return (
    <VStack gap={0.5}>
      <Text type="body" hasTabularNumbers>{first}</Text>
      <Text type="supporting" color="secondary">{second}</Text>
    </VStack>
  );
}

/** Who sent or scheduled the post, with their role. Only an administrator may read the roles (GET /members). */
export function PostedBy({ id }: { id: string }): ReactElement {
  const t = useT();
  const { can } = useAuth();
  const members = useMembers(can('membership:manage'));
  const roles = members.data?.find((m) => m.user_id === id)?.roles ?? [];
  return (
    <VStack gap={0.5}>
      <Text type="body"><Person id={id} /></Text>
      {roles.length > 0 && <Text type="supporting" color="secondary" maxLines={1}>{roleNames(roles).map((r) => t(r)).join(', ')}</Text>}
    </VStack>
  );
}

/* ---------- Why it failed ---------- */

interface WhyRows<T extends Record<string, unknown>> {
  keyOf: (item: T) => string;
  /** The reason; undefined for a row that has none. */
  whyOf: (item: T) => string | undefined;
  nameOf: (item: T) => string;
  /** What a click on a row without a reason does; the row's own link does the same. */
  onOpen: (item: T) => void;
}

/**
 * Rows that open their reason under them (option 7C): a click on a row that has one, or on its arrow, opens
 * and closes it. A row without a reason opens the post. All four functions must be stable.
 */
export function useWhyRows<T extends Record<string, unknown>>({ keyOf, whyOf, nameOf, onOpen }: WhyRows<T>): Record<'open' | 'why', TablePlugin<T>> {
  const t = useT();
  const [expandedKeys, setExpanded] = useState<Set<string>>(new Set());
  const onToggle = useMemo(() => (key: string) => setExpanded((was) => {
    const next = new Set(was);
    if (!next.delete(key)) next.add(key);
    return next;
  }), []);
  const why = useTableRowExpansion<T>({
    expandedKeys, onToggle, getRowKey: keyOf,
    getRowLabel: (item) => t('why {name} was not posted', { name: nameOf(item) }),
    getIsItemExpandable: (item) => !!whyOf(item),
    renderExpanded: (item) => <Text type="body" wordBreak="break-word"><strong>{t('Why:')}</strong> {whyOf(item)}</Text>,
  });
  const open = useMemo(() => rowOpens<T>((item) => (whyOf(item) ? onToggle(keyOf(item)) : onOpen(item)), { hasLink: true }), [whyOf, keyOf, onToggle, onOpen]);
  return { open, why };
}
