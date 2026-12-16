import { useState, type ReactElement } from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Step, Stepper } from '@astryxdesign/core/Stepper';
import { Heading, Text } from '@/components/ui/Text';
import type { PolicyAuditEntry, PolicyBundleDetail } from '@/api/policyAdmin';
import { Badge } from '@/components/ui/Badge';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Alert, PageHeader } from '@/components/ui/Misc';
import { fmtDateTime } from '@/lib/utils';
import { QueryState } from '@/pages/shared/ui';
import { AUDIT_WORD, BUILD_FAILURE_WORD, BundleStateDot, STATE_HINT, STATE_NOTE } from './labels';
import { NewDraftButton } from './Editing';
import { journeyOf } from './journey';
import { OthersCanDo, StatusActions } from './Lifecycle';
import { Checks, RulesList } from './RulesList';
import { RULEBOOKS_PATH, rulebookHref } from './paths';
import { useRulebook, useRulebookHistory } from './useRulebooks';
import { Person, useNames, useWho } from '@/lib/people';
import { PagedRows } from '@/components/ui/PagedRows';
import { Selector } from '@/components/ui/Selector';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';

/**
 * One rulebook version (NRC-20), laid out as "The journey to active on top":
 * the status buttons in the header, the journey from created to active with
 * who did each step and why, every rule as a row that folds open, the details
 * beside the checks (above the rules), and the full history. Wording is shown exactly as the
 * API supplies it.
 */
export default function RulebookPage(): ReactElement {
  const { bundleId = '' } = useParams();
  const bundle = useRulebook(bundleId);
  const b = bundle.data;
  const title = b ? `Version ${b.version}` : 'Rulebook';
  const { can } = useAuth();

  return (
    <VStack gap={6}>
      <PageHeader
        crumbs={[{ label: 'Rulebook', to: '/marketing/rules' }, { label: 'Rulebooks', to: RULEBOOKS_PATH }, { label: title }]}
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
              <Alert tone="blocked" title="The last build failed">{BUILD_FAILURE_WORD[b.last_error_code]} The rulebook stays approved; it can be built again.</Alert>
            )}
            <JourneyCard bundle={b} />
            <Grid columns={{ minWidth: 340, repeat: 'fit' }} gap={6} align="stretch">
              <Details bundle={b} />
              <Checks bundle={b} />
            </Grid>
            <RulesList bundle={b} />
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
  const history = useRulebookHistory(b.id);
  const journey = journeyOf(b, history.data ?? []);
  const state = b.lifecycle_state;
  const tone = state === 'ACTIVE' ? 'success' : state === 'REJECTED' ? 'error' : 'secondary';
  // On a phone the five steps read top to bottom, each with its date and person.
  const narrow = useMediaQuery('(max-width: 640px)');

  return (
    <Card aria-label="Journey to active" data-tour="journey">
      <Stepper activeStep={journey.done} label="Steps to active" orientation={narrow ? 'vertical' : 'horizontal'} horizontalOptions={{ minimumStepWidth: 112, collapsedVariant: 'withLabel' }}>
        {journey.steps.map((s, i) => (
          <Step key={s.label} step={i} label={s.label}
            status={s.failed ? 'error' : i < journey.done ? 'success' : undefined}
            // A step still to come gets a quiet icon, not Astryx's small number badge (too small to read).
            indicator={s.failed ? <Icon name="x" size={16} /> : i < journey.done ? 'auto' : <Icon name="dots-circle" size={16} color="secondary" />}
            description={s.at ? fmtDateTime(s.at) : undefined}>
            {s.by && <Text type="supporting" color="secondary"><Person id={s.by} /></Text>}
          </Step>
        ))}
      </Stepper>
      <Divider />
      <HStack gap={3} vAlign="start">
        <Icon name={state === 'ACTIVE' ? 'check-circle' : state === 'REJECTED' ? 'x-circle' : 'info'} size={20} color={tone} />
        <StackItem size="fill">
          <HStack gap={6} vAlign="center" wrap="wrap">
            <Text type="body" weight="medium">{STATE_HINT[state]}</Text>
            {journey.reason && <Text type="body" color="secondary" wordBreak="break-word">{`Reason: ${journey.reason}`}</Text>}
          </HStack>
        </StackItem>
      </HStack>
      <OthersCanDo bundle={b} />
    </Card>
  );
}

function Details({ bundle: b }: { bundle: PolicyBundleDetail }): ReactElement {
  const editing = b.lifecycle_state === 'DRAFT' || b.lifecycle_state === 'REVIEW';
  return (
    <Card aria-label="Details">
      <Heading level={3}>Details</Heading>
      <MetadataList>
        <MetadataListItem label="Based on">{b.based_on_bundle_id ? <Link href={rulebookHref(b.based_on_bundle_id)}>The previous version</Link> : 'Nothing; written from scratch'}</MetadataListItem>
        <MetadataListItem label="Source"><Text type="code">{b.source_ref}</Text></MetadataListItem>
        <MetadataListItem label="Approved">{b.approved_at ? <>{fmtDateTime(b.approved_at)} by <Person id={b.approved_by} /></> : 'Not approved'}</MetadataListItem>
        <MetadataListItem label="Activated">{b.activated_at ? <>{fmtDateTime(b.activated_at)} by <Person id={b.activated_by} /></> : 'Never'}</MetadataListItem>
        <MetadataListItem label="Created">{fmtDateTime(b.created_at)}</MetadataListItem>
        {editing && <MetadataListItem label="Last change">{`${fmtDateTime(b.updated_at)} (change number ${b.revision})`}</MetadataListItem>}
      </MetadataList>
    </Card>
  );
}

/** What the status means for editing, and the synthetic warning, in one plain line. */
function FootNote({ bundle: b }: { bundle: PolicyBundleDetail }): ReactElement | null {
  const parts = [STATE_NOTE[b.lifecycle_state], b.is_synthetic ? 'Placeholder rules for testing. They are not the approved IPB policy.' : undefined].filter(Boolean);
  return parts.length ? <Text type="body" color="secondary">{parts.join(' ')}</Text> : null;
}

type Entry = PolicyAuditEntry & Record<string, unknown>;
const HISTORY_COLUMNS: TableColumn<Entry>[] = [
  {
    key: 'action', header: 'What happened', width: proportional(3, { minWidth: 220 }),
    renderCell: (a) => (
      <VStack gap={0.5}>
        <Text type="body" weight="semibold">{AUDIT_WORD[a.action]}</Text>
        {a.reason && <Text type="supporting" color="secondary" wordBreak="break-word">{`Reason: ${a.reason}`}</Text>}
      </VStack>
    ),
  },
  { key: 'actor', header: 'Who', width: proportional(2, { minWidth: 150 }), renderCell: (a) => <Person id={a.actor} /> },
  { key: 'created_at', header: 'When', width: pixel(200), renderCell: (a) => <Text type="body" hasTabularNumbers>{fmtDateTime(a.created_at)}</Text> },
];

/** Everything that happened to this version, newest first: a table with filters and pages (client review, 16 Dec 2026: option 15A). */
function History({ bundleId }: { bundleId: string }): ReactElement {
  const history = useRulebookHistory(bundleId);
  const [action, setAction] = useState<string | null>(null);
  const [actor, setActor] = useState<string | null>(null);
  const all = history.data ?? [];
  const actors = [...new Set(all.map((a) => a.actor))];
  const names = useNames(actors);
  const who = useWho();
  const rows = all.filter((a) => (!action || a.action === action) && (!actor || a.actor === actor));
  return (
    <Card aria-label="History" data-tour="rulebook-history">
      <CardHead title="History" icon="clock" />
      <QueryState query={history} what="the history of this rulebook">
        {() => (
          <VStack gap={4}>
            <HStack gap={3} wrap="wrap">
              <VStack width={220} maxWidth="100%">
                <Selector label="What happened" plain width="100%" hasClear placeholder="Everything" value={action} onChange={(v) => setAction(v ?? null)}
                  options={[...new Set(all.map((a) => a.action))].map((a) => ({ value: a, label: AUDIT_WORD[a] }))} />
              </VStack>
              <VStack width={220} maxWidth="100%">
                <Selector label="Who" plain width="100%" hasClear placeholder="Everyone" value={actor} onChange={(v) => setActor(v ?? null)}
                  options={actors.map((a) => ({ value: a, label: who(a, names) }))} />
              </VStack>
            </HStack>
            {rows.length
              ? (
                <PagedRows key={`${action}|${actor}`} rows={rows} what="changes" size={10}>{(shown) => (
                  <Table<Entry> data={shown.map((a) => ({ ...a }))} columns={HISTORY_COLUMNS} idKey="id" density="balanced" dividers="rows" />
                )}</PagedRows>
              )
              : <Text type="body" color="secondary">Nothing matches. Clear a filter to see more.</Text>}
          </VStack>
        )}
      </QueryState>
    </Card>
  );
}
