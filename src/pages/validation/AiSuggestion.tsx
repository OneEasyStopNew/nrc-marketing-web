import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { useT } from '@/context/LanguageContext';
import { plainTx, type Tx } from '@/pages/create/tx';
import { flagParts, optionsOf, TIMING, tokensOf, writingPlan, type SuggestedOption, type SuggestionScope } from './suggestionText';

/**
 * The "Suggested rewrite" card of the validation results, as the "Create post and validation flow"
 * prototype plays it (3 Dec 2026). The order is strict, because each step needs the one before:
 *   checking  the check runs: the text shimmers under a scanning light, no suggestion yet;
 *   thinking  "Reading your …", then "Writing suggestions…", over skeleton lines;
 *   writing   each rewrite is typed in word by word;
 *   ready     "Use this" on a rewrite.
 * A page opened after the check finished shows "ready" at once. With reduced motion nothing moves.
 * The moving parts are the labelled exception in src/index.css (data-ai-*).
 *
 * The rewrites are the backend's suggestions for the field (API main, Firoz 4 Dec 2026): up to
 * three, each a full replacement of the field, scoped WHOLE_FIELD or FLAGGED_PART. There are no
 * word-by-word choices: the earlier "Suggested words" proposal is not in the contract.
 */

type Phase = 'checking' | 'thinking' | 'writing' | 'ready';

/** One suggestion for the field, as the backend sends it. */
export interface SuggestionItem {
  replacement: string;
  scope: SuggestionScope;
  rationale?: string;
}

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
  /** The field's suggestions; empty when there are none. */
  items: SuggestionItem[];
  canUse: boolean;
  /** Why "Use this" cannot be used, as a tooltip. */
  useBlockedTip?: string;
  /** Shown beside the title, such as "Simulated suggestion". */
  badge?: ReactNode;
  /** The chosen text, and what was done ("Suggestion 2"). */
  onUse: (text: string, what: string) => void;
  /** The suggestion picked on this page, not saved yet; validating saves it as a new version. */
  chosen?: { text: string; what: string } | null;
  /** Takes the choice back. */
  onClear?: () => void;
  /** The page's Validate button for the chosen text. */
  validate?: ReactNode;
}

/** What a suggestion replaces, in a sentence about the field ("brief"). */
const scopeWords = (scope: SuggestionScope, noun: string, t: Tx = plainTx): string =>
  scope === 'WHOLE_FIELD' ? t('Rewrites the whole {noun}', { noun: t(noun) }) : t('Changes only the flagged parts');

const stillMotion = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function AiSuggestion(props: AiSuggestionProps): ReactElement | null {
  const { label, noun, version, text, checking, outcome, items, canUse, useBlockedTip, badge, onUse, chosen, onClear, validate } = props;
  const t = useT();
  const [phase, setPhase] = useState<Phase>(checking ? 'checking' : 'ready');
  const [step, setStep] = useState(0);
  const [elapsed, setElapsed] = useState(0);

  const shown = items.slice(0, 3);
  const options = optionsOf(shown);
  const plan = writingPlan(options);
  const hasItems = shown.length > 0;

  // The check starts again (Validate again), or its result lands.
  const wasChecking = useRef(checking);
  useEffect(() => {
    if (checking && !wasChecking.current) setPhase('checking');
    if (!checking && wasChecking.current) setPhase(stillMotion() || !hasItems ? 'ready' : 'thinking');
    wasChecking.current = checking;
  }, [checking, hasItems]);

  // A new phase starts its steps from the beginning.
  const [stepsOf, setStepsOf] = useState(phase);
  if (stepsOf !== phase) { setStepsOf(phase); setStep(0); setElapsed(0); }
  // Each phase moves on by itself, on the prototype's timings.
  useEffect(() => {
    const timers: number[] = [];
    const at = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms));
    if (phase === 'checking') TIMING.checkSteps.forEach((ms, i) => at(ms, () => setStep(i + 1)));
    if (phase === 'thinking') {
      at(TIMING.thinkWriting, () => setStep(1));
      at(TIMING.thinkDone, () => setPhase('writing'));
    }
    let tick: number | undefined;
    if (phase === 'writing') tick = window.setInterval(() => setElapsed((e) => e + TIMING.perWord), TIMING.perWord);
    return () => { timers.forEach((t) => window.clearTimeout(t)); if (tick) window.clearInterval(tick); };
  }, [phase]);
  if (phase === 'writing' && elapsed >= plan.done) setPhase('ready');

  // A passed field: its text, and that it passed.
  if (!checking && !hasItems) {
    if (outcome !== 'PASS') return null;
    return (
      <Card>
        <HStack gap={3} vAlign="center">
          <Icon name="check" size={20} color="success" />
          <StackItem size="fill"><Heading level={3}>{t('{label} passed', { label: t(label) })}</Heading></StackItem>
          <Badge variant="done">Passed</Badge>
        </HStack>
        <YourText noun={noun} version={version}>{text != null && <OneLine>{text}</OneLine>}</YourText>
      </Card>
    );
  }

  const busy = phase === 'thinking' || phase === 'writing';
  const status: ReactNode = phase === 'checking'
    ? live([t('Reading your {noun}…', { noun: t(noun) }), t('Checking against the study facts…'), t('Checking the policy rules…')][step])
    : phase === 'thinking' ? live(step ? t('Writing suggestions…') : t('Reading your {noun}…', { noun: t(noun) }))
      : phase === 'writing' ? live(t('Writing suggestions…'))
        : <Text type="body" color="secondary">{t(options.length === 1 ? '{n} option' : '{n} options', { n: options.length })}</Text>;

  const original = text == null ? null : phase === 'checking' ? <span data-ai-scan-text="">{text}</span> : text;

  return (
    <Card data-tour="ai-suggestion">
      <HStack gap={3} vAlign="center" justify="between" wrap="wrap">
        <HStack gap={2} vAlign="center">
          <span data-ai-spark={busy ? 'busy' : ''}><Icon name="spark" size={20} color="accent" /></span>
          <Heading level={3}>{t('Suggested rewrite')}</Heading>
          {badge}
        </HStack>
        {status}
      </HStack>
      <VisuallyHidden><span role="status" aria-live="polite">{phase === 'ready' ? t(options.length === 1 ? '{n} suggested rewrite ready' : '{n} suggested rewrites ready', { n: options.length }) : phase === 'checking' ? t('Checking {what}', { what: t(`the ${noun}`) }) : t('Writing suggestions')}</span></VisuallyHidden>

      <YourText noun={noun} version={version} scanning={phase === 'checking'}
        badge={phase === 'checking' ? live(t('Checking…'), 'supporting') : undefined}>
        {original != null && <OneLine>{original}</OneLine>}
      </YourText>

      {chosen && phase === 'ready' && (
        <AxCard variant="muted" padding={4} data-ai-chosen="">
          <VStack gap={3}>
            <HStack gap={2} vAlign="center">
              <Icon name="check" size={20} color="success" />
              <StackItem size="fill"><Text type="body" weight="semibold">{t('Chosen: {what}', { what: t(chosen.what) })}</Text></StackItem>
            </HStack>
            <OneLine>{chosen.text}</OneLine>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <StackItem size="fill"><Text type="supporting" color="secondary">{t('Not saved yet. Validating saves it as a new version and checks it.')}</Text></StackItem>
              <Button variant="secondary" size="sm" onClick={onClear}>Remove choice</Button>
              {validate}
            </HStack>
          </VStack>
        </AxCard>
      )}

      {phase === 'checking'
        ? (
          <HStack gap={3} vAlign="center" padding={4} data-ai-wait="">
            <Icon name="spark" size={20} color="secondary" />
            <Text type="body" color="secondary">{t('Suggested rewrites are written after the check finishes.')}</Text>
          </HStack>
        )
        : (
          <VStack gap={0}>
            <HStack gap={3} vAlign="center" justify="between">
              <Text type="body" weight="semibold">{t('Suggested rewrites')}</Text>
              <Text type="supporting" color="secondary">{t('Use one as it is')}</Text>
            </HStack>
            {options.map((o, i) => (
              <VStack key={i} gap={0}>
                <Divider />
                <HStack gap={3} vAlign="center" paddingBlock={3} minHeight={61}>
                  {phase === 'thinking' && <VStack width={`${[92, 78, 86][i] ?? 80}%`} height={12} data-ai-sk="" aria-hidden="true">{null}</VStack>}
                  {phase === 'writing' && <Typed option={o} upTo={elapsed - plan.rowStarts[i]} />}
                  {phase === 'ready' && (
                    <>
                      <StackItem size="fill">
                        <VStack gap={1}>
                          <OneLine>{changedParts(o)}</OneLine>
                          <Text type="supporting" color="secondary">
                            {scopeWords(shown[i].scope, noun, t)}{shown[i].rationale ? ` · ${shown[i].rationale}` : ''}
                          </Text>
                        </VStack>
                      </StackItem>
                      <StackItem size="static">
                        {chosen?.text === o.text
                          ? <Button size="sm" active onClick={onClear}>Chosen</Button>
                          : <Button size="sm" disabled={!canUse} tip={canUse ? undefined : useBlockedTip} onClick={() => onUse(o.text, t('Suggestion {n}', { n: i + 1 }))}>Use this</Button>}
                      </StackItem>
                    </>
                  )}
                </HStack>
              </VStack>
            ))}
          </VStack>
        )}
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
  const t = useT();
  return (
    <AxCard variant="muted" padding={4} data-ai-scan={scanning ? '' : undefined}>
      <VStack gap={2}>
        <HStack gap={3} vAlign="center" justify="between">
          <HStack gap={2} vAlign="center">
            <Text type="body" weight="semibold">{t('Your {noun}', { noun: t(noun) })}</Text>
            <Text type="supporting" color="secondary">{t('Version {n}', { n: version })}</Text>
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
