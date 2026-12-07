import { lazy, type ReactElement } from 'react';
import { Route, Routes, useParams } from 'react-router-dom';
import { VStack } from '@astryxdesign/core/Layout';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/Misc';
import NotFound from '@/pages/NotFound';
import { useInDevelopment } from '@/pages/shared/ui';
import { AdAccountCard } from './AdAccountCard';
import { ADS_PATH } from './adAccountRules';
import { AvailableLaterPage, CAMPAIGNS_LABEL, CampaignsLater } from './AvailableLater';
import { NextReleaseNote } from './parts';

const CampaignsPage = lazy(() => import('./CampaignsPage'));
const RunAsAdPage = lazy(() => import('./RunAsAdPage'));
const CampaignPage = lazy(() => import('./CampaignPage'));

/**
 * Ads (NRC-55). The ad account of a social set (NRC-51, API PR #55) is live in every build.
 * Run as ad and campaigns (NRC-52/53/54, proposed contract in api/ads.ts) have no backend yet:
 * real builds label them "Available Dec 15" and never call /ads/*; the simulation shows those
 * screens with sample data, labelled as the next release.
 */
export default function AdsPage(): ReactElement {
  const later = useInDevelopment('adCampaigns');
  return (
    <Routes>
      <Route index element={<AdsHome later={later} />} />
      {/* Also where the ads login returns to, so the ad account is connected to the set it was started for. */}
      <Route path="sets/:setId" element={<AdsHome later={later} />} />
      <Route path="new" element={later ? <AvailableLaterPage title="Run a post as an ad" /> : <RunAsAdPage />} />
      <Route path="campaigns/:campaignId" element={later ? <AvailableLaterPage title="Campaign" /> : <CampaignPage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function AdsHome({ later }: { later: boolean }): ReactElement {
  const { setId } = useParams();
  const description = 'Connect NRC\'s Meta ad account and check its health. Running approved Facebook posts as ads comes next.';
  return (
    <VStack gap={8}>
      <PageHeader title="Ads" description={description}
        actions={later
          ? <Button variant="secondary" icon="mega" href={`${ADS_PATH}/new`} tip={`Running a post as an ad: ${CAMPAIGNS_LABEL}.`}>Run a post as an ad</Button>
          : <Button variant="primary" icon="mega" href={`${ADS_PATH}/new`} tip="Choose an approved, published Facebook post and set its audience and budget. It starts paused.">Run a post as an ad</Button>} />
      {/* With the campaigns shown (simulation), Run a post as an ad is the page's primary button. */}
      <AdAccountCard setId={setId} primary={later} />
      {later ? <CampaignsLater /> : (
        <>
          <NextReleaseNote />
          <CampaignsPage />
        </>
      )}
    </VStack>
  );
}
