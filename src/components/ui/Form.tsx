import { useId, type ChangeEvent, type ReactNode, type Ref, type ReactElement } from 'react';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@/components/ui/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { TextArea as AxTextArea, TextInput as AxTextInput } from './fields';
import { charCount } from '@/lib/utils';
import { useT, useTr } from '@/context/LanguageContext';

/**
 * Text fields on Astryx (TextInput, TextArea). The props keep the earlier NRC
 * kit's shape (DOM-style onChange, `error`, `info`, `limit`) so the Create page
 * did not change. New pages use the Astryx controls directly.
 *
 * `limit` is counted in Unicode code points, which is how the backend counts.
 * Astryx's own maxLength counts grapheme clusters and stops typing, so it is not
 * used: the backend stays authoritative and the counter shows when it is passed.
 */

/**
 * How the field explains itself (see ./fields): `help` is short text under the label, `info` is
 * long help behind an (i), `plain` is no help because the label says it all. One is required.
 */
type FieldHelp =
  | { info: string; help?: never; plain?: never }
  | { help: string; info?: never; plain?: never }
  | { plain: true; info?: never; help?: never };

interface FieldBase {
  label: string;
  error?: string;
  required?: boolean;
}
export type FieldProps = FieldBase & FieldHelp;

export type InputProps = FieldProps & {
  value: string;
  onChange?: (e: ChangeEvent<HTMLInputElement>) => void;
  type?: 'text' | 'email' | 'search' | 'tel' | 'url' | 'password';
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  ref?: Ref<HTMLInputElement>;
};

export function Input({ label, error, required, info, help, value, onChange, type, placeholder, disabled, ref }: InputProps): ReactElement {
  return (
    <>
      <AxTextInput ref={ref} label={label} value={value} type={type} placeholder={placeholder}
        {...(info ? { labelTooltip: info } : help ? { description: help } : { plain: true as const })} isRequired={required} isOptional={!required && undefined}
        isDisabled={disabled} width="100%"
        status={error ? { type: 'error', message: error } : undefined} statusVariant="detached"
        onChange={(_v, e) => onChange?.(e)} />
    </>
  );
}

export type TextareaProps = FieldProps & {
  value: string;
  onChange?: (e: ChangeEvent<HTMLTextAreaElement>) => void;
  rows?: number;
  placeholder?: string;
  disabled?: boolean;
  /** Character limit shown as a counter, in code points (the backend's count). */
  limit?: number;
  /** A short tip on the counter's line, before the counter. */
  note?: string;
  className?: string;
  ref?: Ref<HTMLTextAreaElement>;
};

export function Textarea({ label, error, required, info, help, value, onChange, rows, placeholder, disabled, limit, note, ref }: TextareaProps): ReactElement {
  const t = useT();
  const countId = `${useId()}-count`;
  const len = charCount(value);
  const over = limit !== undefined && len > limit;
  return (
    <VStack gap={1}>
      <AxTextArea ref={ref} label={label} value={value} rows={rows} placeholder={placeholder}
        {...(info ? { labelTooltip: info } : help ? { description: help } : { plain: true as const })} isRequired={required} isDisabled={disabled} width="100%"
        status={error ? { type: 'error', message: error } : over ? { type: 'error' } : undefined} statusVariant="detached"
        aria-describedby={limit !== undefined ? countId : undefined}
        onChange={(_v, e) => onChange?.(e)} />
      {limit !== undefined && (
        <HStack gap={3} vAlign="center">
          <StackItem size="fill">{note && <Text type="supporting" color="secondary">{t(note)}</Text>}</StackItem>
          <span id={countId}>
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {len} / {limit}<VisuallyHidden> {t('characters')}{over ? `, ${t('over the limit')}` : ''}</VisuallyHidden>
            </Text>
          </span>
        </HStack>
      )}
    </VStack>
  );
}

/** A labelled read-only value inside a form. */
export function Field({ label, children }: { label: ReactNode; children: ReactNode; className?: string }): ReactElement {
  const tr = useTr();
  return (
    <VStack gap={1}>
      <Text type="label">{tr(label)}</Text>
      {children}
    </VStack>
  );
}

export { Select } from './Select';
