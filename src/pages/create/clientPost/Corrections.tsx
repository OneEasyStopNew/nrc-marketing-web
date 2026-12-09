import { useRef, useState, type ReactElement } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { useSession } from '@/auth/AuthProvider';
import {
  NOTE_MAX, clientCreativesApi, newClientKey,
  type ClientReport, type CorrectionProposal, type VersionedCreative,
} from '@/api/clientCreatives';
import { isApiError } from '@/api/errors';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Textarea } from '@/components/ui/Form';
import { Alert, SkeletonRows } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/context/LanguageContext';
import { correctionWord } from './clientRules';
import { postKey, useProposals } from './useClientPost';
import { Wrap } from './Wrap';

/**
 * Suggested corrections (NRC-11) of the current report's findings. Accepting one makes the next
 * version and checks it; the original stays. A picture repair cannot be made automatically: the
 * backend says so (AUTOMATED_EDIT_UNSUPPORTED) and nothing changes. Until the backend wires NRC-11
 * this card shows its reason instead of the step.
 */
export function Corrections({ versioned, report, canEdit }: {
  versioned: VersionedCreative;
  report: ClientReport | null;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const { creative } = versioned;
  const { context } = useSession();
  const qc = useQueryClient();
  const { toast } = useToast();
  const q = useProposals(creative.id, creative.version);
  const [asking, setAsking] = useState(false);
  const [deciding, setDeciding] = useState<{ p: CorrectionProposal; accept: boolean } | null>(null);
  const askKey = useRef<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: postKey(context.tenant.tenant_id, creative.id) });

  const findings = report?.components.reduce((n, c) => n + c.findings.length, 0) ?? 0;
  if (!report || (!findings && !q.data?.items.length)) return null;

  const ask = async () => {
    askKey.current ??= newClientKey('proposals');
    setAsking(true);
    try {
      await clientCreativesApi.requestProposals(creative.id, askKey.current);
      askKey.current = null;
      await refresh();
    } catch (e) {
      if (!isApiError(e)) throw e;
      if (!e.retryable) askKey.current = null;
      toast(t('No corrections were suggested'), 'blocked', e.message);
    } finally {
      setAsking(false);
    }
  };

  const open = (q.data?.items ?? []).filter((p) => p.status === 'PROPOSED');
  const done = (q.data?.items ?? []).filter((p) => p.status !== 'PROPOSED');

  return (
    <Card>
      <CardHead title={t('Suggested corrections')} icon="wand" />
      <CardBody>
        {q.isPending ? <SkeletonRows rows={2} />
          : q.isError ? <Alert tone="waiting" title="Suggested corrections could not be loaded">Reload the page to try again.</Alert>
            : !q.data.available ? (
              <Text type="body" color="secondary">{t(q.data.unavailable_reason ?? 'Suggested corrections are not available yet.')} {t('Change the caption or replace a file by hand instead.')}</Text>
            ) : (
              <VStack gap={4}>
                {open.length === 0 && canEdit && report.corrections_available && (
                  <HStack gap={3} vAlign="center" wrap="wrap">
                    <Button variant="secondary" icon="wand" loading={asking} onClick={() => void ask()}>Suggest corrections</Button>
                    <Text type="supporting" color="secondary">{t('Nothing changes until you accept a suggestion.')}</Text>
                  </HStack>
                )}
                {open.map((p) => (
                  <VStack key={p.proposal_id} gap={2}>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Text type="body" weight="semibold">{correctionWord(p.target, t)}{p.rule_id ? ` · ${p.rule_id}` : ''}</Text>
                      {!p.automated_edit_supported && <Badge variant="waiting">Needs a new file</Badge>}
                    </HStack>
                    <Wrap secondary>{p.reason}</Wrap>
                    {p.diff.length > 0 && (
                      <Text type="body" wordBreak="break-word">
                        {p.diff.map((d, i) => (d.op === 'equal' ? <span key={i}>{d.text}</span>
                          : <span key={i} className={d.op === 'insert' ? 'diff-ins' : 'diff-del'}>{d.text}</span>))}
                      </Text>
                    )}
                    {canEdit && (
                      <HStack gap={2} wrap="wrap">
                        <Button variant="secondary" icon="check" disabled={!p.automated_edit_supported} onClick={() => setDeciding({ p, accept: true })}>
                          {t('Accept as version {n}', { n: creative.version + 1 })}
                        </Button>
                        <Button variant="ghost" onClick={() => setDeciding({ p, accept: false })}>Reject</Button>
                      </HStack>
                    )}
                    {!p.automated_edit_supported && <Text type="supporting" color="secondary">{t('This cannot be applied automatically. Replace the file by hand, or regenerate it (paid).')}</Text>}
                  </VStack>
                ))}
                {done.length > 0 && (
                  <List hasDividers density="compact" aria-label={t('Decided suggestions')}>
                    {done.map((p) => (
                      <ListItem key={p.proposal_id} label={<Wrap>{correctionWord(p.target, t)}{p.rule_id ? ` · ${p.rule_id}` : ''}</Wrap>}
                        description={p.decision_note ? <Wrap secondary>{p.decision_note}</Wrap> : undefined}
                        endContent={<Badge variant={p.status === 'ACCEPTED' ? 'done' : 'neutral'}>{p.status === 'ACCEPTED' ? 'Accepted' : p.status === 'REJECTED' ? 'Rejected' : 'Replaced by a newer version'}</Badge>} />
                    ))}
                  </List>
                )}
              </VStack>
            )}
      </CardBody>
      {deciding && <DecideDialog versioned={versioned} proposal={deciding.p} accept={deciding.accept} onDone={() => { setDeciding(null); void refresh(); }} onClose={() => setDeciding(null)} />}
    </Card>
  );
}

function DecideDialog({ versioned, proposal, accept, onDone, onClose }: {
  versioned: VersionedCreative;
  proposal: CorrectionProposal;
  accept: boolean;
  onDone: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const { creative } = versioned;
  const { toast } = useToast();
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const key = useRef(newClientKey(accept ? 'accept' : 'reject'));

  const submit = async () => {
    setSending(true);
    setProblem(null);
    const n = note.trim() || null;
    try {
      if (accept) {
        const r = await clientCreativesApi.accept(creative.id, proposal.proposal_id, proposal.base_version, n, key.current);
        toast(t('Saved as version {n}', { n: r.creative.version }), 'done', t('It was checked again; the result is shown above.'));
      } else {
        await clientCreativesApi.reject(creative.id, proposal.proposal_id, n, key.current);
        toast(t('Suggestion rejected'), 'done', t('The post stays as it is.'));
      }
      onDone();
    } catch (e) {
      if (!isApiError(e)) throw e;
      key.current = newClientKey(accept ? 'accept' : 'reject');
      if (e.code === 'VERSION_CONFLICT' || e.code === 'CORRECTION_NOT_OPEN') { toast(t('The post changed'), 'waiting', t('The latest version is loaded.')); onDone(); return; }
      setProblem(e.code === 'AUTOMATED_EDIT_UNSUPPORTED' ? t('This cannot be applied automatically. Replace the file by hand, or regenerate it (paid). Nothing was changed.') : e.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal open onClose={onClose} icon={accept ? 'check' : 'x'} title={t(accept ? 'Accept this suggestion?' : 'Reject this suggestion?')}
      footer={(<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={sending} onClick={() => void submit()}>{accept ? t('Accept as version {n}', { n: creative.version + 1 }) : t('Reject')}</Button></>)}>
      <VStack gap={4}>
        <Text type="body" color="secondary">
          {accept ? t('Version {a} is made from it and checked at once. Version {b} stays as it was.', { a: creative.version + 1, b: proposal.base_version }) : t('The post stays as it is.')}
        </Text>
        <Textarea label={t('Note')} rows={3} value={note} limit={NOTE_MAX} help={t('Optional. Kept with the decision.')} onChange={(e) => setNote(e.target.value)} />
        {problem && <Alert tone="blocked" title="Nothing was changed">{problem}</Alert>}
      </VStack>
    </Modal>
  );
}
