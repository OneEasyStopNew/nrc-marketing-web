import { useEffect, useMemo, useState, type ReactNode, type ReactElement } from 'react';
import { exhaustive } from '@/lib/exhaustive';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Heading, Text } from '@/components/ui/Text';
import { Blockquote } from '@astryxdesign/core/Blockquote';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import {
  GATES, isInProgress, passedAssessedChecks, unassessedMandatory,
  type ExecutionState, type Finding, type Gate, type Outcome, type Severity, type ValidationRun,
} from '@/api/validations';
import type { ActiveRule } from '@/api/policy';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { InfoTip } from '@/components/ui/InfoTip';
import { TERMS } from '@/config/help';
import { Select } from '@/components/ui/Form';
import { Alert } from '@/components/ui/Misc';
import { cn, fmtDateTime } from '@/lib/utils';
import { segmentByCodePoints } from '@/lib/spans';
import { useT } from '@/context/LanguageContext';
import { plainTx, type Tx } from '@/pages/create/tx';

/* ---------- Labels ---------- */

export const GATE_LABEL: Record<Gate, string> = {
  completeness: 'Completeness',
  study_facts: 'Study facts',
  policy: 'Policy rules',
  media: 'Image and media',
  // Policy bundle v0.3: rules a reviewer confirms by hand, and the network's publish readiness.
  reviewer_gate: 'Reviewer sign-off',
  channel_readiness: 'Channel readiness',
};

const SEVERITY: Record<Severity, { label: string; variant: BadgeVariant; mark: string; icon: 'warn' | 'clock' }> = {
  critical: { label: 'Critical', variant: 'blocked', mark: 'mark-block', icon: 'warn' },
  major: { label: 'Major', variant: 'blocked', mark: 'mark-block', icon: 'warn' },
  minor: { label: 'Minor', variant: 'waiting', mark: 'mark-warn', icon: 'clock' },
};
const SEVERITY_ORDER: Severity[] = ['critical', 'major', 'minor'];

/** A rule's or finding's severity, as a word plus a colour. */
export function SeverityBadge({ severity }: { severity: Severity }): ReactElement {
  const t = useT();
  return <Badge variant={SEVERITY[severity].variant}>{t(SEVERITY[severity].label)}</Badge>;
}

/** Execution state in a word, with its tone: is the run still working, did it finish, did it break. Never the policy result. */
export function executionWord(state: ExecutionState): [BadgeVariant, string] {
  switch (state) {
    case 'QUEUED': return ['neutral', 'Queued'];
    case 'RUNNING': return ['brand', 'Checking'];
    case 'WAITING_PROVIDER': return ['brand', 'Waiting for the checking service'];
    case 'SUCCEEDED': return ['done', 'Finished'];
    case 'NEEDS_REVIEW': return ['waiting', 'Finished, needs a person'];
    case 'FAILED': return ['blocked', 'Could not finish'];
    case 'CANCEL_REQUESTED': return ['waiting', 'Cancelling'];
    case 'CANCELLED': return ['neutral', 'Cancelled'];
    // The service could not confirm what happened: never shown as finished.
    case 'UNKNOWN': return ['waiting', 'Status not confirmed'];
    default: return exhaustive(state, ['waiting', 'Status unknown']);
  }
}

export function ExecutionBadge({ state }: { state: ExecutionState }): ReactElement {
  const t = useT();
  const [variant, text] = executionWord(state);
  return <Badge variant={variant}>{t(text)}</Badge>;
}

/** Policy outcome, only once the run finished. PASS means the assessed checks passed, not approval. */
export function OutcomeBadge({ outcome }: { outcome: Outcome | null }): ReactElement {
  if (!outcome) return <Badge>No result yet</Badge>;
  if (outcome === 'PASS') return <Badge variant="done">Passed the assessed checks</Badge>;
  if (outcome === 'FAIL') return <Badge variant="blocked">Failed</Badge>;
  return <Badge variant="waiting">Needs review</Badge>;
}

function GateBadge({ outcome }: { outcome: Outcome | undefined }) {
  // Badge translates its own text.
  if (!outcome) return <Badge>Not assessed</Badge>;
  if (outcome === 'PASS') return <Badge variant="done">Passed</Badge>;
  if (outcome === 'FAIL') return <Badge variant="blocked">Failed</Badge>;
  return <Badge variant="waiting">Needs review</Badge>;
}

/**
 * The result of each area the contract defines. An area the run did not
 * report shows "Not assessed", never green. `children` adds rows after them.
 */
export function GateChecks({ run, stale, children }: { run: ValidationRun; stale: boolean; children?: ReactNode }): ReactElement {
  const t = useT();
  const done = !isInProgress(run.state);
  const gateOutcome = (g: Gate) => run.gates.find((x) => x.gate === g)?.outcome;
  return (
    <List hasDividers aria-label={t('Checks by area')}>
      {GATES.map((g) => (
        <ListItem key={g} label={t(GATE_LABEL[g])}
          endContent={!done ? <Badge>Waiting</Badge> : stale ? <Badge variant="waiting">Out of date</Badge> : <GateBadge outcome={gateOutcome(g)} />} />
      ))}
      {children}
    </List>
  );
}

/* ---------- Summary ---------- */

/**
 * What the run says and about which versions. Gates the run did not report
 * show "Not assessed", never green; approval and publishing are separate
 * steps the validator does not decide.
 */
export function RunSummary({ run, currentVersion, stale, policyName, withChecks = true }: {
  run: ValidationRun;
  /** The Checks list under the summary; off when the page shows it in its own card beside it. */
  withChecks?: boolean;
  currentVersion: number | undefined;
  stale: boolean;
  /** Name of the tenant's active policy, shown when the run used that version. */
  policyName?: string;
}): ReactElement {
  const t = useT();
  const done = !isInProgress(run.state);
  return (
    <VStack gap={4}>
      <MetadataList>
        <Pair k="Run">{<ExecutionBadge state={run.state} />}</Pair>
        <Pair k="Result">
          {!done ? <Badge>No result yet</Badge>
            : stale ? <HStack gap={2} vAlign="center" wrap="wrap"><Badge variant="waiting">Out of date</Badge><Text type="supporting" color="secondary">{t('Historical result: {outcome}', { outcome: run.outcome ?? t('none') })}</Text></HStack>
              : <OutcomeBadge outcome={run.outcome} />}
        </Pair>
        <Pair k="Checked">
          {t('{what}, version {n}', { what: t(CHECKED_LABEL[run.input_kind]), n: run.creative_version })}
          {currentVersion != null && currentVersion !== run.creative_version && <Text type="body" color="secondary"> {t('(the draft is now version {n})', { n: currentVersion })}</Text>}
        </Pair>
        <Pair k="Study snapshot">{t('version {n}', { n: run.study_snapshot_version })}</Pair>
        <Pair k="Policy rules">
          {run.policy_bundle_version != null
            ? <>{t('version {n}', { n: run.policy_bundle_version })}{policyName && <Text type="body" color="secondary"> · {policyName}</Text>}</>
            : <Text type="body" color="secondary">{t('Not reported')}</Text>}
        </Pair>
        <Pair k="Evaluated">{run.evaluated_at ? fmtDateTime(run.evaluated_at) : <Text type="body" color="secondary">{t('Not yet')}</Text>}</Pair>
      </MetadataList>

      {withChecks && (
        <VStack gap={2}>
          <HStack gap={1} vAlign="center">
            <Heading level={3}>{t('Checks')}</Heading>
            <InfoTip text={t(TERMS.validation.areas.meaning)} label={t('What "{label}" means', { label: t(TERMS.validation.areas.term) })} />
          </HStack>
          <RunChecks run={run} stale={stale} />
        </VStack>
      )}
    </VStack>
  );
}

/**
 * The result of each area, then the two steps validation does not decide. Normal row spacing,
 * so each check and its result read as one line (14 Dec 2026).
 */
export function RunChecks({ run, stale }: { run: ValidationRun; stale: boolean }): ReactElement {
  const t = useT();
  return (
    <VStack gap={3}>
      <GateChecks run={run} stale={stale}>
        <ListItem label={t('Human approval')} endContent={<Badge>Separate step</Badge>} />
        <ListItem label={t('Ready to publish')} endContent={<Badge>Not decided here</Badge>} />
      </GateChecks>
      <Text type="supporting" color="secondary">{t('Validation is an automated check, not an approval. A reviewer approves separately.')}</Text>
    </VStack>
  );
}

function Pair({ k, children }: { k: string; children: ReactNode }) {
  const t = useT();
  return (
    <MetadataListItem label={t(k)}>{children}</MetadataListItem>
  );
}

/**
 * What needs explaining about a finished run, as banners: it could not
 * finish, it is for an earlier version, or a required check was not
 * assessed. Nothing for a run that is going or that simply has a result; the
 * result itself is one line (VerdictLine on the results page, Verdict in the
 * side panel).
 */
export function VerdictWarnings({ run, stale }: { run: ValidationRun; stale: boolean }): ReactElement | null {
  const t = useT();
  const unassessed = unassessedMandatory(run);
  const what = t(KIND_THE[run.input_kind]);
  if (isInProgress(run.state)) return null;
  if (run.state === 'FAILED' || run.state === 'CANCELLED') {
    return (
      <Alert tone="blocked" title={t('Validation could not finish')}>
        {run.coverage_gaps[0]?.reason ?? t('Nothing was assessed.')} {t('Run validation again; this is not a result about {what}.', { what })}
      </Alert>
    );
  }
  if (!stale && unassessed.length === 0) return null;
  return (
    <VStack gap={3}>
      {stale && (
        <Alert tone="waiting" title={t('This result is out of date')}>
          {t('It is for version {n}. The draft changed afterwards, so this result no longer applies. Validate the current version.', { n: run.creative_version })}
        </Alert>
      )}
      {unassessed.length > 0 && (
        <Alert tone="blocked" title={t('A required check could not be assessed')}>
          {/* NRC-57: several rules can give the same reason (one blocked image); say it once. */}
          {[...new Set(unassessed.map((r) => r.reason ?? t('{rule} could not be assessed.', { rule: r.rule_id })))].join(' ')} {t('{what} cannot move on until it is.', { what: capital(what) })}
        </Alert>
      )}
    </VStack>
  );
}

/**
 * The single verdict line at the top. "Passed" only when the backend says PASS,
 * every reported gate passed and nothing required went unassessed; an empty
 * findings list alone is never treated as a pass.
 */
export function Verdict({ run, stale }: { run: ValidationRun; stale: boolean }): ReactElement {
  const t = useT();
  const unassessed = unassessedMandatory(run);
  const what = t(KIND_THE[run.input_kind]);
  if (isInProgress(run.state)) {
    return <Alert tone="info" icon="clock" title={t('Checking {what}', { what })}>{t('Results appear here when the run finishes. You can leave this page; the run continues.')}</Alert>;
  }
  if (run.state === 'FAILED' || run.state === 'CANCELLED') return <VerdictWarnings run={run} stale={stale} />;
  return (
    <VStack gap={3}>
      <VerdictWarnings run={run} stale={stale} />
      {!stale && passedAssessedChecks(run) && (
        <Alert tone="done" title={t('Passed the assessed checks')}>
          {t('For version {n}. This is not approval; a reviewer still decides.', { n: run.creative_version })}
        </Alert>
      )}
      {!stale && run.outcome === 'FAIL' && <Alert tone="blocked" title={t('Failed')}>{t('Fix the findings below, then validate again.')}</Alert>}
      {!stale && run.outcome === 'NEEDS_REVIEW' && unassessed.length === 0 && (
        <Alert tone="waiting" title={t('Needs review')}>{t('A person needs to decide on the findings marked below.')}</Alert>
      )}
    </VStack>
  );
}

/* ---------- Findings ---------- */

/** What a run checked, as a word for sentences. */
export const KIND_WORD: Record<ValidationRun['input_kind'], string> = { brief: 'brief', image_text: 'text on the image', text: 'caption', image: 'image', video: 'video' };
/** The same with "the", for sentences. */
export const KIND_THE: Record<ValidationRun['input_kind'], string> = { brief: 'the brief', image_text: 'the text on the image', text: 'the caption', image: 'the image', video: 'the video' };
const capital = (s: string): string => (s ? `${s[0].toUpperCase()}${s.slice(1)}` : s);
const CHECKED_LABEL: Record<ValidationRun['input_kind'], string> = { brief: 'Brief', image_text: 'Text on the image', text: 'Caption', image: 'Image', video: 'Video' };

type Region = NonNullable<Finding['image_region']>;
const pct = (n: number) => `${Math.round(n * 100)}%`;

/**
 * Where on the picture a finding points, in words. Regions are fractions of
 * the image's width and height, measured from its top-left corner.
 */
export function regionWords(r: Region, t: Tx = plainTx): string {
  const cx = r.x + r.width / 2;
  const cy = r.y + r.height / 2;
  const across = r.width >= 0.7 ? 'across the width' : cx < 1 / 3 ? 'on the left' : cx > 2 / 3 ? 'on the right' : 'in the centre';
  const down = r.height >= 0.7 ? 'the full height' : cy < 1 / 3 ? 'near the top' : cy > 2 / 3 ? 'near the bottom' : 'in the middle';
  return t('{down}, {across}: starts {x} from the left and {y} from the top, {w} wide and {h} tall.',
    { down: capital(t(down)), across: t(across), x: pct(r.x), y: pct(r.y), w: pct(r.width), h: pct(r.height) });
}

/** How a finding's image area is introduced: an estimate by the vision model says it is approximate. */
export function areaLabel(source: Finding['region_source'], t: Tx = plainTx): string {
  return t(source === 'model_estimate' ? 'Approximate area of the image (estimated by the model)' : 'Area of the image');
}

type Filter = 'all' | 'blocking' | 'minor' | 'decision';

export const findingKey = (i: number): string => `finding-${i}`;

/**
 * The finding chosen with "Show in text". Choosing one scrolls to its marked
 * words and moves keyboard and screen-reader focus there.
 */
export function useSelectedFinding(): [number | null, (i: number) => void] {
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => {
    if (selected == null) return;
    const el = document.getElementById(findingKey(selected));
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el?.focus({ preventScroll: true });
  }, [selected]);
  return [selected, setSelected];
}

/**
 * Findings as in the ComplianceCheck pattern: severity, the rule and its
 * version, the explanation, the quoted text, the suggested correction and the
 * source clause. "Show in text" moves focus to the highlighted words.
 */
export function FindingsList({ findings, selected, onSelect, canShowInText, ruleOf }: {
  findings: Finding[];
  selected: number | null;
  onSelect: (i: number) => void;
  canShowInText: boolean;
  /** The rule a finding cites, from the active policy, when it is still that version. */
  ruleOf?: (ruleId: string, ruleVersion: number) => ActiveRule | undefined;
}): ReactElement {
  const t = useT();
  const [filter, setFilter] = useState<Filter>('all');
  const indexed = useMemo(
    () => findings.map((f, i) => ({ f, i })).sort((a, b) => SEVERITY_ORDER.indexOf(a.f.severity) - SEVERITY_ORDER.indexOf(b.f.severity)),
    [findings],
  );
  const shown = indexed.filter(({ f }) =>
    filter === 'all' || (filter === 'blocking' ? f.severity !== 'minor' : filter === 'minor' ? f.severity === 'minor' : f.needs_human_decision));
  const count = (pred: (f: Finding) => boolean) => findings.filter(pred).length;

  if (!findings.length) {
    return <Text type="body" color="secondary">{t('No findings were reported. This alone does not mean the brief passed; see the result above.')}</Text>;
  }

  return (
    <VStack gap={3}>
      <>
        <Select label={t('Show')} plain value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
          <option value="all">{t('All findings ({n})', { n: findings.length })}</option>
          <option value="blocking">{t('Critical and major ({n})', { n: count((f) => f.severity !== 'minor') })}</option>
          <option value="minor">{t('Minor ({n})', { n: count((f) => f.severity === 'minor') })}</option>
          <option value="decision">{t('Needs a decision ({n})', { n: count((f) => f.needs_human_decision) })}</option>
        </Select>
      </>
      {!shown.length && <Text type="body" color="secondary">{t('No findings match this filter.')}</Text>}
      <List hasDividers aria-label={t('Findings')}>
        {shown.map(({ f, i }) => {
          const sev = SEVERITY[f.severity];
          const rule = ruleOf?.(f.rule_id, f.rule_version);
          return (
            <ListItem key={i} align="start" isSelected={selected === i}
              startContent={<Icon name={sev.icon} color={f.severity === 'minor' ? 'warning' : 'error'} />}
              label={(
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Badge variant={sev.variant}>{t(sev.label)}</Badge>
                  <Text type="supporting" color="secondary">{f.rule_id} v{f.rule_version}{rule && ` · ${rule.title}`}</Text>
                  {f.needs_human_decision && <Badge variant="regulatory">Needs a decision</Badge>}
                </HStack>
              )}
              description={(
              <VStack gap={2}>
                <Text type="body" wordBreak="break-word">{f.explanation}</Text>
                {f.offending_excerpt && <Text type="body" color="secondary">{t('Text:')} <q>{f.offending_excerpt}</q></Text>}
                {f.image_region && <Text type="body" color="secondary">{areaLabel(f.region_source, t)}: {regionWords(f.image_region, t)}</Text>}
                {f.suggested_correction && <Text type="body" color="secondary">{t('Suggested:')} {f.suggested_correction}</Text>}
                <Collapsible trigger={t('Source: {clause}', { clause: f.source.clause })} defaultIsOpen={false}>
                  <VStack gap={1}>
                    {rule && <Text type="body" wordBreak="break-word">{t('Rule:')} {rule.requirement}</Text>}
                    <Text type="supporting" color="secondary">{t('Source {id}, {clause}', { id: f.source.source_id, clause: f.source.clause })}</Text>
                    <Blockquote>{f.source.excerpt ?? t('No excerpt provided.')}</Blockquote>
                  </VStack>
                </Collapsible>
                {f.text_span && canShowInText && (
                  <HStack><Button size="sm" variant="ghost" icon="search" aria-label={t('Show in text: {rule}', { rule: f.rule_id })} onClick={() => onSelect(i)}>Show in text</Button></HStack>
                )}
              </VStack>
              )} />
          );
        })}
      </List>
    </VStack>
  );
}

/* ---------- Checked text with highlights ---------- */

/**
 * The exact text the run checked, with each finding's span marked. Offsets
 * are Unicode code points (backend convention). Marks are focusable so
 * "Show in text" can move keyboard and screen-reader focus to them.
 */
export function EvidenceText({ text, findings, selected }: { text: string; findings: Finding[]; selected: number | null }): ReactElement {
  const t = useT();
  const segments = useMemo(
    () => segmentByCodePoints(text, findings.flatMap((f, i) => (f.text_span ? [{ key: i, span: f.text_span }] : []))),
    [text, findings],
  );
  if (!text) return <Text type="body" color="secondary">{t('The checked text is empty.')}</Text>;
  const target = selected == null ? -1 : segments.findIndex((s) => s.keys.includes(selected));
  return (
    <Text type="body" wordBreak="break-word" as="p">
      {segments.map((s, n) => {
        if (!s.keys.length) return <span key={n}>{s.text}</span>;
        const worst = s.keys.map((k) => findings[k].severity).sort((a, b) => SEVERITY_ORDER.indexOf(a) - SEVERITY_ORDER.indexOf(b))[0];
        const first = s.keys[0];
        const isSelected = selected != null && s.keys.includes(selected);
        return (
          <mark key={n} id={n === target ? findingKey(selected!) : undefined}
            tabIndex={n === target ? -1 : undefined}
            className={cn(SEVERITY[worst].mark, isSelected && 'mark-selected')}
            aria-label={t('{severity} finding {rule}: {text}', { severity: t(SEVERITY[worst].label), rule: findings[first].rule_id, text: s.text })}>
            {s.text}
          </mark>
        );
      })}
    </Text>
  );
}
