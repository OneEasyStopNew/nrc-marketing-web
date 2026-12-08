import type { ComponentProps, ReactElement } from 'react';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { DateInput } from '@astryxdesign/core/DateInput';
import { VStack } from '@astryxdesign/core/Layout';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Alert } from '@/components/ui/Misc';
import { asksRelease, type PersonAnswer, type ReleaseAnswers, type ReleaseErrors } from './releaseRules';

type ISODate = NonNullable<ComponentProps<typeof DateInput>['value']>;

/**
 * "Can a person be identified in it?" and, for yes or not sure, the release: its reference, whether
 * it covers Facebook, and when it ends. The answers are the uploader's declaration, not a check.
 */
export function ReleaseQuestions({ value, onChange, errors = {}, disabled = false, many = false }: {
  value: ReleaseAnswers;
  onChange: (next: ReleaseAnswers) => void;
  errors?: ReleaseErrors;
  disabled?: boolean;
  /** Asked once for several files: the words say "any of the files". */
  many?: boolean;
}): ReactElement {
  const status = (k: keyof ReleaseErrors) => (errors[k] ? { type: 'error' as const, message: errors[k] } : undefined);
  const set = (patch: Partial<ReleaseAnswers>) => onChange({ ...value, ...patch });
  return (
    <VStack gap={4}>
      <RadioList label={many ? 'Can a person be identified in any of the files?' : 'Can a person be identified in it?'} isRequired isDisabled={disabled} value={value.person}
        description="A face or anything else that shows who someone is. This is your declaration, not a check."
        onChange={(v) => set({ person: v as PersonAnswer })}
        status={status('person')}>
        <RadioListItem value="no" label="No" />
        <RadioListItem value="yes" label="Yes" />
        <RadioListItem value="unknown" label="Not sure" />
      </RadioList>
      {asksRelease(value) && (
        <VStack gap={4}>
          <TextInput label="Release reference" isRequired={value.person === 'yes'} isOptional={value.person !== 'yes'} value={value.ref} isDisabled={disabled}
            onChange={(v) => set({ ref: v })} placeholder="RELEASE-2026-0142" width="100%"
            description="The id of the signed release record, not the document itself."
            status={status('ref')} statusVariant="detached" />
          <CheckboxInput label="The release covers Facebook" value={value.facebook} onChange={(v) => set({ facebook: v })} isDisabled={disabled}
            description="Leave it unticked if the release names no channel." />
          <DateInput label="Release ends" isOptional value={value.ends as ISODate | undefined} onChange={(v) => set({ ends: v ?? undefined })} isDisabled={disabled}
            description="Leave empty if it does not expire." status={status('ends')} />
          {value.person === 'unknown' && !value.ref.trim() && (
            <Alert tone="waiting">Without a release reference, a post using {many ? 'these files' : 'this file'} cannot be approved or published.</Alert>
          )}
        </VStack>
      )}
    </VStack>
  );
}
