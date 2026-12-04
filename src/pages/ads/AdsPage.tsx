import { lazy, type ReactElement } from 'react';
import { Route, Routes } from 'react-router-dom';
import { VStack } from '@astryxdesign/core/Layout';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/Misc';
import NotFound from '@/pages/NotFound';
import { InDevelopment, useInDevelopment } from '@/pages/shared/ui';
import { ADS_PATH, NextReleaseNote } from './parts';

const CampaignsPage = lazy(() => import('./CampaignsPage'));
const RunAsAdPage = lazy(() => import('./RunAsAdPage'));
const CampaignPage = lazy(() => import('./CampaignPage'));

/**
 * Ads (NRC-55): run approved, published Facebook posts as Meta ads on NRC's
 * own ad account, with second-person approval, a tenant-wide emergency stop
 * and spend per campaign. Backend: NRC-51/52/53/54 (proposed contract in
 * api/ads.ts). Real builds show the in-development screen until those exist;
 * the simulation shows every screen with sample data, labelled as the next release.
 */
export default function AdsPage(): ReactElement {
  const adsInDev = useInDevelopment('ads');
  const description = 'Run approved Facebook posts as Meta ads, and see what each campaign spends.';

  if (adsInDev) {
    return (
      <VStack gap={8}>
        <PageHeader title="Ads" description={description} />
        <InDevelopment feature="Meta ads" description="Running approved posts as ads is in the next release, going live on 15 December." />
      </VStack>
    );
  }

  return (
    <Routes>
      <Route index element={(
        <VStack gap={8}>
          <PageHeader title="Ads" description={description}
            actions={<Button variant="primary" icon="mega" href={`${ADS_PATH}/new`} tip="Choose an approved, published Facebook post and set its audience and budget. It starts paused.">Run a post as an ad</Button>} />
          <NextReleaseNote />
          <CampaignsPage />
        </VStack>
      )} />
      <Route path="new" element={<RunAsAdPage />} />
      <Route path="campaigns/:campaignId" element={<CampaignPage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
