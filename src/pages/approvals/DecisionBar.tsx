import { useState, type ReactElement } from 'react';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@/components/ui/Text';
import { TextInput } from '@/components/ui/fields';
import { ToggleButton, ToggleButtonGroup } from '@astryxdesign/core/ToggleButton';
import type { Decision } from '@/api/workspace';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { InfoTip } from '@/components/ui/InfoTip';
import { TERMS } from '@/config/help';
import { useT } from '@/context/LanguageContext';

/**
 * The decision on one review, as a bar ("Decision bar pinned at the bottom"
 * design): which version, three choice buttons, a line saying what the choice
 * does, the reason for the creator and the one button that records it.
 * Approve needs a current, passed validation; Reject and Request changes need
 * a reason. The API checks all of it again.
 */

/** The order of the buttons: the strongest no first, approve last. */
// Each choice carries a coloured icon (red, amber, green) beside its word, so it reads as a button and colour is never alone.
const CHOICES: { value: Decision; label: string; icon: ReactElement; does: string; submit: string }[] = [
  { value: 'REJECT', label: 'Reject', icon: <Icon name="x-circle" color="error" />, does: 'Reject: this post will not be used.', submit: 'Reject post' },
  {
    value: 'REQUEST_CHANGES', label: 'Request changes', icon: <Icon name="edit" color="warning" />,
    does: 'Request changes: the creator fixes it and the new version comes back here once its checks pass.', submit: 'Send back for changes',
  },
  {
    value: 'APPROVE', label: 'Approve', icon: <Icon name="check-circle" color="success" />,
    does: 'Approve: a publisher can then schedule it. Approval is not publication.', submit: 'Record decision',
  },
];

interface Errors { decision?: string; reason?: string }

/**
 * The shortest reason the API takes for Reject and Request changes (MIN_DECISION_REASON_CHARS in
 * the API's app/schemas/approvals.py). Checked here first, so a short reason gets a clear message
 * by the field instead of the API's "The request has invalid fields" (15 Dec 2026).
 */
export const MIN_DECISION_REASON_CHARS = 10;

export function DecisionBar({ version, canApprove, approveBlockedWhy, blocked, busy, onSubmit }: {
  version: number;
  /** Validation of this version is current and passed. */
  canApprove: boolean;
  /** Why Approve is off, in one sentence. */
  approveBlockedWhy?: string;
  /** The reviewer cannot decide at all (the page says why). */
  blocked: boolean;
  busy: boolean;
  /** Records the decision; resolves with the server's field messages when it refuses. */
  onSubmit: (decision: Decision, reason: string) => Promise<Errors | void>;
}): ReactElement {
  const t = useT();
  const [decision, setDecision] = useState<Decision | null>(null);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const chosen = CHOICES.find((c) => c.value === decision);

  const submit = async () => {
    const e: Errors = {};
    if (!decision) e.decision = t('Choose a decision.');
    else if (decision !== 'APPROVE' && !reason.trim()) e.reason = t('Say what needs to change, so the creator can fix it.');
    else if (decision !== 'APPROVE' && [...reason.trim()].length < MIN_DECISION_REASON_CHARS) {
      e.reason = t('Write at least {min} characters, so the creator knows what to change ({n} so far).', { min: MIN_DECISION_REASON_CHARS, n: [...reason.trim()].length });
    }
    setErrors(e);
    if (!decision || Object.keys(e).length) return;
    const refused = await onSubmit(decision, reason.trim());
    if (refused) setErrors(refused);
  };

  return (
    <VStack gap={4}>
      <HStack gap={4} vAlign="center" hAlign="between" wrap="wrap">
        <VStack gap={1}>
          <HStack gap={1} vAlign="center">
            <Text type="body" weight="semibold">{t('Your decision on version {n}', { n: version })}</Text>
            <InfoTip text={t(TERMS.approvals.approvalNotPublication.meaning)} label={t('What approving does')} />
          </HStack>
          <Text type="supporting" color="secondary">{t(chosen?.does ?? 'Choose what happens to this version.')}</Text>
          {!canApprove && !blocked && approveBlockedWhy && (
            <HStack gap={2} vAlign="center">
              <Icon name="alert-circle" size={16} color="warning" />
              <Text type="supporting" color="secondary">{t('Approve is not available. {why}', { why: t(approveBlockedWhy) })}</Text>
            </HStack>
          )}
          {errors.decision && (
            <HStack gap={2} vAlign="center" role="alert">
              <Icon name="alert-circle" size={16} color="error" />
              <Text type="supporting">{errors.decision}</Text>
            </HStack>
          )}
        </VStack>
        <ToggleButtonGroup label={t('Decision')} value={decision}
          onChange={(v) => { setDecision(v as Decision | null); setErrors({}); }} isDisabled={blocked}>
          {CHOICES.map((c) => (
            <ToggleButton key={c.value} value={c.value} label={t(c.label)} icon={c.icon} isDisabled={c.value === 'APPROVE' && !canApprove} />
          ))}
        </ToggleButtonGroup>
      </HStack>
      <HStack gap={3} vAlign="end" wrap="wrap">
        <StackItem size="fill">
          <TextInput label="Reason for the creator" labelTooltip={t('Tell the creator why, and what to change. Needed for Reject and Request changes (at least {min} characters), optional for Approve.', { min: MIN_DECISION_REASON_CHARS })} placeholder={t(decision === 'APPROVE' ? 'Optional: a note for the creator' : 'Say what needs to change')} value={reason}
            onChange={(v) => { setReason(v); setErrors((e) => ({ ...e, reason: undefined })); }}
            isDisabled={blocked} isOptional={decision === 'APPROVE'} isRequired={decision !== null && decision !== 'APPROVE'}
            status={errors.reason ? { type: 'error', message: errors.reason } : undefined} width="100%" />
        </StackItem>
        <Button variant={decision === 'REJECT' ? 'danger' : 'primary'} loading={busy} disabled={blocked} tip={t('Save the choice you made above. Reject and Request changes need a reason first.')} onClick={() => void submit()}>
          {chosen?.submit ?? 'Record decision'}
        </Button>
      </HStack>
    </VStack>
  );
}
