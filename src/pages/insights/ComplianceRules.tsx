import { useState, type ReactElement } from 'react';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import type * as S from '@/api/schemas.gen';
import { useCountUp, useSeen } from '@/components/ui/CountUp';
import { InfoTip } from '@/components/ui/InfoTip';
import { EmptyState, ProgressBar, Seg } from '@/components/ui/Misc';
import { PagedRows } from '@/components/ui/PagedRows';
import { Heading, Text } from '@/components/ui/Text';
import { fmtNumber as n } from './numbers';

type Issue = S.RuleIssue;
type Look = 'list' | 'rings';
const problems = (r: Issue): number => r.failed + r.needs_review + r.unable_to_assess;
const rest = (r: Issue): string => `${n(r.needs_review)} need review · ${n(r.unable_to_assess)} not checked`;

/**
 * Rules with the most problems (client review, 16 Dec 2026): a switch between a ranked list (11B), the
 * quickest to compare, and one ring per rule (11C). Both show the same figures, a few at a time.
 */
export function ProblemRules({ rows }: { rows: readonly Issue[] }): ReactElement {
  const [look, setLook] = useState<Look>('list');
  const most = Math.max(1, ...rows.map((r) => r.failed));
  return (
    <VStack gap={3}>
      <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
        <HStack gap={2} vAlign="center">
          <Heading level={3}>Rules with the most problems</Heading>
          <InfoTip label="About rules with the most problems" text="The rules that stopped posts most often. Fix these first to pass more checks." />
        </HStack>
        {rows.length > 0 && (
          <Seg<Look> label="Show the rules as" value={look} onChange={setLook} options={[{ id: 'list', label: 'List', icon: 'menu' }, { id: 'rings', label: 'Rings', icon: 'chart' }]} />
        )}
      </HStack>
      {!rows.length
        ? <AxCard padding={5} elevation="low"><EmptyState kind="none" icon="check" title="No rule caused a problem in these dates" /></AxCard>
        : look === 'list'
          ? (
            <AxCard padding={5} elevation="low">
              <PagedRows key="list" rows={rows} what="rules" size={10}>{(shown) => (
                <VStack gap={4}>{shown.map((r) => <Ranked key={r.rule_id} r={r} place={rows.indexOf(r) + 1} most={most} />)}</VStack>
              )}</PagedRows>
            </AxCard>
          )
          : (
            <PagedRows key="rings" rows={rows} what="rules" size={12}>{(shown) => (
              // 'fill' keeps one card at its normal width instead of stretching it across the page (review of #65).
              <Grid columns={{ minWidth: 280, repeat: 'fill' }} gap={4}>{shown.map((r) => <Ringed key={r.rule_id} r={r} />)}</Grid>
            )}</PagedRows>
          )}
    </VStack>
  );
}

function Ranked({ r, place, most }: { r: Issue; place: number; most: number }): ReactElement {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const grown = useCountUp(r.failed, seen);
  return (
    <HStack ref={ref} gap={4} vAlign="center" wrap="wrap">
      <VStack width={130}>
        <HStack gap={3}><VStack width={18}><Text type="body" color="secondary" hasTabularNumbers>{place}</Text></VStack><Text type="body" weight="semibold" wordBreak="break-word">{r.rule_id}</Text></HStack>
      </VStack>
      <StackItem size="fill"><ProgressBar value={grown} max={most} ariaLabel={`${r.rule_id}: ${n(r.failed)} failed`} /></StackItem>
      <VStack width={80}><Text type="body" weight="semibold" hasTabularNumbers>{`${n(r.failed)} failed`}</Text></VStack>
      <VStack width={210}><Text type="supporting" color="secondary" hasTabularNumbers>{rest(r)}</Text></VStack>
    </HStack>
  );
}

const SIZE = 64;
const STROKE = 6;
function Ringed({ r }: { r: Issue }): ReactElement {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const total = problems(r);
  const share = useCountUp(total ? Math.round((r.failed / total) * 100) : 0, seen);
  const radius = (SIZE - STROKE) / 2;
  const round = 2 * Math.PI * radius;
  const mid = SIZE / 2;
  return (
    <AxCard padding={5} elevation="low">
      <HStack ref={ref} gap={4} vAlign="center">
        <svg width={SIZE} height={SIZE} role="img" aria-label={`${n(r.failed)} of ${n(total)} problems failed`}>
          <circle cx={mid} cy={mid} r={radius} fill="none" stroke="var(--color-background-muted)" strokeWidth={STROKE} />
          {share > 0 && (
            <circle cx={mid} cy={mid} r={radius} fill="none" stroke="var(--color-accent)" strokeWidth={STROKE} strokeLinecap="round"
              strokeDasharray={`${(share / 100) * round} ${round}`} transform={`rotate(-90 ${mid} ${mid})`} />
          )}
          <text x={mid} y={mid} textAnchor="middle" dominantBaseline="central" fontSize="17" fontWeight="600" fill="var(--color-text-primary)">{n(r.failed)}</text>
        </svg>
        <StackItem size="fill">
          <VStack gap={0.5}>
            <Text type="body" weight="semibold" wordBreak="break-word">{r.rule_id}</Text>
            <Text type="supporting" color="secondary">{`${n(r.failed)} of ${n(total)} problems failed`}</Text>
            <Text type="supporting" color="secondary">{rest(r)}</Text>
          </VStack>
        </StackItem>
      </HStack>
    </AxCard>
  );
}

type Missed = S.CoverageSummary['by_rule'][number] & Record<string, unknown>;
const MISSED_COLUMNS: TableColumn<Missed>[] = [
  { key: 'rule_id', header: 'Rule', width: proportional(1, { minWidth: 140 }), renderCell: (g) => <Text type="body" wordBreak="break-word">{g.rule_id ?? 'The whole check'}</Text> },
  { key: 'gaps', header: 'Times it was not checked', width: pixel(200), renderCell: (g) => <Text type="body" hasTabularNumbers>{n(g.gaps)}</Text> },
];

/** Checks that did not cover every rule, in one plain line that opens to the rules that were missed (option 12A). */
export function MissedRules({ c }: { c: S.CoverageSummary }): ReactElement {
  return (
    <AxCard padding={5} elevation="low">
      <Collapsible defaultIsOpen={false} trigger={<Text type="body" weight="semibold">{`${n(c.runs_with_gaps)} ${c.runs_with_gaps === 1 ? 'check' : 'checks'} did not look at every rule. See which rules`}</Text>}>
        <VStack gap={3} paddingBlockStart={3}>
          <Text type="body">A rule that was not checked does not count as passed. Run the check again to cover it.</Text>
          <Table<Missed> data={c.by_rule.map((g) => ({ ...g }))} columns={MISSED_COLUMNS} idKey="rule_id" density="compact" dividers="rows" />
          <Text type="supporting" color="secondary">
            {`${n(c.gaps_total)} times in all; up to 10 rules are listed.${c.runs_without_policy_context ? ` ${n(c.runs_without_policy_context)} ${c.runs_without_policy_context === 1 ? 'check has' : 'checks have'} no rulebook version saved.` : ''}`}
          </Text>
        </VStack>
      </Collapsible>
    </AxCard>
  );
}
