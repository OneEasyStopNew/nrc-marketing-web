import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type RefObject } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link as AxLink } from '@astryxdesign/core/Link';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';
import type { Severity } from '@/api/validations';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useT } from '@/context/LanguageContext';
import { applyFix, rangeAt, type Flag } from './flagged';

/**
 * The words the last check flagged, marked inside the brief, caption or words
 * box itself (NRC-22), and fixed in place ("Fix in place A", 3 Dec 2026): a
 * click on a marked word opens a small pop-up under it with "Use suggestion"
 * and "Why?". Under the box, a count and "Use all suggestions".
 *
 * A text box cannot style single words, so the marks are a see-through copy of
 * the text laid exactly over the box: same font, spacing, line breaks and
 * scroll, with the text itself invisible and only the marks drawn. That copy
 * takes no clicks; a click lands in the box, and the caret's place says which
 * word was clicked. The pop-up hangs from an invisible anchor laid over that
 * word, outside the copy, so it can be clicked and read. The look lives in
 * src/index.css ([data-flag-layer]), a documented exception: Astryx has no way
 * to mark words inside a text box.
 */

export interface FlagRange {
  start: number;
  end: number;
  severity: Severity;
  /** The finding behind the mark; without it the mark only shows, and a click does nothing. */
  flag?: Flag;
}

/** Text box properties that decide where each character lands. */
const COPIED = [
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'wordSpacing',
  'textIndent', 'textTransform', 'tabSize', 'direction', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
] as const;

export function TextFlags({ target, text, ranges, onUse, onUseAll }: {
  /** The text box to mark. */
  target: RefObject<HTMLTextAreaElement | null>;
  /** What the box holds now. */
  text: string;
  /** The flagged places in `text`, in order and not overlapping (UTF-16 units). */
  ranges: FlagRange[];
  /** Puts one finding's exact replacement words in the box. Without it, marks only show. */
  onUse?: (flag: Flag) => void;
  /** Puts every suggestion with exact words in the box at once. */
  onUseAll?: () => void;
}): ReactElement | null {
  const t = useT();
  const layer = useRef<HTMLDivElement>(null);
  const marks = useRef<(HTMLElement | null)[]>([]);
  const [box, setBox] = useState<CSSProperties | null>(null);
  /** The mark whose pop-up is open, and where it sits over the box. */
  const [open, setOpen] = useState<{ index: number; at: CSSProperties } | null>(null);
  const [why, setWhy] = useState(false);
  const fixing = !!onUse;

  // Lay the copy exactly over the text area of the box, and keep it there when the box moves, grows or scrolls.
  useLayoutEffect(() => {
    const ta = target.current;
    const host = layer.current?.parentElement;
    if (!ta || !host || !ranges.length) return;
    const place = () => {
      const box = ta.getBoundingClientRect();
      const h = host.getBoundingClientRect();
      const cs = getComputedStyle(ta);
      const style: CSSProperties = {
        top: box.top - h.top + parseFloat(cs.borderTopWidth),
        left: box.left - h.left + parseFloat(cs.borderLeftWidth),
        width: ta.clientWidth,
        height: ta.clientHeight,
      };
      for (const p of COPIED) (style as Record<string, string>)[p] = cs[p];
      setBox(style);
      if (layer.current) layer.current.scrollTop = ta.scrollTop;
    };
    place();
    const follow = () => { if (layer.current) layer.current.scrollTop = ta.scrollTop; };
    const seen = new ResizeObserver(place);
    seen.observe(ta);
    seen.observe(host);
    ta.addEventListener('scroll', follow);
    window.addEventListener('resize', place);
    return () => { seen.disconnect(); ta.removeEventListener('scroll', follow); window.removeEventListener('resize', place); };
  }, [target, ranges.length, text]);

  // A click in the box on a marked word opens its pop-up; a click anywhere else in the box closes it.
  useEffect(() => {
    const ta = target.current;
    if (!ta || !fixing) return;
    const onClick = () => {
      if (ta.selectionStart !== ta.selectionEnd) return;
      const hit = rangeAt(ranges, ta.selectionStart);
      const index = hit ? ranges.indexOf(hit) : -1;
      const mark = marks.current[index];
      const host = layer.current?.parentElement;
      if (!hit?.flag || !mark || !host) { setOpen(null); return; }
      const m = mark.getBoundingClientRect();
      const h = host.getBoundingClientRect();
      setWhy(false);
      setOpen({ index, at: { top: m.top - h.top, left: m.left - h.left, width: m.width, height: m.height } });
    };
    ta.addEventListener('click', onClick);
    return () => ta.removeEventListener('click', onClick);
  }, [target, ranges, fixing]);

  // Typing that moves or removes the words closes the pop-up instead of leaving it on the wrong place.
  const openRange = open ? ranges[open.index] : undefined;
  const openKey = openRange?.flag?.key;
  const [openFor, setOpenFor] = useState(text);
  if (openFor !== text) { setOpenFor(text); setOpen(null); }

  if (!ranges.length) return null;
  const parts: ReactElement[] = [];
  let at = 0;
  ranges.forEach((r, i) => {
    if (r.start > at) parts.push(<span key={`t${i}`}>{text.slice(at, r.start)}</span>);
    parts.push(
      <mark key={`m${i}`} ref={(el) => { marks.current[i] = el; }}
        data-tone={r.severity === 'minor' ? 'warn' : 'block'} data-active={open?.index === i ? '' : undefined}>
        {text.slice(r.start, r.end)}
      </mark>,
    );
    at = r.end;
  });
  // The zero-width space keeps a trailing line break taking its line, as it does in the box.
  parts.push(<span key="end">{text.slice(at)}{'​'}</span>);

  const usable = ranges.filter((r) => r.flag && applyFix(text, r.flag) != null).length;
  /** Back to the box, with the caret after the words the pop-up was about. */
  const close = (caret?: number) => {
    setOpen(null);
    const ta = target.current;
    if (!ta) return;
    ta.focus();
    if (caret != null) ta.setSelectionRange(caret, caret);
  };

  const flag = openRange?.flag;
  const finding = flag?.finding;
  const canUse = !!flag && applyFix(text, flag) != null;
  const popover = open && flag && finding && openRange ? (
    <div style={{ position: 'absolute', ...open.at }}>
      <Popover key={openKey} isOpen width={260} placement="below" alignment="end" label={t('Fix “{text}”', { text: text.slice(openRange.start, openRange.end) })}
        onOpenChange={(o) => { if (!o) close(openRange.end); }}
        content={(
          <VStack gap={2}>
            <HStack gap={2} vAlign="center">
              {canUse && (
                <Button variant="primary" size="sm" onClick={() => { onUse?.(flag); close(); }}>Use suggestion</Button>
              )}
              {canUse && (
                <Button variant="ghost" size="sm" aria-expanded={why} onClick={() => setWhy((w) => !w)}>Why?</Button>
              )}
            </HStack>
            {(why || !canUse) && (
              <VStack gap={1}>
                <Text type="supporting">{finding.explanation}</Text>
                {finding.replacement_text != null && (
                  <Text type="supporting" color="secondary">{t('Changes it to')} <span className="diff-ins">{finding.replacement_text}</span>.</Text>
                )}
                {finding.replacement_text == null && finding.suggested_correction && (
                  <Text type="supporting" color="secondary">{t('Suggested: {text}', { text: finding.suggested_correction })}</Text>
                )}
                {finding.replacement_text == null && (
                  <Text type="supporting" color="secondary">{t('There are no exact words to put in. Rewrite this part yourself.')}</Text>
                )}
              </VStack>
            )}
          </VStack>
        )}>
        {(trigger) => (
          <span ref={trigger.ref} role="button" aria-haspopup={trigger['aria-haspopup']} aria-expanded={trigger['aria-expanded']}
            aria-controls={trigger['aria-controls']} style={{ display: 'block', width: open.at.width, height: open.at.height }} />
        )}
      </Popover>
    </div>
  ) : null;

  return (
    <>
      <div ref={layer} data-flag-layer="" aria-hidden="true" style={box ?? { visibility: 'hidden' }}>{parts}</div>
      {popover}
      {fixing && (
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Badge variant="blocked">{t('{n} to fix', { n: ranges.length })}</Badge>
          <Text type="supporting" color="secondary">{t('Click a marked word to fix it.')}</Text>
          {onUseAll && usable > 1 && <AxLink size="sm" onClick={onUseAll}>{t('Use all suggestions')}</AxLink>}
        </HStack>
      )}
    </>
  );
}
