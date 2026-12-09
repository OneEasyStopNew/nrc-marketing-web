import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { useToast as useAxToast } from '@astryxdesign/core/Toast';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { useT } from '@/context/LanguageContext';
import { ToastCard, type ToastTone } from './ToastCard';

/**
 * A page-level message as a toast at the bottom-right, so the page does not move when it appears
 * (agreed 8 Dec 2026). It keeps the colours the message had on the page (blue for information,
 * yellow for a warning, red for a blocker) and the toast's parts: the main line in bold, Read more
 * for the rest, and a close button. It stays until the person closes it or leaves the page, and
 * shows again when the page opens again. On a computer it renders nothing in the page itself.
 *
 * On a phone the toast would cover the whole bottom edge, where a page's main button often is
 * ("Save and check" on Check an existing post), so there the same box sits in the page instead.
 */
export function PageNotice({ id, tone = 'info', title, children }: {
  /** One per message on a page; the same id replaces the toast instead of adding a second one. */
  id: string;
  tone?: ToastTone;
  title: string;
  /** The rest of the message, shown after Read more. */
  children?: ReactNode;
}): ReactElement | null {
  const phone = useMediaQuery('(max-width: 640px)');
  const [closed, setClosed] = useState(false);
  const show = useAxToast();
  const t = useT();
  // A toast for the message as it is now; a changed message replaces it.
  const text = typeof children === 'string' ? children : '';
  useEffect(() => {
    if (phone) return undefined;
    const dismiss = show({
      uniqueID: `notice:${id}`,
      collisionBehavior: 'overwrite',
      type: tone === 'blocked' ? 'error' : 'info',
      isAutoHide: false,
      body: title,
      renderContent: ({ dismiss: close }) => <ToastCard tone={tone} title={title} more={children} onClose={close} t={t} />,
    });
    return dismiss;
    // children is read through text so a new element with the same words does not re-show the toast.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, id, tone, title, text, phone, t]);
  if (!phone || closed) return null;
  return <ToastCard tone={tone} title={title} more={children} onClose={() => setClosed(true)} />;
}
