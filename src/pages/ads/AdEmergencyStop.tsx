import { useState, type ReactElement } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { adControlsApi, type AdControls } from '@/api/adRuns';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Form';
import { Alert } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { PageNotice } from '@/components/ui/PageNotice';
import { useToast } from '@/components/ui/Toast';
import { fmtDateTime } from '@/lib/utils';
import { adRunProblem } from './adRunRules';
import { useAdsMutation } from './useAdRuns';
import { Person } from '@/lib/people';
import { useT } from '@/context/LanguageContext';

/** Publishers, approvers and administrators may stop and lift (NRC-52). */
export const canStop = (can: (c: 'publication:manage' | 'approval:decide' | 'membership:manage') => boolean): boolean =>
  can('publication:manage') || can('approval:decide') || can('membership:manage');

/**
 * The Emergency stop button, next to Run a post as an ad in the page header. A stop pauses every ad of
 * the organisation on Meta; it shows only while ads are on, no stop is active and the person may stop.
 */
export function EmergencyStopButton({ controls: c }: { controls: AdControls | undefined }): ReactElement | null {
  const { can } = useAuth();
  const [stopping, setStopping] = useState(false);
  if (!c || c.stopped || c.ads_mode === 'off' || !canStop(can)) return null;
  return (
    <>
      <Button variant="danger-outline" icon="stop" data-tour="ads-emergency-stop" onClick={() => setStopping(true)}
        tip="Pauses every ad of this organisation on Meta at once.">Emergency stop</Button>
      {stopping && <StopDialog onClose={() => setStopping(false)} />}
    </>
  );
}

/**
 * The ads mode notices (GET /ad-controls) and, while a stop is on, the stop with its lift button.
 * With ads off every ad command is refused; lifting a stop resumes nothing.
 */
export function AdControlsNotices({ controls: c }: { controls: AdControls }): ReactElement | null {
  const { can } = useAuth();
  const { toast } = useToast();
  const t = useT();
  const lift = useAdsMutation(adControlsApi.lift);
  const stillPausing = c.pause_results.filter((r) => !r.paused).length;
  return (
    <>
      {c.ads_mode === 'off' && (
        <PageNotice id="ads-mode" tone="info" title={t('Ads are switched off here')}>
          {t('No ad can be created, started or changed in this environment. Ad runs made before stay readable.')}
        </PageNotice>
      )}
      {c.ads_mode === 'simulator' && (
        <PageNotice id="ads-mode" tone="info" title={t('Ads simulator')}>
          {t('Ads here go to a simulator, not to Meta. Nothing is shown to anyone or paid for. Each run is labelled Simulated.')}
        </PageNotice>
      )}
      {c.stopped && (
        <Alert tone="blocked" title={t('The emergency stop is on. No ad can be activated or resumed.')}
          action={canStop(can)
            ? <Button size="sm" variant="secondary" loading={lift.isPending}
                onClick={() => lift.mutate([], {
                  onSuccess: () => toast(t('Emergency stop lifted'), 'done', t('Every ad stays paused. A second person activates each one again.')),
                  onError: (e) => toast(adRunProblem(e, t).title, 'blocked', adRunProblem(e, t).text),
                })}>Lift the stop</Button>
            : undefined}>
          {c.changed_by ? <Person id={c.changed_by} /> : t('Someone')} {t('stopped every ad')}{c.changed_at ? ` ${t('on {date}', { date: fmtDateTime(c.changed_at) })}` : ''}{c.reason ? `: “${c.reason}”` : ''}.
          {stillPausing > 0 && ` ${t(stillPausing === 1 ? '{n} ad is still being paused on Meta.' : '{n} ads are still being paused on Meta.', { n: stillPausing })}`}
          {' '}{t('Lifting the stop does not restart any ad.')}
        </Alert>
      )}
    </>
  );
}

function StopDialog({ onClose }: { onClose: () => void }): ReactElement {
  const { toast } = useToast();
  const t = useT();
  const [reason, setReason] = useState('');
  const stop = useAdsMutation(adControlsApi.stop);
  const r = reason.trim();
  const submit = () => stop.mutate([r], {
    onSuccess: (c) => {
      const left = c.pause_results.filter((x) => !x.paused).length;
      toast(t('Every ad is stopped'), 'done', left ? t('{n} still being paused on Meta; the system keeps trying.', { n: left }) : t('Nothing runs until the stop is lifted and each ad is activated again.'));
      onClose();
    },
    onError: (e) => toast(adRunProblem(e, t).title, 'blocked', `${adRunProblem(e, t).text} ${t('If ads must stop now, pause them in Meta Ads Manager.')}`),
  });
  return (
    <Modal open onClose={onClose} title="Stop every ad now?" icon="stop"
      subtitle={t('Every ad of this organisation is paused on Meta at once. Starting them again needs a second person for each one.')}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button variant="danger" icon="stop" loading={stop.isPending} disabled={!r || r.length > 500} onClick={submit}>Stop every ad</Button>
      </>}>
      <Textarea label="Reason" required value={reason} onChange={(e) => setReason(e.target.value)} rows={3} limit={500}
        placeholder="What happened, for the audit log" info="Why every ad is being stopped. It is saved in the audit log with your name and the time." />
    </Modal>
  );
}
