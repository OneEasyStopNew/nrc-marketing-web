import { useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@/components/ui/Text';
import { Link } from '@astryxdesign/core/Link';
import { useT } from '@/context/LanguageContext';

/**
 * The one "Read more" of the app (Praneeth, 16 Dec 2026, option 1B): a blue link in the sentence itself, at the
 * text's own size, with no arrow; the underline shows only on hover. Never a button.
 * Used by ReadMore, the toasts and the suggestion cards, so it looks the same everywhere.
 */
export function MoreLink({ open, onToggle, less = 'Read less' }: { open: boolean; onToggle: () => void; less?: string }): ReactElement {
  const t = useT();
  return (
    <Link type="supporting" aria-expanded={open} onClick={(e) => { e.stopPropagation(); onToggle(); }}>{t(open ? less : 'Read more')}</Link>
  );
}

/**
 * Text kept to a fixed number of lines with "…" (agreed 14 Dec 2026), so every row of a table and
 * every card of a kind keeps the same height whatever the text. A small "Read more" sits on the
 * same line, right after the text, at the text's own size; it opens the whole text, and
 * "Read less" closes it. The link shows only when the text is really cut off.
 */
export function ReadMore({ children, lines = 1, type = 'body', color }: {
  children: ReactNode;
  /** How many lines show before the "…". */
  lines?: number;
  type?: 'body' | 'supporting' | 'large';
  color?: 'primary' | 'secondary';
}): ReactElement {
  const ref = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return undefined;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [open, children, lines]);
  const link = (cut || open) && <MoreLink open={open} onToggle={() => setOpen((o) => !o)} />;
  const text = <Text ref={ref} type={type} color={color} maxLines={open ? 0 : lines} hasTruncateTooltip={false} wordBreak="break-word">{children}{open && <> {link}</>}</Text>;
  // One line: the link right after the "…". Several lines: the link under the last line. Open: right after the last word.
  return lines === 1 && !open ? (
    <HStack gap={1} vAlign="center" width="100%">
      <StackItem size="fill">{text}</StackItem>
      {link && <StackItem size="static">{link}</StackItem>}
    </HStack>
  ) : (
    <VStack gap={0.5} hAlign="start" width="100%">{text}{!open && link}</VStack>
  );
}
