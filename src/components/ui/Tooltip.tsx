import type { ReactNode, ReactElement } from 'react';
import { Tooltip as AxTooltip } from '@astryxdesign/core/Tooltip';
import { useTr } from '@/context/LanguageContext';

/** Tooltip (Astryx): names icon-only buttons, explains a control or a disabled control. */
export function Tooltip({ text, children, side = 'top' }: { text: ReactNode; children: ReactNode; side?: 'top' | 'bottom' | 'right'; className?: string; block?: boolean; toggle?: boolean }): ReactElement {
  const tr = useTr();
  return <AxTooltip content={tr(text)} placement={side === 'top' ? 'above' : side === 'bottom' ? 'below' : 'end'}>{children}</AxTooltip>;
}
