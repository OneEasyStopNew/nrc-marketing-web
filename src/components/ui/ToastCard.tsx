import { useState, type ReactElement, type ReactNode } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { StackItem } from '@astryxdesign/core/Layout';
import { Icon, type IconColor, type IconName } from './Icon';
import { MoreLink } from './ReadMore';
import { Button as AxButton } from '@astryxdesign/core/Button';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@/components/ui/Text';
import { MediaTheme, useTheme } from '@astryxdesign/core/theme';
import { useTr } from '@/context/LanguageContext';

export type ToastTone = 'info' | 'done' | 'waiting' | 'blocked';
const STATUS = { info: 'info', done: 'success', waiting: 'warning', blocked: 'error' } as const;

const MARK: Record<ToastTone, { icon: IconName; color: IconColor }> = {
  done: { icon: 'check-circle', color: 'success' }, info: { icon: 'info', color: 'info' },
  waiting: { icon: 'warn', color: 'warning' }, blocked: { icon: 'x-circle', color: 'error' },
};

/**
 * What every toast shows (agreed 14 Dec 2026, replacing the coloured boxes of 8 Dec): a neutral card,
 * white in the light theme and dark in the dark theme. Only the icon carries the colour: green when
 * something is done, blue for information, amber for a warning, red when something is blocked.
 * The toast's own frame is taken away in the theme (nrcTheme.ts `toast`), so only this card shows.
 * The title is bold; `text` shows under it; `more` waits behind Read more.
 */
export function ToastCard({ tone, title, text, more, clampMore = false, action, onClose }: {
  tone: ToastTone;
  title: ReactNode;
  text?: ReactNode;
  /** A longer explanation, shown after Read more. */
  more?: ReactNode;
  /** No `text`: show `more` cut after two lines (with "…") until Read more opens it. */
  clampMore?: boolean;
  /** A button such as Undo, at the end of the box. */
  action?: ReactNode;
  onClose: () => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const { mode } = useTheme();
  // A plain text title or message is shown in the chosen language; a name or a link stays as it is.
  const tr = useTr();
  const below = text || more ? (
    <VStack gap={1}>
      {text && <Text type="supporting" color="secondary">{tr(text)}</Text>}
      {more && clampMore && <Text type="supporting" color="secondary" maxLines={open ? undefined : 2}>{tr(more)}</Text>}
      {more && !clampMore && open && <Text type="supporting" color="secondary">{tr(more)}</Text>}
      {more && <HStack><MoreLink open={open} onToggle={() => setOpen((o) => !o)} /></HStack>}
    </VStack>
  ) : undefined;
  return (
    // The toast sets an inverted surface for its content; the app's own mode gives the card the
    // same surface as the cards on the page: white in light, dark in dark.
    <MediaTheme mode={mode}>
      <Card padding={3} elevation="med" data-status={STATUS[tone]}>
        <HStack gap={3} vAlign="start">
          <Icon name={MARK[tone].icon} size={20} color={MARK[tone].color} />
          <StackItem size="fill">
            <VStack gap={1}>
              <Text type="body" weight="semibold">{tr(title)}</Text>
              {below}
            </VStack>
          </StackItem>
          {/* The action keeps its whole label (15 Dec 2026: "Stop" was cut to "S…"); the message wraps instead. */}
          {action && <StackItem size="static">{action}</StackItem>}
          <AxButton label={tr('Close')} icon={<Icon name="x" />} isIconOnly variant="ghost" size="sm" onClick={onClose} />
        </HStack>
      </Card>
    </MediaTheme>
  );
}
