import { VStack } from '@astryxdesign/core/Layout';
import { Children, isValidElement, useEffect, type ReactNode } from 'react';
import { useToast as useAxToast } from '@astryxdesign/core/Toast';
import { useTr } from '../../context/LanguageContext';
import { ToastCard, type ToastTone } from './ToastCard';

/** The words of a message, to tell one message from another. */
export function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return Children.toArray(node.props.children).map(textOf).join('');
  return '';
}

/**
 * A page's message as a toast (agreed 8 Dec 2026; for every message in the app since 14 Dec
 * 2026): blue for information, yellow for a warning, red for a blocker, green when done. Boxes in
 * the page took room and pushed the layout around; a toast does not. It shows while the page is
 * in the state the message is about and goes when that state ends, the page closes, or the person
 * closes it; information and "done" messages also leave after 6 seconds. Where the toast stack sits (bottom-right, or the top on a phone) is set in
 * theme/AstryxProvider.tsx. It renders nothing in the page.
 */
/** A message this long or shorter shows in full in its toast; a longer one is cut with Read more. */
const SHORT = 140;

export function PageNotice({ id, tone = 'info', title, text, children, action, tour }: {
  /** One per message on a page; the same id replaces the toast instead of adding a second one. Defaults to the words. */
  id?: string;
  tone?: ToastTone;
  title: ReactNode;
  /** A line under the title, always shown. */
  text?: ReactNode;
  /** The rest of the message, shown after Read more. */
  children?: ReactNode;
  /** A button at the end of the toast, such as "Open Meta billing". */
  action?: ReactNode;
  /** A data-tour name on the toast, for a page guide step or a browser test. */
  tour?: string;
}): null {
  const show = useAxToast();
  const tr = useTr();
  const spoken = tr(textOf(title));
  const words = `${textOf(title)}|${textOf(text)}|${textOf(children)}`;
  const key = id ?? `${tone}:${words}`;
  useEffect(() => {
    const dismiss = show({
      uniqueID: `notice:${key}`,
      collisionBehavior: 'overwrite',
      type: tone === 'blocked' ? 'error' : 'info',
      // Information and "done" leave by themselves so they do not sit over the page; a warning or a
      // blocker stays until it is closed, as it asks for something (14 Dec 2026).
      isAutoHide: tone === 'info' || tone === 'done',
      autoHideDuration: 6000,
      body: spoken,
      // With no short line of its own, the message itself is the line under the title: a short one in
      // full, a long one cut after two lines with Read more (never an empty box with only Read more).
      renderContent: ({ dismiss: close }) => <VStack data-tour={tour}>{text || !children
        ? <ToastCard tone={tone} title={title} text={text} more={children} action={action} onClose={close} />
        : textOf(children).length <= SHORT
          ? <ToastCard tone={tone} title={title} text={children} action={action} onClose={close} />
          : <ToastCard tone={tone} title={title} more={children} clampMore action={action} onClose={close} />}</VStack>,
    });
    return dismiss;
    // The toast is shown again only when its words change, not for every new element with the same words.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, key, tone, words, spoken]);
  return null;
}
