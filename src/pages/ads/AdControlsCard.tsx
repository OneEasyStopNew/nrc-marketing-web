import { useState, type ReactElement } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { useAuth } from '@/auth/AuthProvider';
import { adControlsApi, type AdControls } from '@/api/adRuns';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Textarea } from '@/components/ui/Form';
import { Alert } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { PageNotice } from '@/components/ui/PageNotice';
import { useToast } from '@/components/ui/Toast';
import { fmtDateTime } from '@/lib/utils';
import { adRunProblem } from './adRunRules';
import { useAdsMutation } from './useAdRuns';

/** Publishers, approvers and administrators may stop and lift (NRC-52). */
const canStop = (can: (c: 'publication:manage' | 'approval:decide' | 'membership:manage') => boolean): boolean =>
  can('publication:manage') || can('approval:decide') || can('membership:manage');

/**
 * The ads mode and the emergency stop (GET /ad-controls). With ads off every ad command is refused,
 * so the page says so. A stop pauses every ad of the organisation on Meta; lifting it resumes nothing.
 */
export function AdControlsCard({ controls: c }: { controls: AdControls }): ReactElement {
  const { can } = useAuth();
  const { toast } = useToast();
  const [stopping, setStopping] = useState(false);
  const lift = useAdsMutation(adControlsApi.lift);
  const stillPausing = c.pause_results.filter((r) => !r.paused).length;

  return (
    <Card aria-label="Emergency stop" data-tour="ads-emergency-stop">
      <CardHead title="Emergency stop" icon="stop" />
      <CardBody>
        <VStack gap={4}>
          {/* The ads mode is a card at the bottom-left; the card here keeps one plain line. */}
          {c.ads_mode === 'off' && (
            <>
              <PageNotice id="ads-mode" tone="info" title="Ads are switched off here">
                No ad can be created, started or changed in this environment. Ad runs made before stay readable.
              </PageNotice>
              <Text type="supporting" color="secondary">Not available while ads are switched off.</Text>
            </>
          )}
          {c.ads_mode === 'simulator' && (
            <PageNotice id="ads-mode" tone="info" title="Ads simulator">
              Ads here go to a simulator, not to Meta. Nothing is shown to anyone or paid for. Each run is labelled Simulated.
            </PageNotice>
          )}
          {c.stopped ? (
            <Alert tone="blocked" title="The emergency stop is on. No ad can be activated or resumed."
              action={canStop(can)
                ? <Button size="sm" variant="secondary" loading={lift.isPending}
                    onClick={() => lift.mutate([], {
                      onSuccess: () => toast('Emergency stop lifted', 'done', 'Every ad stays paused. A second person activates each one again.'),
                      onError: (e) => toast(adRunProblem(e).title, 'blocked', adRunProblem(e).text),
                    })}>Lift the stop</Button>
                : undefined}>
              {c.changed_by ?? 'Someone'} stopped every ad{c.changed_at ? ` on ${fmtDateTime(c.changed_at)}` : ''}{c.reason ? `: “${c.reason}”` : ''}.
              {stillPausing > 0 && ` ${stillPausing} ${stillPausing === 1 ? 'ad is' : 'ads are'} still being paused on Meta.`}
              {' '}Lifting the stop does not restart any ad.
            </Alert>
          ) : c.ads_mode !== 'off' && canStop(can) && (
            <HStack gap={3} vAlign="center" wrap="wrap">
              <Button variant="danger-outline" size="sm" icon="stop" onClick={() => setStopping(true)}
                tip="Pauses every ad of this organisation on Meta at once. No second person is needed.">Emergency stop</Button>
              <Text type="supporting" color="secondary">Pauses every ad at once. Use it if something is wrong with an ad.</Text>
            </HStack>
          )}
        </VStack>
      </CardBody>
      {stopping && <StopDialog onClose={() => setStopping(false)} />}
    </Card>
  );
}

function StopDialog({ onClose }: { onClose: () => void }): ReactElement {
  const { toast } = useToast();
  const [reason, setReason] = useState('');
  const stop = useAdsMutation(adControlsApi.stop);
  const r = reason.trim();
  const submit = () => stop.mutate([r], {
    onSuccess: (c) => {
      const left = c.pause_results.filter((x) => !x.paused).length;
      toast('Every ad is stopped', 'done', left ? `${left} still being paused on Meta; the system keeps trying.` : 'Nothing runs until the stop is lifted and each ad is activated again.');
      onClose();
    },
    onError: (e) => toast(adRunProblem(e).title, 'blocked', `${adRunProblem(e).text} If ads must stop now, pause them in Meta Ads Manager.`),
  });
  return (
    <Modal open onClose={onClose} title="Stop every ad now?" icon="stop"
      subtitle="Every ad of this organisation is paused on Meta at once. Starting them again needs a second person for each one."
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button variant="danger" icon="stop" loading={stop.isPending} disabled={!r || r.length > 500} onClick={submit}>Stop every ad</Button>
      </>}>
      <Textarea label="Reason" required value={reason} onChange={(e) => setReason(e.target.value)} rows={3} limit={500}
        placeholder="What happened, for the audit log" help="Saved with your name and the time." />
    </Modal>
  );
}
