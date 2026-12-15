import type { ReactElement } from 'react';
import { TextInput as AxTextInput, type TextInputProps } from '@astryxdesign/core/TextInput';
import { TextArea as AxTextArea, type TextAreaProps } from '@astryxdesign/core/TextArea';
import { MultiSelector as AxMultiSelector, type MultiSelectorProps, type MultiSelectorOptionType } from '@astryxdesign/core/MultiSelector';
import { DateInput as AxDateInput, type DateInputProps } from '@astryxdesign/core/DateInput';
import { DateRangeInput as AxDateRangeInput, type DateRangeInputProps } from '@astryxdesign/core/DateRangeInput';
import { DateTimeInput as AxDateTimeInput, type DateTimeInputProps } from '@astryxdesign/core/DateTimeInput';
import { FileInput as AxFileInput, type FileInputProps } from '@astryxdesign/core/FileInput';
import { RadioList as AxRadioList, type RadioListProps } from '@astryxdesign/core/RadioList';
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

export function TextInput(props: Tipped<TextInputProps>): ReactElement {
  return <AxTextInput {...fieldProps(props)} />;
}

export function TextArea(props: Tipped<TextAreaProps>): ReactElement {
  return <AxTextArea {...fieldProps(props)} />;
}

export function MultiSelector<T extends MultiSelectorOptionType>(props: Tipped<MultiSelectorProps<T>>): ReactElement {
  return <AxMultiSelector<T> {...fieldProps(props)} />;
}

export function DateInput(props: Tipped<DateInputProps>): ReactElement {
  return <AxDateInput {...fieldProps(props)} />;
}

export function DateRangeInput(props: Tipped<DateRangeInputProps>): ReactElement {
  return <AxDateRangeInput {...fieldProps(props)} />;
}

export function DateTimeInput(props: Tipped<DateTimeInputProps>): ReactElement {
  return <AxDateTimeInput {...fieldProps(props)} />;
}

export function FileInput(props: Tipped<FileInputProps>): ReactElement {
  return <AxFileInput {...fieldProps(props)} />;
}

export function RadioList(props: Tipped<RadioListProps>): ReactElement {
  return <AxRadioList {...fieldProps(props)} />;
}

export function Switch(props: Tipped<SwitchProps>): ReactElement {
  return <AxSwitch {...fieldProps(props)} />;
}

export function Typeahead<T extends SearchableItem>(props: Tipped<TypeaheadProps<T>>): ReactElement {
  return <AxTypeahead<T> {...fieldProps(props)} />;
}

export { RadioListItem } from '@astryxdesign/core/RadioList';
