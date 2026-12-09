import { useRef, useState, type ReactElement } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useSession } from '@/auth/AuthProvider';
import { newPublicationKey, publicationsApi, type PublicationSummary } from '@/api/publications';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/context/LanguageContext';
import { fmtDateTime } from '@/lib/utils';
import { publicationStatus, publishProblem, translateMessage } from './publishRules';

/** The status of a publication as a word with its colour, never the colour alone. */
export function PublicationBadge({ p }: { p: Pick<PublicationSummary, 'state' | 'state_code' | 'simulated'> }): ReactElement {
  const s = publicationStatus(p);
  return <Badge variant={s.tone}>{s.word}</Badge>;
}

/** An error message with the reference the team can look up. */
export function ProblemText({ message, reference }: { message: string; reference?: string }): ReactElement {
  const t = useT();
  return (
    <VStack gap={1}>
      <Text type="body">{translateMessage(t, message)}</Text>
      {reference && <Text type="supporting" color="secondary">{t('Reference {reference}', { reference })}</Text>}
    </VStack>
  );
}

/**
 * Where publishing stands for the organisation: the mode (a simulator never reaches Facebook), an
 * emergency pause by the operators or by this organisation, and the button to pause or resume. The
 * pause takes effect on the next dispatch step; nothing is cancelled.
 */
export function PublishingControls(): ReactElement {
  const { context } = useSession();
  const tenant = context.tenant.tenant_id;
  const { toast } = useToast();
  const t = useT();
  const client = useQueryClient();
  const controls = useQuery({ queryKey: ['publish', tenant, 'controls'], queryFn: ({ signal }) => publicationsApi.controls(signal) });
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<{ message: string; reference?: string } | null>(null);
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const reload = () => client.invalidateQueries({ queryKey: ['publish', tenant, 'controls'] });

  const pause = useMutation({ mutationFn: (v: { reason: string; key: string }) => publicationsApi.pause(v.reason, v.key) });
  const resume = useMutation({ mutationFn: (key: string) => publicationsApi.resume(key) });

  const doPause = async () => {
    const text = reason.trim();
    if (attempt.current?.payload !== text) attempt.current = { payload: text, key: newPublicationKey() };
    setProblem(null);
    try {
      await pause.mutateAsync({ reason: text, key: attempt.current.key });
      attempt.current = null;
      setAsking(false);
      setReason('');
      await reload();
      toast(t('Publishing paused'), 'waiting', t('Nothing is cancelled. Posts already sent to Meta are not affected.'));
    } catch (e) {
      const p = publishProblem(e);
      setProblem({ message: p.message, reference: p.reference });
    }
  };
  const doResume = async () => {
    try {
      await resume.mutateAsync(newPublicationKey());
      await reload();
      toast(t('Publishing resumed'), 'done', t('Posts that are due are sent again.'));
    } catch (e) {
      const p = publishProblem(e);
      const said = translateMessage(t, p.message);
      toast(t('Publishing was not resumed'), 'blocked', p.reference ? `${said} ${t('Reference {reference}.', { reference: p.reference })}` : said);
    }
  };

  if (controls.isError) {
    const p = publishProblem(controls.error);
    return <Alert tone="blocked" title="Could not load the publishing controls"><ProblemText message={p.message} reference={p.reference} /></Alert>;
  }
  const c = controls.data;
  if (!c) return <Text type="supporting" color="secondary">{t('Loading the publishing controls.')}</Text>;

  return (
    <VStack gap={3}>
      {c.publishing_mode === 'simulator' && (
        <Alert tone="waiting" title="Simulator mode">Posts go to a labelled simulator, not to Facebook. Post ids and links are not real.</Alert>
      )}
      {c.publishing_mode === 'off' && (
        <Alert tone="blocked" title="Publishing is switched off">Nothing is sent to Meta until an operator turns publishing on.</Alert>
      )}
      {c.global_paused && (
        <Alert tone="blocked" title="Publishing is paused for everyone">An operator paused it. Nothing is sent to Meta until they lift it.</Alert>
      )}
      {c.tenant_paused ? (
        <Alert tone="waiting" title="Publishing is paused for your organisation"
          action={<Button size="sm" variant="secondary" loading={resume.isPending} onClick={() => void doResume()}>Resume publishing</Button>}>
          {`${c.reason ?? t('No reason was given.')}${c.changed_at ? ` ${t('Paused {when}.', { when: fmtDateTime(c.changed_at) })}` : ''} ${t('Due posts wait until it is resumed.')}`}
        </Alert>
      ) : (
        <div><Button size="sm" variant="secondary" icon="stop" onClick={() => setAsking(true)}>Pause publishing</Button></div>
      )}
      <Modal open={asking} onClose={() => setAsking(false)} title={t('Pause publishing')} size="md"
        footer={(
          <>
            <Button variant="ghost" onClick={() => setAsking(false)}>Keep publishing</Button>
            <Button variant="danger" loading={pause.isPending} onClick={() => void doPause()}>Pause publishing</Button>
          </>
        )}>
        <VStack gap={4}>
          <Text type="body">{t('While paused, nothing due is sent to Meta. Nothing is cancelled, and posts already sent are not affected.')}</Text>
          <TextInput label={t('Why are you pausing publishing?')} isRequired value={reason} width="100%" description={t('3 to 500 characters. Your team sees it.')}
            status={problem ? { type: 'error', message: problem.reference ? `${translateMessage(t, problem.message)} ${t('Reference {reference}.', { reference: problem.reference })}` : translateMessage(t, problem.message) } : undefined}
            onChange={(v) => { setReason(v); setProblem(null); }} />
        </VStack>
      </Modal>
    </VStack>
  );
}
