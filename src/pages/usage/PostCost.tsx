import type { ReactElement } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { PagedRows } from '@/components/ui/PagedRows';
import { Text } from '@/components/ui/Text';
import { fmtUsd } from '@/api/usage';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { SkeletonRows } from '@/components/ui/Misc';
import { fmtDateTime } from '@/lib/utils';
import { useInDevelopment } from '@/pages/shared/ui';
import { useT } from '@/context/LanguageContext';
import { AttemptStatusBadge, OUTCOME_LABEL, billedText, settingsOf } from './parts';
import { useAttemptPage } from './useUsage';

/**
 * What generation cost for one post (NRC-44): every attempt, including the
 * ones validation rejected and the refunds, with billed and estimated amounts
 * apart. Hidden while usage is in development.
 */
export function PostCost({ creativeId }: { creativeId: string }): ReactElement | null {
  const usageInDev = useInDevelopment('usage');
  const t = useT();
  const q = useAttemptPage({ creative_id: creativeId }, null, !usageInDev);
  if (usageInDev) return null;
  const rows = q.data?.items ?? [];
  const totals = q.data?.totals;

  return (
    <Card>
      <CardHead title={t('Generation cost')} icon="dollar" />
      <CardBody>
        {q.isPending ? <SkeletonRows rows={2} />
          : q.isError ? <Text type="body" color="secondary">{t('The cost of this post is not available right now.')}</Text>
            : !totals?.attempts ? <Text type="body" color="secondary">{t('No paid generation for this post yet.')}</Text>
              : (
                <VStack gap={3}>
                  <MetadataList>
                    <MetadataListItem label={t('Attempts')}>{totals.attempts}</MetadataListItem>
                    <MetadataListItem label={t('Billed')}>{fmtUsd(totals.confirmed)}</MetadataListItem>
                    {totals.refunded !== '0.00' && <MetadataListItem label={t('Refunded')}>{fmtUsd(totals.refunded)}</MetadataListItem>}
                    {totals.reserved !== '0.00' && <MetadataListItem label={t('Reserved')}>{t('{amount} (not billed yet)', { amount: fmtUsd(totals.reserved) })}</MetadataListItem>}
                    {totals.unknown > 0 && <MetadataListItem label={t('Billing unknown')}>{t(totals.unknown === 1 ? '{n} attempt' : '{n} attempts', { n: totals.unknown })}</MetadataListItem>}
                  </MetadataList>
                  <PagedRows rows={rows} what="attempts">{(shown) => <List hasDividers density="compact" aria-label={t('Generation attempts for this post')}>
                    {shown.map((a) => (
                      <ListItem key={a.attempt_id} align="start"
                        label={<Text type="body" wordBreak="break-word">{t('Version {n} · {model}', { n: a.creative_version, model: a.model_label })}</Text>}
                        description={(
                          <VStack gap={0.5} hAlign="start">
                            <Text type="supporting" color="secondary" wordBreak="break-word">{settingsOf(a, t)} · {fmtDateTime(a.created_at)}</Text>
                            <Text type="supporting" color="secondary" wordBreak="break-word">
                              {[t('Billed {text}', { text: billedText(a, t) }), t('estimated {amount}', { amount: fmtUsd(a.estimated) }), a.refunded ? t('refunded {amount}', { amount: fmtUsd(a.refunded) }) : null, t(OUTCOME_LABEL[a.outcome])].filter(Boolean).join(' · ')}
                            </Text>
                          </VStack>
                        )}
                        endContent={<AttemptStatusBadge value={a.status} />} />
                    ))}
                  </List>}</PagedRows>
                  {/* Only the newest page fits here; the Usage list pages through the rest. */}
                  {q.data?.next_cursor && (
                    <Text type="supporting" color="secondary">{t('Showing the newest {n} of {total} attempts.', { n: rows.length, total: totals.attempts })}</Text>
                  )}
                  <HStack gap={4} wrap="wrap">
                    {q.data?.next_cursor && <Link href={`/marketing/usage?creative_id=${encodeURIComponent(creativeId)}`}>{t('Every attempt for this post')}</Link>}
                    <Link href="/marketing/usage">{t('All usage and the balance')}</Link>
                  </HStack>
                </VStack>
              )}
      </CardBody>
    </Card>
  );
}
