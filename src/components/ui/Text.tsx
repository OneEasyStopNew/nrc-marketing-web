import { Children, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { Heading, Text as AxText } from '@astryxdesign/core/Text';

export { Heading };

/** A money amount inside a sentence: "$17.36", "$0.30", "€1,200.50". */
const MONEY = /([$€£₹]\d[\d,]*(?:\.\d+)?)/;
const ONLY_MONEY = /^\s*[$€£₹]\d[\d,]*(?:\.\d+)?\s*$/;

/**
 * Money stands out from the words around it (Praneeth, 14 Dec 2026): every amount inside a line of
 * text is drawn a step bolder than the sentence, so it is seen at a glance. An amount standing alone
 * (a card's big figure, a table cell) keeps the weight its place gives it. In grey (secondary) text
 * the amount also takes the full text colour, the way bold words stand out in a paragraph.
 */
export function withMoney(children: ReactNode, strong = false): ReactNode {
  const parts = Children.toArray(children);
  const sentence = parts.length > 1;
  return parts.map((part, i) => {
    if (typeof part !== 'string' || !MONEY.test(part) || (!sentence && ONLY_MONEY.test(part))) return part;
    return part.split(MONEY).map((piece, j) => (j % 2
      ? <AxText key={`${i}-${j}`} type="inherit" color={strong ? 'primary' : 'inherit'} weight="semibold" data-money="">{piece}</AxText>
      : piece));
  });
}

/** The Astryx Text, with money amounts in its words drawn bolder. Use this one everywhere. */
export function Text({ children, ...props }: ComponentProps<typeof AxText>): ReactElement {
  const bold = props.weight === 'semibold' || props.weight === 'bold';
  return <AxText {...props}>{bold ? children : withMoney(children, props.color === 'secondary')}</AxText>;
}
