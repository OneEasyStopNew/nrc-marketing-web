import { useState, type ReactElement, type ReactNode } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button as AxButton } from '@astryxdesign/core/Button';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { MediaTheme, useTheme } from '@astryxdesign/core/theme';
import { useT } from '@/context/LanguageContext';

export type ToastTone = 'info' | 'done' | 'waiting' | 'blocked';
const STATUS = { info: 'info', done: 'success', waiting: 'warning', blocked: 'error' } as const;

/**
 * What every toast shows (agreed 8 Dec 2026): the page's coloured message box (Astryx Banner),
 * green when something is done, blue for information, yellow for a warning, red when something is
 * blocked. The toast's own dark frame is taken away in the theme (nrcTheme.ts `toast`), so only
 * this box shows. The title is bold; `text` shows under it; `more` waits behind Read more.
 */
export function ToastCard({ tone, title, text, more, action, onClose, t: given }: {
  tone: ToastTone;
  title: ReactNode;
  text?: ReactNode;
  /** A longer explanation, shown after Read more. */
  more?: ReactNode;
  /** A button such as Undo, at the end of the box. */
  action?: ReactNode;
  onClose: () => void;
  /** The caller's useT(): an Astryx toast draws this box outside the language setting. */
  t?: (text: string) => string;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const { mode } = useTheme();
  const here = useT();
  const t = given ?? here;
  const below = text || more ? (
    <VStack gap={1}>
      {text && <Text type="supporting" color="inherit">{text}</Text>}
      {more && open && <Text type="supporting" color="inherit">{more}</Text>}
      {more && <HStack><AxButton label={t(open ? 'Show less' : 'Read more')} variant="ghost" size="sm" onClick={() => setOpen((o) => !o)} /></HStack>}
    </VStack>
  ) : undefined;
  return (
    // The toast sets an inverted surface for its content; the app's own mode gives the box the
    // same colours as the message boxes on the page, in light and in dark.
    <MediaTheme mode={mode}>
      <Banner status={STATUS[tone]} title={title} description={below} endContent={action} collapsible={false} elevation="med"
        isDismissable onDismiss={onClose} dismissLabel="Close" />
    </MediaTheme>
  );
}
