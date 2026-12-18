import type { ComponentProps, ReactElement } from 'react';
import { useT } from '@/context/LanguageContext';
import type { Vars } from '@/i18n/translate';
import { TextInput as AxTextInput, type TextInputProps } from '@astryxdesign/core/TextInput';
import { TextArea as AxTextArea, type TextAreaProps } from '@astryxdesign/core/TextArea';
import { MultiSelector as AxMultiSelector, type MultiSelectorProps, type MultiSelectorOptionType } from '@astryxdesign/core/MultiSelector';
import { DateInput as AxDateInput, type DateInputProps } from '@astryxdesign/core/DateInput';
import { DateRangeInput as AxDateRangeInput, type DateRangeInputProps } from '@astryxdesign/core/DateRangeInput';
import { DateTimeInput as AxDateTimeInput, type DateTimeInputProps } from '@astryxdesign/core/DateTimeInput';
import { FileInput as AxFileInput, type FileInputProps } from '@astryxdesign/core/FileInput';
import { RadioList as AxRadioList, RadioListItem as AxRadioListItem, type RadioListProps } from '@astryxdesign/core/RadioList';
import { Switch as AxSwitch, type SwitchProps } from '@astryxdesign/core/Switch';
import { Typeahead as AxTypeahead, type TypeaheadProps, type SearchableItem } from '@astryxdesign/core/Typeahead';

/**
 * Every input in the app, on Astryx. How a field explains itself (agreed 14 Dec 2026, eased the
 * same day: an (i) on every field was too much to look at):
 * - `description`: short help, about 60 characters or less, shown as small text under the label.
 * - `labelTooltip`: long help only, behind an (i) beside the label.
 * - `plain`: the label says it all, or the field is one of many rows with the same meaning
 *   (claim 1, claim 2), so it has no help of its own.
 * One of the three is required, so the choice is always made on purpose. A hidden label is not
 * allowed (it hides the help too). Pages import fields from this file, or from `./Selector`,
 * `./Form` and `./Select`, never from Astryx directly: eslint.config.js refuses the direct imports.
 */
export type Help =
  | { labelTooltip: string; description?: never; plain?: never }
  | { description: string; labelTooltip?: never; plain?: never }
  | { plain: true; labelTooltip?: never; description?: never };

export type Tipped<P> = P extends unknown
  ? Omit<P, 'labelTooltip' | 'description' | 'isLabelHidden'> & Help & { isLabelHidden?: never }
  : never;

/** The props Astryx gets: everything but `plain`, which is only the page's choice of no help. */
export function fieldProps<P extends { plain?: true }>({ plain: _plain, ...rest }: P): Omit<P, 'plain'> {
  return rest;
}

type Translate = (text: string, vars?: Vars) => string;

/** The props of a field that are words for people (never ids or values the API gets). */
const TEXT_PROPS = ['label', 'labelTooltip', 'description', 'placeholder', 'disabledMessage', 'searchPlaceholder', 'selectAllLabel', 'timePlaceholder', 'timeLabel', 'emptyText', 'emptySearchText'] as const;

/** A field's label, help, placeholder and status message in the chosen language (a text with no Spanish stays as it is). */
export function translateField<P extends object>(t: Translate, props: P): P {
  const out: Record<string, unknown> = { ...(props as Record<string, unknown>) };
  for (const k of TEXT_PROPS) {
    const v = out[k];
    if (typeof v === 'string') out[k] = t(v);
  }
  const status = out.status as { message?: unknown } | undefined;
  if (status && typeof status.message === 'string') out.status = { ...status, message: t(status.message) };
  return out as P;
}

/** An option of a selector: its label and description are words for people, its value is not. */
export function translateOption<O>(t: Translate, o: O): O {
  if (typeof o === 'string') {
    const label = t(o);
    return (label === o ? o : { value: o, label }) as O;
  }
  if (o && typeof o === 'object') {
    const r = o as { label?: unknown; description?: unknown };
    const label = typeof r.label === 'string' ? t(r.label) : r.label;
    const description = typeof r.description === 'string' ? t(r.description) : r.description;
    if (label !== r.label || description !== r.description) return { ...o, ...(label !== r.label ? { label } : {}), ...(description !== r.description ? { description } : {}) };
  }
  return o;
}

export function TextInput(props: Tipped<TextInputProps>): ReactElement {
  const t = useT();
  return <AxTextInput {...translateField(t, fieldProps(props))} />;
}

export function TextArea(props: Tipped<TextAreaProps>): ReactElement {
  const t = useT();
  return <AxTextArea {...translateField(t, fieldProps(props))} />;
}

export function MultiSelector<T extends MultiSelectorOptionType>(props: Tipped<MultiSelectorProps<T>>): ReactElement {
  const t = useT();
  const own = translateField(t, fieldProps(props));
  return <AxMultiSelector<T> {...own} options={own.options.map((o) => translateOption(t, o))} />;
}

export function DateInput(props: Tipped<DateInputProps>): ReactElement {
  const t = useT();
  return <AxDateInput {...translateField(t, fieldProps(props))} />;
}

export function DateRangeInput(props: Tipped<DateRangeInputProps>): ReactElement {
  const t = useT();
  const own = translateField(t, fieldProps(props));
  return <AxDateRangeInput {...own} presets={own.presets?.map((p) => ({ ...p, label: t(p.label) }))} />;
}

export function DateTimeInput(props: Tipped<DateTimeInputProps>): ReactElement {
  const t = useT();
  return <AxDateTimeInput {...translateField(t, fieldProps(props))} />;
}

export function FileInput(props: Tipped<FileInputProps>): ReactElement {
  const t = useT();
  return <AxFileInput {...translateField(t, fieldProps(props))} />;
}

export function RadioList(props: Tipped<RadioListProps>): ReactElement {
  const t = useT();
  return <AxRadioList {...translateField(t, fieldProps(props))} />;
}

export function Switch(props: Tipped<SwitchProps>): ReactElement {
  const t = useT();
  return <AxSwitch {...translateField(t, fieldProps(props))} />;
}

export function Typeahead<T extends SearchableItem>(props: Tipped<TypeaheadProps<T>>): ReactElement {
  const t = useT();
  return <AxTypeahead<T> {...translateField(t, fieldProps(props))} />;
}

/** One choice of a RadioList; its words are translated like a field's. */
export function RadioListItem(props: ComponentProps<typeof AxRadioListItem>): ReactElement {
  const t = useT();
  const own: Record<string, unknown> = { ...props };
  for (const k of ['label', 'description', 'disabledMessage'] as const) if (typeof own[k] === 'string') own[k] = t(own[k]);
  return <AxRadioListItem {...(own as unknown as ComponentProps<typeof AxRadioListItem>)} />;
}
