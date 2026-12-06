import type { ReactElement } from 'react';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Badge } from '@/components/ui/Badge';
import { Card, CardHead } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/Misc';
import { ADS_PATH } from './adAccountRules';

/**
 * Run as ad and campaigns (NRC-52/53/54) have no backend yet. Real builds show this in their place
 * (config/inDevelopment.ts adCampaigns) and never call /ads/*.
 */
export const CAMPAIGNS_LABEL = 'Available Dec 15';

export function CampaignsLater(): ReactElement {
  return (
    <Card aria-label="Run as ad and campaigns" data-tour="ads-campaigns-later">
      <CardHead title="Run as ad and campaigns" icon="mega" badge={<Badge variant="waiting">{CAMPAIGNS_LABEL}</Badge>} />
      <VStack gap={2}>
        <Text type="body">
          Running an approved, published Facebook post as an ad, the second-person approval, the emergency stop and the spend of each campaign come in the next release, on 15 December.
        </Text>
        <Text type="supporting" color="secondary">Nothing here creates, pays for or shows an ad yet.</Text>
      </VStack>
    </Card>
  );
}

/** The address of Run a post as an ad, or of one campaign, opens cleanly with the same label. */
export function AvailableLaterPage({ title }: { title: string }): ReactElement {
  return (
    <VStack gap={8}>
      <PageHeader crumbs={[{ label: 'Ads', to: ADS_PATH }, { label: title }]} title={title} />
      <CampaignsLater />
    </VStack>
  );
}
