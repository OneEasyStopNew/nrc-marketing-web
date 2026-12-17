import type { ReactElement } from 'react';
import { VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Heading, Text } from '@/components/ui/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import type { ActiveRule } from '@/api/policy';
import { isInProgress, type ValidationRun } from '@/api/validations';
import type { DraftSummary } from '@/api/workspace';
import { Button } from '@/components/ui/Button';
import { Alert, SkeletonRows } from '@/components/ui/Misc';
import { shortBrief } from '@/lib/postTitle';
import { ReviewBadge, relTime } from '@/pages/shared/ui';
import { EvidenceText, FindingsList, GateChecks, useSelectedFinding, Verdict } from './parts';
import { Person } from '@/lib/people';
import { useLang, useT } from '@/context/LanguageContext';

/** What is known about a draft's latest check when its panel is open. */
export type DraftCheck =
  | { kind: 'loading' }
  | { kind: 'failed'; message: string }
  /** The draft was never checked. */
  | { kind: 'none' }
  /** An older version whose checks the API does not send: it may have had some (Vishnu, PR #70). */
  | { kind: 'unavailable' }
  /** `text` is the exact text the run checked; null for an image run, or when it could not be read. */
  | { kind: 'ready'; run: ValidationRun; stale: boolean; text: string | null };

/**
 * One draft's latest check, for the side panel of the Validation list: the
 * verdict, the checked text with the flagged words, the result per area and
 * the findings. It shows what the run reported and nothing more.
 */
export function DraftCheckBody({ draft, check, now, ruleOf, onRetry }: {
  draft: DraftSummary;
  check: DraftCheck;
  /** The current time, for "checked 18 days ago". */
  now: number;
  /** The rule a finding cites, from the active policy, when it is still that version. */
  ruleOf?: (ruleId: string, ruleVersion: number) => ActiveRule | undefined;
  onRetry?: () => void;
}): ReactElement {
  const t = useT();
  const language = useLang();
  const findingCount = (n: number): string => (n === 0 ? t('Findings') : n === 1 ? t('{n} finding', { n }) : t('{n} findings', { n }));
  const [selected, setSelected] = useSelectedFinding();
  const run = check.kind === 'ready' ? check.run : null;
  const finished = !!run && !isInProgress(run.state);

  return (
    <VStack gap={5}>
      <VStack gap={1}>
        <Heading level={3}>{shortBrief(draft.prompt_preview)}</Heading>
        <Text type="supporting" color="secondary">
          {draft.study_title} · {t('version {n}', { n: draft.version })} · <Person id={draft.created_by} />
          {run?.evaluated_at && ` · ${t('checked {when}', { when: relTime(run.evaluated_at, now, language) })}`}
        </Text>
      </VStack>

      {check.kind === 'loading' && (
        <><SkeletonRows rows={4} /><VisuallyHidden><span role="status">{t('Loading the check')}</span></VisuallyHidden></>
      )}
      {check.kind === 'failed' && (
        <Alert tone="blocked" title={t('The check could not be loaded')}
          action={onRetry ? <Button variant="secondary" size="sm" icon="refresh" onClick={onRetry}>Try again</Button> : undefined}>
          {t(check.message)} {t('This is not a result about the draft.')}
        </Alert>
      )}
      {check.kind === 'unavailable' && (
        <Alert tone="info" title={t('History unavailable')}>{t('Checks of this version are not sent yet, so it may have had some. Open this version to see what it contained.')}</Alert>
      )}
      {check.kind === 'none' && (
        <Alert tone="info" title={t('Not checked yet')}>{t('This version has no check. Run one to see its findings.')}</Alert>
      )}

      {check.kind === 'ready' && (
        <>
          <Verdict run={check.run} stale={check.stale} />
          {check.run.input_kind === 'image'
            ? <Text type="body" color="secondary">{t('This check was of the image. Open the full results to see the picture.')}</Text>
            : check.text == null
              ? <Alert tone="waiting" title={t('The checked text could not be loaded')}>{t('Findings are listed without highlights.')}</Alert>
              : <EvidenceText text={check.text} findings={check.run.findings} selected={selected} />}
          <GateChecks run={check.run} stale={check.stale} />
          {finished && (
            <VStack gap={2}>
              <Heading level={3}>{findingCount(check.run.findings.length)}</Heading>
              <FindingsList findings={check.run.findings} selected={selected} onSelect={setSelected}
                canShowInText={check.text != null} ruleOf={ruleOf} />
            </VStack>
          )}
        </>
      )}

      <MetadataList>
        <MetadataListItem label={t('Review')}><ReviewBadge value={draft.review} /></MetadataListItem>
      </MetadataList>
    </VStack>
  );
}
