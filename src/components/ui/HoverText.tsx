import type { ReactElement, ReactNode } from 'react';
import { HoverCard } from '@astryxdesign/core/HoverCard';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';

/** Wide enough to read a brief in short lines (client review, 16 Dec 2026). */
const CARD_WIDTH = 360;

/**
 * Shortened text that shows all of itself in a wide box on hover, focus or tap. A very long text
 * stops after 16 lines, so the box never covers the page; opening the item shows the rest.
 */
export function HoverText({ children, full, label, onOpen }: {
  /** The shortened text, or a link holding it. */
  children: ReactNode;
  full: ReactNode;
  /** What the box holds, for a screen reader: "Full brief". */
  label: string;
  /** The box opened: the time to fetch the full text. */
  onOpen?: () => void;
}): ReactElement {
  return (
    <HoverCard label={label} placement="below" alignment="start" hasHoverIndication={false}
      onOpenChange={(open) => { if (open) onOpen?.(); }}
      content={(
        <VStack width={CARD_WIDTH} maxWidth="80vw">
          {typeof full === 'string' ? <Text type="body" maxLines={16} hasTruncateTooltip={false} wordBreak="break-word">{full}</Text> : full}
        </VStack>
      )}>
      {children}
    </HoverCard>
  );
}
