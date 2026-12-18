import { CountUp } from '@/components/ui/CountUp';
import type { ReactNode, ReactElement } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Heading, Text } from '@/components/ui/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { EmptyState as AxEmptyState } from '@astryxdesign/core/EmptyState';
import { isApiError } from '@/api/errors';
import type { AccountState, DraftSummary, MediaStatus, PublicationState, ReviewState } from '@/api/workspace';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert, EmptyState, SkeletonRows } from '@/components/ui/Misc';
import { InDevelopmentAnimation } from '@/components/ui/InDevelopmentAnimation';
import { StatArt, type StatArtName } from '@/components/ui/StatArt';
import { InfoTip } from '@/components/ui/InfoTip';
import { Modal } from '@/components/ui/Overlay';
import { SIMULATION_BUILD } from '@/config/env';
import { sessionStorageOrNull } from '@/lib/chunkReload';
import { simToolsOn } from '@/lib/simTools';
import { inDevelopmentNow, type InDevelopmentFeature } from '@/config/inDevelopment';
import { useAuth } from '@/auth/AuthProvider';
import { UI_LOCALE } from '@/lib/utils';
import type { Language } from '@/i18n/translate';
import { useT } from '@/context/LanguageContext';

/* ---------- Status badges: one word each, never colour alone ---------- */

const badge = (map: Record<string, [BadgeVariant, string]>) => ({ value }: { value: string }) => {
  const [variant, text] = map[value] ?? ['neutral', value];
  return <Badge variant={variant}>{text}</Badge>;
};

const VALIDATION_LOOK = {
  NOT_RUN: ['neutral', 'Not validated'], RUNNING: ['brand', 'Checking'], PASS: ['done', 'Passed checks'],
  FAIL: ['blocked', 'Failed'], NEEDS_REVIEW: ['waiting', 'Needs review'], STALE: ['waiting', 'Out of date'],
} satisfies Record<DraftSummary['validation'], [BadgeVariant, string]>;
export const ValidationBadge = badge(VALIDATION_LOOK);
/** The word of each check result, the same in badges and filters. */
export const validationWord = (v: DraftSummary['validation']): string => VALIDATION_LOOK[v][1];

const REVIEW_LOOK = {
  NOT_SUBMITTED: ['neutral', 'Not submitted'], PENDING: ['waiting', 'Waiting for review'], APPROVED: ['done', 'Approved'],
  CHANGES_REQUESTED: ['blocked', 'Changes requested'], REJECTED: ['blocked', 'Rejected'], STALE: ['waiting', 'Out of date'],
} satisfies Record<ReviewState, [BadgeVariant, string]>;
export const ReviewBadge = badge(REVIEW_LOOK);
/** The word of each review state, the same in badges and filters. */
export const reviewWord = (v: ReviewState): string => REVIEW_LOOK[v][1];

const PUBLICATION_LOOK = {
  SCHEDULED: ['brand', 'Scheduled'], QUEUED: ['brand', 'Queued'], PROCESSING: ['brand', 'Sending'], PUBLISHED: ['done', 'Published'],
  PARTIAL: ['waiting', 'Partly published'], FAILED: ['blocked', 'Failed'], BLOCKED: ['blocked', 'Blocked'], CANCELLED: ['neutral', 'Cancelled'],
  UNKNOWN: ['waiting', 'Not confirmed'], MANUAL: ['neutral', 'Post by hand'],
} satisfies Record<PublicationState, [BadgeVariant, string]>;
export const PublicationBadge = badge(PUBLICATION_LOOK);
/** The word of each publication status, the same in badges and filters. */
export const publicationWord = (v: PublicationState): string => PUBLICATION_LOOK[v][1];

export const MediaBadge = badge({
  AVAILABLE: ['done', 'Available'], PENDING_CHECK: ['brand', 'Being checked'], BLOCKED: ['blocked', 'Blocked'], EXPIRED: ['neutral', 'Licence expired'],
} satisfies Record<MediaStatus, [BadgeVariant, string]>);

const ACCOUNT_LOOK = {
  CONNECTED: ['done', 'Connected'], TEST_ONLY: ['brand', 'Test only'], PENDING_APP_REVIEW: ['waiting', 'App review pending'],
  PERMISSION_MISSING: ['blocked', 'Permission missing'], EXPIRED: ['blocked', 'Expired'], REVOKED: ['blocked', 'Revoked'], DISCONNECTED: ['neutral', 'Disconnected'],
} satisfies Record<AccountState, [BadgeVariant, string]>;
export const AccountBadge = badge(ACCOUNT_LOOK);
/** The word of each account status, the same in badges and filters. */
export const accountWord = (v: AccountState): string => ACCOUNT_LOOK[v][1];

export const SeverityBadge = badge({ critical: ['blocked', 'Critical'], major: ['blocked', 'Major'], minor: ['waiting', 'Minor'] });

export const GATE_LABEL: Record<string, string> = { completeness: 'Completeness', study_facts: 'Study facts', policy: 'Policy rules', media: 'Image and media', reviewer_gate: 'Reviewer sign-off', channel_readiness: 'Channel readiness' };
export const ROLE_LABEL: Record<string, string> = { creator: 'Creator', reviewer: 'Reviewer', policy_admin: 'Policy administrator', publisher: 'Publisher', admin: 'Administrator' };

/* ---------- Metric tile ---------- */

/** A headline number with what it counts (the Astryx scorecard tile). */
export function StatCard({ label, value, note, action, info, art, live, 'data-tour': tour }: {
  label: string; value: ReactNode; note?: string; action?: ReactNode;
  /** What the label means, behind an info icon beside it (text from config/help). */
  info?: string;
  /** The coloured picture at the right (client review, 16 Dec 2026). */
  art: StatArtName;
  /** A green dot that keeps pulsing beside the value, for something in use right now. Its words, for screen readers. */
  live?: string;
  /** The name a page tour step uses to light up this tile (config/help). */
  'data-tour'?: string;
}): ReactElement {
  const t = useT();
  label = t(label);
  note = note && t(note);
  const body = (
      <VStack gap={1}>
        {info
          ? <HStack gap={1} vAlign="center"><Text type="label" color="secondary">{label}</Text><InfoTip text={info} label={t('What "{label}" means', { label })} /></HStack>
          : <Text type="label" color="secondary">{label}</Text>}
        <HStack gap={2} vAlign="center">
          {live && <StatusDot variant="success" label={t(live)} isPulsing />}
          <Heading level={2} accessibilityLevel={3}>{typeof value === 'number' ? <CountUp value={value} /> : value}</Heading>
        </HStack>
        {note && <Text type="supporting" color="secondary">{note}</Text>}
        {action}
      </VStack>
  );
  return (
    <AxCard padding={5} elevation="low" data-stat-card data-tour={tour}>
      <StatArt name={art} />
      {body}
    </AxCard>
  );
}

/* ---------- Loading, empty and error in one place ---------- */

/**
 * Loading skeleton, "not available yet" (endpoint not built: 404, 405 or 501), a
 * permission answer, or a retryable error; otherwise the content.
 */
export function QueryState<T>({ query, children, what, empty }: {
  /** A query, or a paged (infinite) query: only these fields are read. */
  query: Pick<UseQueryResult<T>, 'isPending' | 'isError' | 'error' | 'data'> & { refetch: () => Promise<unknown> };
  children: (data: T) => ReactNode;
  /** What is being loaded, in words ("the media library"). */
  what: string;
  /** Shown when the data is an empty list. */
  empty?: ReactNode;
}): ReactElement {
  const t = useT();
  what = t(what);
  if (query.isPending) return <><SkeletonRows rows={4} /><VisuallyHidden><span role="status">{t('Loading {what}', { what })}</span></VisuallyHidden></>;
  if (query.isError) {
    const e = query.error;
    // These are lists: a 404 means the API has no such endpoint yet, the same as 405 or 501.
    if (isApiError(e) && (e.kind === 'not_implemented' || e.kind === 'not_found')) {
      return <EmptyState icon="clock" title="Not available yet" description={t('The backend does not provide {what} yet. It appears here once it is connected.', { what })} />;
    }
    if (isApiError(e) && e.kind === 'forbidden') {
      return <EmptyState kind="locked" title="No permission" description={t('Your role cannot see {what} in this organisation.', { what })} />;
    }
    return (
      <Alert tone="blocked" title={t('Could not load {what}', { what })}
        action={<Button size="sm" variant="secondary" icon="refresh" onClick={() => void query.refetch()}>Try again</Button>}>
        {isApiError(e) ? e.message : t('Try again in a moment.')}
      </Alert>
    );
  }
  if (Array.isArray(query.data) && query.data.length === 0 && empty) return <>{empty}</>;
  // Neither pending nor failed, so the query has its data.
  return <>{children(query.data as T)}</>;
}

/** Section heading inside a page, with a hint and optional actions at the end. */
export function SectionTitle({ title, description, actions, 'data-tour': tour }: { title: string; description?: string; actions?: ReactNode; 'data-tour'?: string }): ReactElement {
  const t = useT();
  return (
    <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap" data-tour={tour}>
      <VStack gap={1}>
        <Heading level={2}>{t(title)}</Heading>
        {description && <Text type="supporting" color="secondary">{t(description)}</Text>}
      </VStack>
      {actions && <HStack gap={2} vAlign="center" wrap="wrap">{actions}</HStack>}
    </HStack>
  );
}

/**
 * True only in a simulation build running in simulation mode. Wording about
 * dummy data or "nothing was sent" is shown only then, so a real build never
 * says something that is not true for it.
 */
export function useIsSimulation(): boolean {
  const { mode } = useAuth();
  return SIMULATION_BUILD && mode === 'simulation';
}

/** The Simulation tools cards: simulation only, and only in a tab opened with ?simtools=1 (lib/simTools). */
export function useSimTools(): boolean {
  return useIsSimulation() && simToolsOn(sessionStorageOrNull());
}

/**
 * Whether a feature is still hidden as in development. Real builds follow
 * config/inDevelopment.ts; the simulation shows every built feature, so its
 * screens can be built and reviewed against dummy data before the API exists.
 */
export function useInDevelopment(feature: InDevelopmentFeature): boolean {
  return inDevelopmentNow(feature, useIsSimulation());
}

/** Simulation data must never pass for live evidence. Renders nothing in a real build. */
export function SimulationNote({ children }: { children: ReactNode }): ReactElement | null {
  return useIsSimulation() ? <Text type="supporting" color="secondary">{children}</Text> : null;
}

/**
 * The one screen for a feature that is not in the current delivery plan (no
 * Jira ticket, or outside the demo): an Astryx EmptyState with the
 * in-development animation, shown where the feature would be. The feature's
 * own code stays in place for when it is planned.
 */
export function InDevelopment({ feature, description }: { feature: string; description?: string }): ReactElement {
  const t = useT();
  return (
    <VStack padding={6} hAlign="center">
      <AxEmptyState
        icon={<InDevelopmentAnimation />}
        title={t('In development: {feature}', { feature: t(feature) })}
        description={t(description ?? 'This feature is being built and will be available soon.')}
        headingLevel={2}
      />
    </VStack>
  );
}

/** The same, in a dialog: for a button whose action is still being developed. */
export function InDevelopmentDialog({ feature, description, onClose }: { feature: string; description?: string; onClose: () => void }): ReactElement {
  const t = useT();
  return (
    <Modal open onClose={onClose} title={t(feature)} footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      <InDevelopment feature={feature} description={description} />
    </Modal>
  );
}

// Formatters are created once and reused (JS-56). Units and numbers follow the viewer's locale.
const SIZE = {
  byte: new Intl.NumberFormat(undefined, { style: 'unit', unit: 'byte', unitDisplay: 'short' }),
  kilobyte: new Intl.NumberFormat(undefined, { style: 'unit', unit: 'kilobyte', unitDisplay: 'short', maximumFractionDigits: 0 }),
  megabyte: new Intl.NumberFormat(undefined, { style: 'unit', unit: 'megabyte', unitDisplay: 'short', maximumFractionDigits: 1 }),
};
const RELATIVE: Record<Language, Intl.RelativeTimeFormat> = {
  en: new Intl.RelativeTimeFormat(UI_LOCALE, { numeric: 'auto' }),
  es: new Intl.RelativeTimeFormat('es', { numeric: 'auto' }),
};

/** File size in decimal units: "512 byte", "48 kB", "3.2 MB". */
export function fmtBytes(n: number): string {
  if (n >= 1e6) return SIZE.megabyte.format(n / 1e6);
  if (n >= 1e3) return SIZE.kilobyte.format(n / 1e3);
  return SIZE.byte.format(n);
}

/**
 * "3 hours ago", "in 2 days" ("hace 3 horas" in Spanish): for lists. Exact time goes in a tooltip or detail
 * view. `now` is required and comes from useNow(), never Date.now() in render.
 */
export function relTime(iso: string, now: number, lang: Language = 'en'): string {
  const d = (Date.parse(iso) - now) / 1000;
  const rtf = RELATIVE[lang];
  const abs = Math.abs(d);
  if (abs < 60) return rtf.format(Math.round(d), 'second');
  if (abs < 3600) return rtf.format(Math.round(d / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(d / 3600), 'hour');
  return rtf.format(Math.round(d / 86400), 'day');
}
