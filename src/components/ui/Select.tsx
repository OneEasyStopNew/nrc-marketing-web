import { Children, isValidElement, type ChangeEvent, type ReactNode, type ReactElement } from 'react';
import { Selector } from './Selector';

/**
 * Select on Astryx Selector. Accepts <option> children and a DOM-style
 * onChange like a native select, so existing pages did not change; the
 * children become Selector options.
 */
export interface SelectProps {
  label: string;
  value: string;
  onChange?: (e: ChangeEvent<HTMLSelectElement>) => void;
  children: ReactNode;
  error?: string;
  required?: boolean;
  /** Long help, shown in the (i) beside the label. Leave it out when the label says it all. */
  info?: string;
  /** Says on purpose that the label needs no help. */
  plain?: true;
  disabled?: boolean;
  /** Search box inside the list; on by default above eight options. */
  searchable?: boolean;
  className?: string;
  placeholder?: string;
}

interface Option { value: string; label: string; disabled?: boolean }

function optionsOf(children: ReactNode): { options: Option[]; placeholder?: string } {
  const options: Option[] = [];
  let placeholder: string | undefined;
  Children.forEach(children, (c) => {
    if (!isValidElement<{ value?: string; children?: ReactNode; disabled?: boolean }>(c)) return;
    const value = String(c.props.value ?? '');
    // Option labels are text; anything else in an option is not part of its label.
    const label = Children.toArray(c.props.children).filter((x): x is string | number => typeof x === 'string' || typeof x === 'number').join('');
    // A disabled empty option is the "Choose…" prompt, not a choice.
    if (value === '' && c.props.disabled) { placeholder = label; return; }
    options.push({ value, label, disabled: c.props.disabled });
  });
  return { options, placeholder };
}

export function Select({ label, value, onChange, children, error, required, info, disabled, searchable, placeholder }: SelectProps): ReactElement {
  const { options, placeholder: fromChildren } = optionsOf(children);
  return (
    <>
      <Selector
        label={label}
        value={value || undefined}
        options={options}
        placeholder={placeholder ?? fromChildren ?? 'Choose…'}
        {...(info ? { labelTooltip: info } : { plain: true as const })}
        isRequired={required}
        isDisabled={disabled}
        hasSearch={searchable ?? options.length > 8}
        status={error ? { type: 'error', message: error } : undefined}
        statusVariant="detached"
        width="100%"
        presentation="adaptive"
        onChange={(v) => onChange?.({ target: { value: v ?? '' }, currentTarget: { value: v ?? '' } } as unknown as ChangeEvent<HTMLSelectElement>)}
      />
    </>
  );
}
