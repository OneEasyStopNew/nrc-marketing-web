import type { ReactElement } from 'react';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import {
  fmtMoney, type AdAccountState, type Budget, type Campaign, type CampaignStatus, type ChangeKind, type SyncFreshness, type Violation,
} from '@/api/ads';
import { isApiError } from '@/api/errors';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Alert } from '@/components/ui/Misc';
import { fmtDateTime } from '@/lib/utils';
import { ADS_PATH } from './adAccountRules';

export { ADS_PATH };
export const campaignHref = (id: string): string => `${ADS_PATH}/campaigns/${encodeURIComponent(id)}`;
/** "Run as ad" for one publication: the form opens with that post chosen. */
export const runAsAdHref = (publicationId: string): string => `${ADS_PATH}/new?post=${encodeURIComponent(publicationId)}`;

/* ---------- Status words ---------- */

const CAMPAIGN_LOOK: Record<CampaignStatus, [string, BadgeVariant]> = {
  PENDING_ACTIVATION: ['Paused, waiting for activation', 'waiting'],
  ACTIVE: ['Running', 'done'],
  PAUSED: ['Paused', 'neutral'],
  STOPPED: ['Stopped', 'neutral'],
  COMPLETED: ['Finished', 'neutral'],
  REJECTED: ['Rejected by Meta', 'blocked'],
  UNKNOWN: ['Status not known', 'waiting'],
};
export const campaignWord = (s: CampaignStatus): string => CAMPAIGN_LOOK[s][0];
export function CampaignStatusBadge({ value }: { value: CampaignStatus }): ReactElement {
  const [label, variant] = CAMPAIGN_LOOK[value];
  return <Badge variant={variant}>{label}</Badge>;
}

const ACCOUNT_LOOK: Record<AdAccountState, [string, BadgeVariant]> = {
  NOT_CONNECTED: ['Not connected', 'neutral'],
  TEST_ONLY: ['Test only', 'waiting'],
  PENDING_APP_REVIEW: ['Waiting for Meta review', 'waiting'],
  CONNECTED: ['Connected', 'done'],
  PERMISSION_MISSING: ['Permission missing', 'blocked'],
  EXPIRED: ['Connection expired', 'blocked'],
};
export function AdAccountBadge({ value }: { value: AdAccountState }): ReactElement {
  const [label, variant] = ACCOUNT_LOOK[value];
  return <Badge variant={variant}>{label}</Badge>;
}

export const CHANGE_LABEL: Record<ChangeKind, string> = {
  ACTIVATE: 'Activate', PAUSE: 'Pause', RESUME: 'Resume', BUDGET: 'Change budget',
};

/** "Activate", or "Change budget to $40.00 a day". */
export function changeText(kind: ChangeKind, budget: Budget | null, currency?: string): string {
  return kind === 'BUDGET' && budget ? `Change budget to ${budgetText(budget, currency)}` : CHANGE_LABEL[kind];
}

export const budgetText = (b: Budget, currency?: string): string =>
  `${fmtMoney(b.amount, currency)} ${b.type === 'DAILY' ? 'a day' : 'in total'}`;

export const audienceText = (c: Pick<Campaign, 'audience'>): string =>
  `${c.audience.site_preset.label}, ${c.audience.site_preset.radius_mi} mi · ages ${c.audience.age_min}–${c.audience.age_max} · ${LANGUAGE_LABEL[c.audience.language]}`;

export const LANGUAGE_LABEL: Record<'en' | 'es', string> = { en: 'English', es: 'Spanish' };

const FRESHNESS_WORD: Record<SyncFreshness, string> = {
  FRESH: 'Synced', STALE: 'Out of date: last synced', UNAVAILABLE: 'Not synced yet',
};
export const freshnessText = (f: SyncFreshness, at: string | null): string =>
  at ? `${FRESHNESS_WORD[f]} ${fmtDateTime(at)}` : FRESHNESS_WORD.UNAVAILABLE;

/* ---------- Next release label (NRC-55 demo) ---------- */

/** Every ads screen says it is a preview of the next release, with sample data. */
export function NextReleaseNote(): ReactElement {
  return (
    <Alert tone="info" icon="clock" title="Next release · preview">
      Meta ads go live on 15 December. Everything here uses sample data. No ad is created, paid for or shown on Facebook.
    </Alert>
  );
}

/* ---------- Rule evidence (NRC-53) ---------- */

const FIELD_LABEL: Record<Violation['field'], string> = {
  audience: 'Audience', copy: 'Ad text', study: 'Study', budget: 'Budget', dates: 'Dates',
};

/** The violations a 422 AD_RULES_FAILED answer carries, or none. */
export function violationsOf(e: unknown): Violation[] {
  if (!isApiError(e) || e.code !== 'AD_RULES_FAILED') return [];
  const v = (e.details as { violations?: Violation[] } | undefined)?.violations;
  return Array.isArray(v) ? v : [];
}

/** Each broken rule with what matched it and where the rule comes from. */
export function ViolationList({ violations }: { violations: Violation[] }): ReactElement {
  return (
    <Alert tone="blocked" title={`This ad breaks ${violations.length === 1 ? 'a rule' : `${violations.length} rules`}. Nothing was created.`}>
      <VStack gap={3}>
        {violations.map((v) => (
          <VStack key={`${v.rule_id}-${v.evidence}`} gap={0.5}>
            <Text type="label">{FIELD_LABEL[v.field]} · {v.rule_title}</Text>
            <Text type="body" wordBreak="break-word">{v.message}</Text>
            <Text type="supporting" color="secondary" wordBreak="break-word">
              Evidence: “{v.evidence}”{v.source ? ` · ${v.source}` : ''} · {v.rule_id}
            </Text>
          </VStack>
        ))}
      </VStack>
    </Alert>
  );
}
