import type { ComponentProps, ReactElement } from 'react';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { DateInput, RadioList, RadioListItem, TextInput } from '@/components/ui/fields';
import { VStack } from '@astryxdesign/core/Layout';
import { Alert } from '@/components/ui/Misc';
import { useT } from '@/context/LanguageContext';
import { asksRelease, type PersonAnswer, type ReleaseAnswers, type ReleaseErrors } from './releaseRules';

type ISODate = NonNullable<ComponentProps<typeof DateInput>['value']>;

/** Info tips on the labels, so "is a person shown" is not mixed up with "the signed release record". */
const PERSON_TIP = 'A face or anything else that shows who someone is. This is your declaration, not a check. Pick Yes if anyone in any file can be recognised: a face, a name badge, a tattoo or a voice. Pick Not sure if you cannot tell. This is your own statement; nobody checks the pictures. With Yes or Not sure, approval and publishing stay blocked until a release reference is recorded and has not ended.';
const REF_TIP = "The id of the signed release record, not the document itself. It is the ID of the signed permission form (release) or licence, as it appears in the client's records, for example RELEASE-2026-0142. Type only the ID. Do not paste the form or the person's name. Ask the client if you do not have it. Without it, approval and publishing are blocked.";
const ENDS_TIP = 'The last day the signed permission is valid, as written on the form. After that day the file counts as having no permission, so approval and publishing are blocked. Leave it empty if the form has no end date, or if it does not expire.';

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
  const t = useT();
  const status = (k: keyof ReleaseErrors) => (errors[k] ? { type: 'error' as const, message: t(errors[k] ?? '') } : undefined);
  const set = (patch: Partial<ReleaseAnswers>) => onChange({ ...value, ...patch });
  return (
    <VStack gap={4}>
      <RadioList label={t(many ? 'Can a person be identified in any of the files?' : 'Can a person be identified in it?')} isRequired isDisabled={disabled} value={value.person}
        labelTooltip={t(PERSON_TIP)}
        onChange={(v) => set({ person: v as PersonAnswer })}
        status={status('person')}>
        <RadioListItem value="no" label={t('No')} />
        <RadioListItem value="yes" label={t('Yes')} />
        <RadioListItem value="unknown" label={t('Not sure')} />
      </RadioList>
      {asksRelease(value) && (
        <VStack gap={4}>
          <TextInput label={t('Release reference')} isRequired={value.person === 'yes'} isOptional={value.person !== 'yes'} value={value.ref} isDisabled={disabled}
            onChange={(v) => set({ ref: v })} placeholder="RELEASE-2026-0142" width="100%"
            labelTooltip={t(REF_TIP)}
            status={status('ref')} statusVariant="detached" />
          <CheckboxInput label={t('The release covers Facebook')} value={value.facebook} onChange={(v) => set({ facebook: v })} isDisabled={disabled}
            description={t('Tick only if the signed form allows Facebook. Leave it unticked if the form names no place, or only other places.')} />
          <DateInput label={t('Release ends')} isOptional value={value.ends as ISODate | undefined} onChange={(v) => set({ ends: v ?? undefined })} isDisabled={disabled}
            labelTooltip={t(ENDS_TIP)} status={status('ends')} />
          {value.person === 'unknown' && !value.ref.trim() && (
            <Alert tone="waiting">{t(many ? 'Without a release reference, a post using these files cannot be approved or published.' : 'Without a release reference, a post using this file cannot be approved or published.')}</Alert>
          )}
        </VStack>
      )}
    </VStack>
  );
}
