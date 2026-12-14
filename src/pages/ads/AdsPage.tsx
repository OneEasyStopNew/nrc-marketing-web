import { lazy, type ReactElement } from 'react';
import { Route, Routes, useParams } from 'react-router-dom';
import { VStack } from '@astryxdesign/core/Layout';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/Misc';
import NotFound from '@/pages/NotFound';
import { QueryState } from '@/pages/shared/ui';
import { AdAccountCard } from './AdAccountCard';
import { ADS_PATH } from './adAccountRules';
import { AdControlsNotices, EmergencyStopButton } from './AdEmergencyStop';
import { AdRunsList } from './AdRunsList';
import { AdSpendCard } from './AdSpendCard';
import { StudyAdSettingsCard } from './StudyAdSettingsCard';
import { useAdControls } from './useAdRuns';
import { useAdSocialSets, useSetAdAccount } from './useAdAccount';

const RunAsAdPage = lazy(() => import('./RunAsAdPage'));
const AdRunPage = lazy(() => import('./AdRunPage'));

/**
 * Ads (NRC-55 on the backend's NRC-51, NRC-52 and NRC-54): the ad account of a social set, the
 * emergency stop, every ad run, and for administrators the spend of the set and each study's ad
 * settings. Running a published Facebook post as an ad creates it paused; a second person activates it.
 */
export default function AdsPage(): ReactElement {
  return (
    <Routes>
      <Route index element={<AdsHome />} />
      {/* Also where the ads login returns to, so the ad account is connected to the set it was started for. */}
      <Route path="sets/:setId" element={<AdAccounts />} />
      <Route path="accounts" element={<AdAccounts />} />
      <Route path="new" element={<RunAsAdPage />} />
      <Route path="runs/:runId" element={<AdRunPage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function AdsHome(): ReactElement {
  const { can } = useAuth();
  const controls = useAdControls();
  const publisher = can('publication:manage');
  const admin = can('membership:manage');
  const off = controls.data?.ads_mode === 'off';
  return (
    <VStack gap={8}>
      <PageHeader title="Ads" description="Run approved, published Facebook posts as Meta ads, and see what they spend."
        actions={(
            <>
              {publisher && !off && <Button variant="primary" icon="mega" data-tour="ads-run-post" href={`${ADS_PATH}/new`} tip="Choose a published Facebook post and set its audience and budget. It starts paused.">Run a post as an ad</Button>}
              <Button variant="ghost" icon="gear" href={`${ADS_PATH}/accounts`} tip="Connect or change the Meta ad account, and set each study's ad limits. Also under Settings.">Ad accounts</Button>
              <EmergencyStopButton controls={controls.data} />
            </>
          )} />
      <QueryState query={controls} what="the ads mode">
        {(c) => <AdControlsNotices controls={c} />}
      </QueryState>
      <AdRunsList />
      {admin && <AdminSpend />}
    </VStack>
  );
}

/**
 * Setup, apart from the daily ad runs (14 Dec 2026): the Meta ad account of a social set and, for
 * administrators, each study's ad settings. In the menu under Settings; the ads login returns here.
 */
function AdAccounts(): ReactElement {
  const { setId } = useParams();
  const { can } = useAuth();
  return (
    <VStack gap={8}>
      <PageHeader title="Ad accounts" description="The Meta ad account each social set runs ads from, and each study's ad limits." />
      <AdAccountCard setId={setId} primary />
      {can('membership:manage') && <StudyAdSettingsCard />}
    </VStack>
  );
}

/** The spend of the set in the address (or the first set), once that set has an ad account. */
function AdminSpend({ setId }: { setId?: string }): ReactElement | null {
  const sets = useAdSocialSets();
  const items = sets.data?.items ?? [];
  const set = (setId ? items.find((s) => s.id === setId) : undefined) ?? items[0];
  const account = useSetAdAccount(set?.id ?? '', !!set);
  if (!set || !account.isSuccess || account.data.state === 'DISCONNECTED') return null;
  return <AdSpendCard key={set.id} setId={set.id} />;
}
