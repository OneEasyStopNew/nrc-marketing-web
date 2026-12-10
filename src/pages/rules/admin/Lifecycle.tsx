import { useState, type ReactElement, type ReactNode } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { useSession } from '@/auth/AuthProvider';
import { isApiError } from '@/api/errors';
import {
  bundleConflict,
  commandsFor,
  commandsForOthers,
  needsReason,
  policyAdminApi,
  type BundleCommand,
  type PolicyBundleDetail,
} from '@/api/policyAdmin';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Form';
import { Alert } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/context/LanguageContext';
import type { Tx } from '@/pages/create/tx';
import { ISSUE_WORD, STATE_WORD } from './labels';
import { useRulebookChange } from './useRulebooks';

/**
 * The status buttons of one rulebook (NRC-20). Only the commands the viewer's
 * role may run in this status are offered; the ones another role holds are
 * named, so nobody wonders why a button is missing. Every command asks for
 * confirmation and says what happens; reject, activate, roll back and retire
 * also ask for a reason. The API stays the authority (403, 409, 412).
 */

const COMMAND: Record<BundleCommand, { label: string; does: (b: PolicyBundleDetail, t: Tx) => string; danger?: boolean }> = {
  submit: { label: 'Send for review', does: () => 'The policy owner will approve or reject it. It cannot be edited while it is in review.' },
  approve: { label: 'Approve', does: () => 'It becomes approved and its search index is built. It is not in use until a policy administrator activates it.' },
  reject: { label: 'Reject', does: () => 'It is rejected and stays in the history. It can never be activated.', danger: true },
  return_to_draft: { label: 'Return to draft', does: () => 'It goes back to draft so it can be changed, then sent for review again.' },
  build: { label: 'Build again', does: () => 'The search index is built again after the failed build. It still needs activating afterwards.' },
  activate: {
    label: 'Activate',
    does: (b, t) => t('Version {n} becomes the rulebook every brief, caption and image is checked against. The version in use now is retired. Validation results and approvals made under it are marked out of date.', { n: b.version }),
  },
  rollback: {
    label: 'Roll back to this version',
    does: (b, t) => t('Version {n} becomes active again. The version in use now is retired. Validation results and approvals made under it are marked out of date.', { n: b.version }),
  },
  retire: {
    label: 'Retire',
    does: () => 'It stops being used. Until another version is activated, there is no active rulebook and validation cannot pass anything.',
    danger: true,
  },
};

const WHO: Record<BundleCommand, string> = {
  submit: 'a policy administrator', return_to_draft: 'a policy administrator or the policy owner', approve: 'the policy owner',
  reject: 'the policy owner', build: 'a policy administrator', activate: 'a policy administrator', rollback: 'a policy administrator', retire: 'a policy administrator',
};

/**
 * The status buttons of the page header. The first command that is not a
 * danger is the primary button; when there is none, `extra` (the new-draft
 * button) gets to be primary, so a view never has two.
 */
export function StatusActions({ bundle: b, extra }: {
  bundle: PolicyBundleDetail;
  /** Rendered after the commands; told whether it is the primary button. */
  extra?: (primary: boolean) => ReactNode;
}): ReactElement | null {
  const caps = useSession().context.capabilities;
  const t = useT();
  const mine = commandsFor(b.lifecycle_state, caps, !!b.activated_at);
  const [open, setOpen] = useState<BundleCommand | null>(null);
  const primary = mine.find((c) => !COMMAND[c].danger);
  const more = extra?.(!primary);
  // Kept while its window is open: the window still has to show its message and close.
  if (mine.length === 0 && !more && !open) return null;

  return (
    <HStack gap={2} vAlign="center" wrap="wrap" role="group" aria-label={t('Status actions')} data-tour="status-actions">
      {mine.map((c) => (
        <Button key={c} variant={c === primary ? 'primary' : 'secondary'} tip={COMMAND[c].does(b, t)} onClick={() => setOpen(c)}>{COMMAND[c].label}</Button>
      ))}
      {more}
      {open && <ConfirmCommand bundle={b} command={open} onClose={() => setOpen(null)} />}
    </HStack>
  );
}

/** The commands this status offers that another role holds, named so nobody wonders why a button is missing. */
export function OthersCanDo({ bundle: b }: { bundle: PolicyBundleDetail }): ReactElement | null {
  const caps = useSession().context.capabilities;
  const t = useT();
  const others = commandsForOthers(b.lifecycle_state, caps, !!b.activated_at);
  if (others.length === 0) return null;
  return (
    <VStack gap={1}>
      {others.map((c) => (
        <Text key={c} type="supporting" color="secondary">{t('{label}: only {who} can do this.', { label: t(COMMAND[c].label), who: t(WHO[c]) })}</Text>
      ))}
    </VStack>
  );
}

function ConfirmCommand({ bundle: b, command, onClose }: { bundle: PolicyBundleDetail; command: BundleCommand; onClose: () => void }): ReactElement {
  const { toast } = useToast();
  const t = useT();
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const change = useRulebookChange((why: string | null) => policyAdminApi.transition(b.id, b.revision, command, why));
  const spec = COMMAND[command];
  const reasonNeeded = needsReason(command);
  const failure = change.error ? failureOf(change.error, t) : null;

  const run = () => {
    if (reasonNeeded && !reason.trim()) { setMissing(true); return; }
    change.mutate([reasonNeeded ? reason : null], {
      onSuccess: (next) => {
        toast(t('Version {n} is now {state}', { n: next.version, state: t(STATE_WORD[next.lifecycle_state][1]).toLowerCase() }), 'done');
        onClose();
      },
    });
  };

  return (
    <Modal open onClose={onClose} title={t('{label}: version {n}', { label: t(spec.label), n: b.version })}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant={spec.danger ? 'danger' : 'primary'} loading={change.isPending} onClick={run}>{spec.label}</Button>
        </>
      )}>
      <VStack gap={4}>
        <Text type="body">{spec.does(b, t)}</Text>
        {reasonNeeded && (
          <Textarea label={t('Reason')} required rows={3} limit={1000} value={reason}
            help={t('Kept in the history with your name.')}
            error={missing && !reason.trim() ? t('Give a reason.') : undefined}
            onChange={(e) => setReason(e.target.value)} />
        )}
        {failure}
      </VStack>
    </Modal>
  );
}

/** What went wrong, in words, with the blocking problems listed when the server sends them. */
function failureOf(e: Error, t: Tx): ReactElement {
  const conflict = bundleConflict(e);
  if (conflict?.kind === 'issues') {
    return (
      <Alert tone="blocked" title="Problems block this">
        <VStack gap={1}>
          {conflict.issues.map((i, n) => <Text key={`${i.subject}-${n}`} type="body" wordBreak="break-word">{t('{issue}: {message}', { issue: t(ISSUE_WORD[i.code]), message: i.message })}</Text>)}
        </VStack>
      </Alert>
    );
  }
  if (conflict?.kind === 'state') {
    return <Alert tone="blocked" title="The status changed">{t('This rulebook is now {state}. Close this and look again.', { state: t(STATE_WORD[conflict.state][1]).toLowerCase() })}</Alert>;
  }
  if (isApiError(e) && e.kind === 'stale') return <Alert tone="blocked" title="Someone changed this rulebook">Close this; the page shows the latest version. Then try again.</Alert>;
  if (isApiError(e) && e.kind === 'forbidden') return <Alert tone="blocked" title="Not allowed">Your role cannot do this. Nothing was changed.</Alert>;
  return <Alert tone="blocked" title="It did not work">{isApiError(e) ? e.message : 'Try again in a moment. Nothing was changed.'}</Alert>;
}
