import type { ReactElement } from 'react';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/Layout';
import { SelectableCard } from '@astryxdesign/core/SelectableCard';
import { Text } from '@astryxdesign/core/Text';
import type { ValidationInputKind, ValidationRun } from '@/api/validations';
import { Icon, type IconColor, type IconName } from '@/components/ui/Icon';
import { KIND_THE } from './parts';
import { useT } from '@/context/LanguageContext';
import { IrbBadge } from '@/pages/shared/IrbNotice';
import { verdictSummary, type VerdictSummary } from './resultWords';

/**
 * The top of the validation results page ("Results 6" and "Results loading
 * page 6" designs): the result line under the title, one card per check, and
 * a slim moving line while a check is going. A status is always a word next
 * to a coloured round icon. The moving text and the moving line are the
 * `.live-text` and `.live-line` exception in index.css.
 */

const TONE_ICON: Record<VerdictSummary['tone'], [IconName, IconColor]> = {
  done: ['check-circle', 'success'], blocked: ['x-circle', 'error'], waiting: ['alert-circle', 'warning'],
};

/* ---------- The result, in one line under the page title ---------- */

/** `irb`: show the "Needs IRB" badge. The page decides, from the needsIrb flag and the run. */
export function VerdictLine({ run, stale, irb = false }: { run: ValidationRun; stale: boolean; irb?: boolean }): ReactElement {
  const t = useT();
  const verdict = verdictSummary(run, stale, t);
  if (!verdict) {
    return <Text type="large"><span className="live-text">{t('Checking {what} against the rules…', { what: t(KIND_THE[run.input_kind]) })}</span></Text>;
  }
  const [icon, color] = TONE_ICON[verdict.tone];
  return (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <Icon name={icon} size={20} color={color} />
      <Text type="body" weight="semibold" color="primary">{verdict.title}</Text>
      <Text type="body" color="secondary">· {verdict.note}</Text>
      {irb && <IrbBadge />}
    </HStack>
  );
}

/* ---------- The three checks of a version, as cards ---------- */

export interface CheckCard {
  kind: ValidationInputKind;
  /** Brief, Caption or Image. */
  label: string;
  /** What the round icon shows: where the check is, or how it ended. */
  mark: 'loading' | 'not-given' | 'queued' | 'checking' | VerdictSummary['tone'];
  /** The state in words, next to the name. */
  word: string;
}

const MARK_ICON: Record<CheckCard['mark'], [IconName, IconColor]> = {
  loading: ['clock', 'secondary'], 'not-given': ['minus-circle', 'disabled'], queued: ['clock', 'secondary'], checking: ['dots-circle', 'accent'],
  ...TONE_ICON,
};

/**
 * One card per check, kept to one line so the cards stay short: the round
 * icon, the name, then the state. The one in view carries the accent ring.
 * Choosing a card shows that check; the card in view stays chosen when it is
 * clicked again, because one check is always in view.
 */
export function CheckCards({ cards, value, onChoose }: {
  cards: CheckCard[];
  value: ValidationInputKind;
  onChoose: (kind: ValidationInputKind) => void;
}): ReactElement {
  const t = useT();
  return (
    <Grid columns={{ minWidth: 240, repeat: 'fill' }} gap={3} role="group" aria-label={t('Checks of this version')} data-tour="check-cards">
      {cards.map((c) => {
        const [icon, color] = MARK_ICON[c.mark];
        return (
          <SelectableCard key={c.kind} label={`${t(c.label)}: ${t(c.word)}`} isSelected={c.kind === value} padding={3}
            onChange={(on) => { if (on) onChoose(c.kind); }}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Icon name={icon} size={20} color={color} />
              {/* The check in view reads bolder; its round icon keeps its pass or fail colour. */}
              <Text type="body" weight={c.kind === value ? 'semibold' : 'normal'}>{t(c.label)}</Text>
              {c.mark === 'checking'
                ? <Text type="body"><span className="live-text">{t(c.word)}</span></Text>
                : <Text type="body" color="secondary">{t(c.word)}</Text>}
            </HStack>
          </SelectableCard>
        );
      })}
    </Grid>
  );
}

/* ---------- The slim moving line ---------- */

/**
 * A 3px line with a piece that slides from left to right while something is
 * going and its amount is not known. Astryx's own bar has one height, which
 * is too tall under the cards.
 */
export function LiveLine({ label }: { label: string }): ReactElement {
  const t = useT();
  return <span className="live-line" role="progressbar" aria-label={t(label)} />;
}
