import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { applyPicks, flagParts, optionsOf, TIMING, tokensOf, writingPlan, type SuggestedOption } from './suggestionText';

/**
 * The "Suggested rewrite" card of the validation results, as the "Create post and validation flow"
 * prototype plays it (3 Dec 2026). The order is strict, because each step needs the one before:
 *   checking  the check runs: the text shimmers under a scanning light, no suggestion yet;
 *   marking   the result is back: the flagged words are crossed one after the other;
 *   thinking  "Reading your …", then "Writing suggestions…", over skeleton lines;
 *   writing   each rewrite is typed in word by word, the word choices pop in;
 *   ready     "Use this" on a paragraph, or a word for each flagged phrase and "Apply words".
 * A page opened after the check finished shows "ready" at once. With reduced motion nothing moves.
 * The moving parts are the labelled exception in src/index.css (data-ai-*).
 */

type Phase = 'checking' | 'marking' | 'thinking' | 'writing' | 'ready';

export interface AiSuggestionProps {
  /** "Brief", "Caption" or "Text on the image", and the same in a sentence ("brief"). */
  label: string;
  noun: string;
  version: number;
  /** The checked text, once loaded. */
  text: string | null;
  /** The check, or its suggestion, is still going. */
  checking: boolean;
  outcome: 'PASS' | 'FAIL' | 'NEEDS_REVIEW' | null;
  item: {
    replacement: string;
    alternatives?: SuggestedOption[];
    words?: { text: string; reason: string; options: string[] }[];
  } | null;
  canUse: boolean;
  /** Why "Use this" cannot be used, as a tooltip. */
  useBlockedTip?: string;
  /** Shown beside the title, such as "Simulated suggestion". */
  badge?: ReactNode;
  /** The chosen text, and what was done ("Paragraph 2", "2 words replaced"). */
  onUse: (text: string, what: string) => void;
  /** The suggestion picked on this page, not saved yet; validating saves it as a new version. */
  chosen?: { text: string; what: string } | null;
  /** Takes the choice back. */
  onClear?: () => void;
  /** The page's Validate button for the chosen text. */
  validate?: ReactNode;
}

const stillMotion = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function AiSuggestion(props: AiSuggestionProps): ReactElement | null {
  const { label, noun, version, text, checking, outcome, item, canUse, useBlockedTip, badge, onUse, chosen, onClear, validate } = props;
  const narrow = useMediaQuery('(max-width: 900px)');
  const [phase, setPhase] = useState<Phase>(checking ? 'checking' : 'ready');
  const [step, setStep] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [picks, setPicks] = useState<Record<string, string>>({});

  const words = item?.words ?? [];
  const options = item ? optionsOf(item) : [];
  const plan = writingPlan(options);
  const flagged = text ? flagParts(text, words.map((w) => w.text)).filter((p) => p.flag).length : 0;

  // The check starts again (Validate again), or its result lands.
  const wasChecking = useRef(checking);
  useEffect(() => {
    if (checking && !wasChecking.current) setPhase('checking');
    if (!checking && wasChecking.current) {
      setPhase(stillMotion() || !item ? 'ready' : flagged ? 'marking' : 'thinking');
    }
    wasChecking.current = checking;
  }, [checking, item, flagged]);

  // Each phase moves on by itself, on the prototype's timings.
  useEffect(() => {
    setStep(0);
    setElapsed(0);
    const timers: number[] = [];
    const at = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms));
    if (phase === 'checking') TIMING.checkSteps.forEach((ms, i) => at(ms, () => setStep(i + 1)));
    if (phase === 'marking') at(flagged * TIMING.markEach + TIMING.markTail, () => setPhase('thinking'));
    if (phase === 'thinking') {
      at(TIMING.thinkWriting, () => setStep(1));
      at(TIMING.thinkDone, () => setPhase('writing'));
    }
    let tick: number | undefined;
    if (phase === 'writing') tick = window.setInterval(() => setElapsed((e) => e + TIMING.perWord), TIMING.perWord);
    return () => { timers.forEach((t) => window.clearTimeout(t)); if (tick) window.clearInterval(tick); };
  }, [phase, flagged]);
  useEffect(() => { if (phase === 'writing' && elapsed >= plan.done) setPhase('ready'); }, [phase, elapsed, plan.done]);

  // A passed field: its text, and that it passed.
  if (!checking && !item) {
    if (outcome !== 'PASS') return null;
    return (
      <Card>
        <HStack gap={3} vAlign="center">
          <Icon name="check" size={20} color="success" />
          <StackItem size="fill"><Heading level={3}>{label} passed</Heading></StackItem>
          <Badge variant="done">Passed</Badge>
        </HStack>
        <YourText noun={noun} version={version}>{text != null && <OneLine>{text}</OneLine>}</YourText>
      </Card>
    );
  }

  const busy = phase === 'thinking' || phase === 'writing';
  const status: ReactNode = phase === 'checking'
    ? live([`Reading your ${noun}…`, 'Checking against the study facts…', 'Checking the policy rules…'][step])
    : phase === 'marking' ? live('Marking the words to fix…')
      : phase === 'thinking' ? live(step ? 'Writing suggestions…' : `Reading your ${noun}…`)
        : phase === 'writing' ? live('Writing suggestions…')
          : <Text type="body" color="secondary">{options.length} {options.length === 1 ? 'option' : 'options'}</Text>;

  const original = text == null ? null : phase === 'checking'
    ? <span data-ai-scan-text="">{text}</span>
    : flagParts(text, words.map((w) => w.text)).map((p, i) => {
      if (!p.flag) return <span key={i}>{p.text}</span>;
      const index = words.findIndex((w) => w.text === p.flag);
      const pick = picks[p.flag];
      return (
        <span key={i}>
          <span data-ai-flag={phase === 'marking' ? 'marking' : ''} data-ai-flag-index={index}>{p.text}</span>
          {pick && <span data-ai-swap="">{pick}</span>}
        </span>
      );
    });

  const picked = Object.keys(picks).length;
  const togglePick = (bad: string, opt: string) => setPicks((p) => {
    const next = { ...p };
    if (next[bad] === opt) delete next[bad]; else next[bad] = opt;
    return next;
  });

  const paragraphs = (
    <VStack gap={0}>
      <HStack gap={3} vAlign="center" justify="between">
        <Text type="body" weight="semibold">Suggested paragraphs</Text>
        <Text type="supporting" color="secondary">Use one as it is</Text>
      </HStack>
      {options.map((o, i) => (
        <VStack key={i} gap={0}>
          <Divider />
          <HStack gap={3} vAlign="center" paddingBlock={3} minHeight={61}>
            {phase === 'thinking' && <VStack width={`${[92, 78, 86][i] ?? 80}%`} height={12} data-ai-sk="" aria-hidden="true">{null}</VStack>}
            {phase === 'writing' && <Typed option={o} upTo={elapsed - plan.rowStarts[i]} />}
            {phase === 'ready' && (
              <>
                <StackItem size="fill"><OneLine>{changedParts(o)}</OneLine></StackItem>
                <StackItem size="static">
                  {chosen?.text === o.text
                    ? <Button size="sm" active onClick={onClear}>Chosen</Button>
                    : <Button size="sm" disabled={!canUse} tip={canUse ? undefined : useBlockedTip} onClick={() => onUse(o.text, `Paragraph ${i + 1}`)}>Use this</Button>}
                </StackItem>
              </>
            )}
          </HStack>
        </VStack>
      ))}
    </VStack>
  );

  const chipsShown = phase === 'writing' ? Math.floor((elapsed - TIMING.chipsStart) / TIMING.chipEach) + 1 : 0;
  const wordChoices = words.length > 0 && (
    <VStack gap={0}>
      <HStack gap={3} vAlign="center" justify="between">
        <Text type="body" weight="semibold">Suggested words</Text>
        <Text type="supporting" color="secondary">Or pick one for each</Text>
      </HStack>
      {words.map((w, gi) => (
        <VStack key={w.text} gap={0}>
          <Divider />
          <VStack gap={2} paddingBlock={3}>
            <VStack gap={0}>
              <Text type="body"><span data-ai-flag="">{w.text}</span></Text>
              {phase !== 'thinking' && <Text type="supporting" color="secondary">{w.reason}</Text>}
            </VStack>
            <HStack gap={2} wrap="wrap" vAlign="center">
              {phase === 'thinking' && [96, 120, 84].map((width, i) => <VStack key={i} width={width} height={32} data-ai-sk="chip" aria-hidden="true">{null}</VStack>)}
              {phase === 'writing' && w.options.map((opt, oi) => gi * 3 + oi < chipsShown && (
                <span key={opt} data-ai-pop=""><Button size="sm" data-ai-chip="" disabled>{opt}</Button></span>
              ))}
              {phase === 'ready' && w.options.map((opt) => (
                <Button key={opt} size="sm" data-ai-chip="" active={picks[w.text] === opt} disabled={!canUse}
                  onClick={() => togglePick(w.text, opt)}>{opt}</Button>
              ))}
            </HStack>
          </VStack>
        </VStack>
      ))}
      <Divider />
      <HStack gap={3} vAlign="center" justify="between" paddingBlockStart={3}>
        <Text type="supporting" color="secondary">{phase === 'ready' ? `${picked} of ${words.length} picked` : ''}</Text>
        <Button size="sm" disabled={phase !== 'ready' || !canUse || picked < words.length}
          onClick={() => text != null && onUse(applyPicks(text, picks), `${picked} word${picked > 1 ? 's' : ''} replaced`)}>
          Apply words
        </Button>
      </HStack>
    </VStack>
  );

  return (
    <Card data-tour="ai-suggestion">
      <HStack gap={3} vAlign="center" justify="between" wrap="wrap">
        <HStack gap={2} vAlign="center">
          <span data-ai-spark={busy ? 'busy' : ''}><Icon name="spark" size={20} color="accent" /></span>
          <Heading level={3}>Suggested rewrite</Heading>
          {badge}
        </HStack>
        {status}
      </HStack>
      <VisuallyHidden><span role="status" aria-live="polite">{phase === 'ready' ? `${options.length} suggested ${options.length === 1 ? 'paragraph' : 'paragraphs'} ready` : phase === 'checking' ? `Checking the ${noun}` : 'Writing suggestions'}</span></VisuallyHidden>

      <YourText noun={noun} version={version} scanning={phase === 'checking'}
        badge={phase === 'checking' ? live('Checking…', 'supporting') : words.length > 0 ? <Badge variant="blocked">{words.length} to fix</Badge> : undefined}>
        {original != null && <OneLine>{original}</OneLine>}
      </YourText>

      {chosen && phase === 'ready' && (
        <AxCard variant="muted" padding={4} data-ai-chosen="">
          <VStack gap={3}>
            <HStack gap={2} vAlign="center">
              <Icon name="check" size={20} color="success" />
              <StackItem size="fill"><Text type="body" weight="semibold">Chosen: {chosen.what}</Text></StackItem>
            </HStack>
            <OneLine>{chosen.text}</OneLine>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <StackItem size="fill"><Text type="supporting" color="secondary">Not saved yet. Validating saves it as a new version and checks it.</Text></StackItem>
              <Button variant="secondary" size="sm" onClick={onClear}>Remove choice</Button>
              {validate}
            </HStack>
          </VStack>
        </AxCard>
      )}

      {phase === 'checking' || phase === 'marking'
        ? (
          <HStack gap={3} vAlign="center" padding={4} data-ai-wait="">
            <Icon name="spark" size={20} color="secondary" />
            <Text type="body" color="secondary">Suggested paragraphs and words are written after the check finishes.</Text>
          </HStack>
        )
        : wordChoices && !narrow
          ? (
            <HStack gap={6} vAlign="start">
              <StackItem size="fill">{paragraphs}</StackItem>
              <Divider orientation="vertical" />
              <StackItem size="static"><VStack width={360}>{wordChoices}</VStack></StackItem>
            </HStack>
          )
          : <VStack gap={6}>{paragraphs}{wordChoices}</VStack>}
    </Card>
  );
}

/** Words that are still happening, in the shimmering italic line. */
function live(words: string, type: 'body' | 'supporting' = 'body'): ReactElement {
  return <Text type={type}><span className="live-text">{words}</span></Text>;
}

/** "Your brief": the checked text in a soft box, scanned by a light while it is checked. */
function YourText({ noun, version, scanning, badge, children }: {
  noun: string; version: number; scanning?: boolean; badge?: ReactNode; children?: ReactNode;
}): ReactElement {
  return (
    <AxCard variant="muted" padding={4} data-ai-scan={scanning ? '' : undefined}>
      <VStack gap={2}>
        <HStack gap={3} vAlign="center" justify="between">
          <HStack gap={2} vAlign="center">
            <Text type="body" weight="semibold">Your {noun}</Text>
            <Text type="supporting" color="secondary">Version {version}</Text>
          </HStack>
          {badge}
        </HStack>
        {children}
      </VStack>
    </AxCard>
  );
}

/** A paragraph kept to one line with an ellipsis; "Read more" opens it, only when it is cut off. */
function OneLine({ children }: { children: ReactNode }): ReactElement {
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const measure = () => setCut(el.scrollWidth > el.clientWidth + 1);
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [open, children]);
  return (
    <HStack gap={1} vAlign={open ? 'end' : 'center'} wrap={open ? 'wrap' : undefined} width="100%">
      <StackItem size="fill"><Text type="large"><span ref={ref} data-ai-line={open ? 'open' : ''}>{children}</span></Text></StackItem>
      {(cut || open) && (
        <StackItem size="static">
          <Button variant="link" size="sm" data-ai-more="" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? 'Show less' : 'Read more'}</Button>
        </StackItem>
      )}
    </HStack>
  );
}

/** A rewrite with the parts it changed tinted green. */
function changedParts(o: SuggestedOption): ReactNode {
  if (!o.changed.length) return o.text;
  return flagParts(o.text, o.changed).map((p, i) => (p.flag ? <span key={i} data-ai-chg="">{p.text}</span> : <span key={i}>{p.text}</span>));
}

/** A rewrite being typed: the words up to now, then a blinking caret. */
function Typed({ option, upTo }: { option: SuggestedOption; upTo: number }): ReactElement | null {
  if (upTo < 0) return null;
  const tokens = tokensOf(option);
  const shown = Math.min(tokens.length, Math.floor(upTo / TIMING.perWord) + 1);
  const typing = upTo < tokens.length * TIMING.perWord + TIMING.betweenRows - 60;
  return (
    <StackItem size="fill">
      <Text type="large" aria-hidden="true">
        <span data-ai-line="">
          {tokens.slice(0, shown).map((t, i) => <span key={i} data-ai-tok="" data-ai-chg={t.changed ? '' : undefined}>{t.word}</span>)}
          {typing && <span data-ai-caret="" />}
        </span>
      </Text>
    </StackItem>
  );
}
