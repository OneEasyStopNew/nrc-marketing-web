import type { ReactElement } from 'react';
import { Seg } from '@/components/ui/Misc';

/** How a list of rules is shown: cards two in a row, or short rows (client review, 16 Dec 2026: option 13B). */
export const LOOKS = ['grid', 'list'] as const;
export type Look = (typeof LOOKS)[number];

/** Whether a post can pass while this rule fails, in plain words (it was a purple "Mandatory"). */
export const mustPassWord = (mandatory: boolean): string => (mandatory ? 'Must pass' : 'Optional');

export function LookSwitch({ look, onChange }: { look: Look; onChange: (v: Look) => void }): ReactElement {
  return <Seg<Look> label="Show the rules as" value={look} onChange={onChange} options={[{ id: 'grid', label: 'Grid', icon: 'columns' }, { id: 'list', label: 'List', icon: 'menu' }]} />;
}
