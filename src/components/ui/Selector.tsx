import type { ComponentProps, ReactElement } from 'react';
import { Selector as AxSelector } from '@astryxdesign/core/Selector';
import { useT } from '@/context/LanguageContext';
import { fieldProps, translateField, translateOption, type Tipped } from './fields';
import { PlatformLogo, platformOf } from './PlatformLogo';

type AxProps = ComponentProps<typeof AxSelector>;
type Props = Tipped<AxProps>;
type Option = NonNullable<AxProps['options']>[number];

/** An option named after a network ("Facebook", "Facebook · Feed image") gets the network's own logo. */
function withLogo(o: Option): Option {
  if (typeof o === 'string') {
    const p = platformOf(o);
    return p ? { value: o, label: o, icon: <PlatformLogo platform={p} size={16} decorative /> } : o;
  }
  if (!('value' in o) || o.icon) return o;
  const p = platformOf(o.label ?? o.value);
  return p ? { ...o, icon: <PlatformLogo platform={p} size={16} decorative /> } : o;
}

/**
 * Astryx Selector for the whole app (3 Dec 2026):
 * - The list always opens below the field. Astryx's default lays the chosen option over the
 *   field, so the list covered it, and after picking a lower option it reopened above it.
 *   A page can still pass another `placement`.
 * - Short help sits under the label and only long help is a tooltip (14 Dec 2026, see ./fields).
 * - An option that names a social network shows that network's logo before its name.
 */
export function Selector({ options, ...props }: Props): ReactElement {
  const t = useT();
  // Option labels are text for people (their values are what the API gets), so they are translated.
  const named = options?.map<Option>((o) => withLogo(translateOption(t, o)));
  return <AxSelector placement="below" {...(translateField(t, fieldProps(props)) as AxProps)} options={named} />;
}
