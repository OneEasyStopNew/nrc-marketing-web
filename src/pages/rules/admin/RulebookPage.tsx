import type { ReactElement } from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Step, Stepper } from '@astryxdesign/core/Stepper';
import { Heading, Text } from '@astryxdesign/core/Text';
import type { PolicyAuditEntry, PolicyBundleDetail } from '@/api/policyAdmin';
import { Badge } from '@/components/ui/Badge';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Alert, PageHeader } from '@/components/ui/Misc';
import { useT } from '@/context/LanguageContext';
import { fmtDateTime } from '@/lib/utils';
import { QueryState } from '@/pages/shared/ui';
import { AUDIT_WORD, BUILD_FAILURE_WORD, BundleStateBadge, BundleStateDot, STATE_HINT, STATE_NOTE } from './labels';
import { NewDraftButton } from './Editing';
import { journeyOf } from './journey';
import { OthersCanDo, StatusActions } from './Lifecycle';
import { Checks, RulesList } from './RulesList';
import { RULEBOOKS_PATH, rulebookHref } from './paths';
import { useRulebook, useRulebookHistory } from './useRulebooks';

/**
 * One rulebook version (NRC-20), laid out as "The journey to active on top":
 * the status buttons in the header, the journey from created to active with
 * who did each step and why, every rule as a row that folds open, the details
 * beside the checks, and the full history. Wording is shown exactly as the
 * API supplies it.
 */
export default function RulebookPage(): ReactElement {
  const { bundleId = '' } = useParams();
  const bundle = useRulebook(bundleId);
  const b = bundle.data;
  const t = useT();
  const title = b ? t('Version {n}', { n: b.version }) : t('Rulebook');
  const { can } = useAuth();

  return (
    <VStack gap={6}>
      <PageHeader
        crumbs={[{ label: 'Rules', to: '/marketing/rules' }, { label: 'Rulebooks', to: RULEBOOKS_PATH }, { label: title }]}
        title={title}
        badge={b && (
          <HStack gap={3} vAlign="center">
            <BundleStateDot state={b.lifecycle_state} />
            {b.is_synthetic && <Badge variant="neutral">Synthetic</Badge>}
          </HStack>
        )}
        description={b?.name}
        actions={b && (
          <StatusActions bundle={b}
            extra={can('policy:manage') ? (primary) => <NewDraftButton bundle={b} primary={primary} /> : undefined} />
        )}
      />
      <QueryState query={bundle} what="this rulebook">
        {(b) => (
          <VStack gap={6}>
            {b.last_error_code && (
              <Alert tone="blocked" title="The last build failed">{t(BUILD_FAILURE_WORD[b.last_error_code])}{' '}{t('The rulebook stays approved; it can be built again.')}</Alert>
            )}
            <JourneyCard bundle={b} />
            <RulesList bundle={b} />
            <Grid columns={{ minWidth: 340, repeat: 'fit' }} gap={6} align="stretch">
              <Details bundle={b} />
              <Checks bundle={b} />
            </Grid>
            <FootNote bundle={b} />
            <History bundleId={b.id} />
          </VStack>
        )}
      </QueryState>
    </VStack>
  );
}

/** Created, sent for review, approved, built, activated: each with its date and person, then what the status means and why. */
function JourneyCard({ bundle: b }: { bundle: PolicyBundleDetail }): ReactElement {
  const t = useT();
  const history = useRulebookHistory(b.id);
  const journey = journeyOf(b, history.data ?? []);
  const state = b.lifecycle_state;
  const tone = state === 'ACTIVE' ? 'success' : state === 'REJECTED' ? 'error' : 'secondary';
  // On a phone the five steps read top to bottom, each with its date and person.
  const narrow = useMediaQuery('(max-width: 640px)');

  return (
    <Card aria-label={t('Journey to active')} data-tour="journey">
      <Stepper activeStep={journey.done} label={t('Steps to active')} orientation={narrow ? 'vertical' : 'horizontal'} horizontalOptions={{ minimumStepWidth: 112, collapsedVariant: 'withLabel' }}>
        {journey.steps.map((s, i) => (
          <Step key={s.label} step={i} label={t(s.label)}
            status={s.failed ? 'error' : i < journey.done ? 'success' : undefined}
            // A step still to come gets a quiet icon, not Astryx's small number badge (too small to read).
            indicator={s.failed ? <Icon name="x" size={16} /> : i < journey.done ? 'auto' : <Icon name="dots-circle" size={16} color="secondary" />}
            description={s.at ? fmtDateTime(s.at) : undefined}>
            {s.by && <Text type="supporting" color="secondary">{s.by}</Text>}
          </Step>
        ))}
      </Stepper>
      <Divider />
      <HStack gap={3} vAlign="start">
        <Icon name={state === 'ACTIVE' ? 'check-circle' : state === 'REJECTED' ? 'x-circle' : 'info'} size={20} color={tone} />
        <StackItem size="fill">
          <HStack gap={6} vAlign="center" wrap="wrap">
            <Text type="body" weight="medium">{t(STATE_HINT[state])}</Text>
            {journey.reason && <Text type="body" color="secondary" wordBreak="break-word">{t('Reason: {reason}', { reason: journey.reason })}</Text>}
          </HStack>
        </StackItem>
      </HStack>
      <OthersCanDo bundle={b} />
    </Card>
  );
}

function Details({ bundle: b }: { bundle: PolicyBundleDetail }): ReactElement {
  const t = useT();
  const editing = b.lifecycle_state === 'DRAFT' || b.lifecycle_state === 'REVIEW';
  return (
    <Card aria-label={t('Details')}>
      <Heading level={3}>{t('Details')}</Heading>
      <MetadataList>
        <MetadataListItem label={t('Based on')}>{b.based_on_bundle_id ? <Link href={rulebookHref(b.based_on_bundle_id)}>{t('The previous version')}</Link> : t('Nothing; written from scratch')}</MetadataListItem>
        <MetadataListItem label={t('Source')}><Text type="code">{b.source_ref}</Text></MetadataListItem>
        <MetadataListItem label={t('Approved')}>{b.approved_at ? t('{date} by {name}', { date: fmtDateTime(b.approved_at), name: b.approved_by ?? t('unknown') }) : t('Not approved')}</MetadataListItem>
        <MetadataListItem label={t('Activated')}>{b.activated_at ? t('{date} by {name}', { date: fmtDateTime(b.activated_at), name: b.activated_by ?? t('unknown') }) : t('Never')}</MetadataListItem>
        <MetadataListItem label={t('Created')}>{fmtDateTime(b.created_at)}</MetadataListItem>
        {editing && <MetadataListItem label={t('Last change')}>{t('{date} (change number {n})', { date: fmtDateTime(b.updated_at), n: b.revision })}</MetadataListItem>}
      </MetadataList>
    </Card>
  );
}

/** What the status means for editing, and the synthetic warning, in one plain line. */
function FootNote({ bundle: b }: { bundle: PolicyBundleDetail }): ReactElement | null {
  const t = useT();
  const note = STATE_NOTE[b.lifecycle_state];
  const parts = [note && t(note), b.is_synthetic ? t('Placeholder rules for testing. They are not the approved IPB policy.') : undefined].filter(Boolean);
  return parts.length ? <Text type="body" color="secondary">{parts.join(' ')}</Text> : null;
}

function History({ bundleId }: { bundleId: string }): ReactElement {
  const t = useT();
  const history = useRulebookHistory(bundleId);
  return (
    <Card aria-label={t('History')} data-tour="rulebook-history">
      <CardHead title={t('History')} icon="clock" />
      <QueryState query={history} what="the history of this rulebook">
        {(list) => (
          <VStack gap={3}>
            {list.map((a: PolicyAuditEntry) => (
              <VStack key={a.id} gap={0.5}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Text type="body" weight="semibold">{t(AUDIT_WORD[a.action])}</Text>
                  {a.to_state && a.from_state !== a.to_state && <BundleStateBadge state={a.to_state} />}
                </HStack>
                <Text type="supporting" color="secondary">{`${fmtDateTime(a.created_at)} · ${a.actor}`}</Text>
                {a.reason && <Text type="body" wordBreak="break-word">{t('Reason: {reason}', { reason: a.reason })}</Text>}
              </VStack>
            ))}
          </VStack>
        )}
      </QueryState>
    </Card>
  );
}
