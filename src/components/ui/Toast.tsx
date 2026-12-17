import { createContext, useCallback, useContext, useMemo, type ReactNode, type ReactElement } from 'react';
import { useToast as useAxToast } from '@astryxdesign/core/Toast';
import { Button as AxButton } from '@astryxdesign/core/Button';
import { ApiError } from '@/api/errors';
import { ToastCard } from './ToastCard';
import { useT } from '@/context/LanguageContext';

/**
 * Short confirmations and failures, shown as Astryx toasts in a neutral card
 * (ToastCard: only the icon is coloured: green done, blue information, amber warning, red blocked). Blocked and
 * regulatory toasts stay until dismissed; the rest hide after a few seconds.
 * Toasts name codes, never participants or prompt text.
 */
export type ToastKind = 'done' | 'blocked' | 'waiting' | 'regulatory' | 'info';
type LegacyKind = 'success' | 'error' | 'warning';

interface ToastApi {
  /** An action, such as Undo, sits at the end of the toast (Astryx endContent). */
  toast: (title: string, kind?: ToastKind | LegacyKind, body?: ReactNode, action?: ToastAction) => void;
  apiError: (e: unknown) => void;
}

export interface ToastAction { label: string; onClick: () => void }

const Ctx = createContext<ToastApi | null>(null);
const normalise = (k: ToastKind | LegacyKind): ToastKind => (k === 'success' ? 'done' : k === 'error' ? 'blocked' : k === 'warning' ? 'waiting' : k);

export function ToastProvider({ children }: { children: ReactNode }): ReactElement {
  const ax = useAxToast();
  const t = useT();
  const toast = useCallback((title: string, kind: ToastKind | LegacyKind = 'done', body?: ReactNode, action?: ToastAction) => {
    const k = normalise(kind);
    const sticky = k === 'blocked' || k === 'regulatory';
    const tone = k === 'regulatory' ? 'info' : k;
    const button = action ? <AxButton label={t(action.label)} variant="ghost" size="sm" onClick={action.onClick} /> : undefined;
    ax({
      type: k === 'blocked' ? 'error' : 'info',
      isAutoHide: !sticky,
      autoHideDuration: 6000,
      ...(action ? { uniqueID: `action:${title}` } : {}),
      body: t(title),
      // The neutral card with a coloured icon (components/ui/ToastCard.tsx).
      renderContent: ({ dismiss }) => <ToastCard tone={tone} title={title} text={body} action={button} onClose={dismiss} />,
    });
  }, [ax, t]);
  const apiError = useCallback((e: unknown) => {
    if (e instanceof ApiError) toast(e.message, 'blocked', e.requestId ? t('Reference {id}', { id: e.requestId }) : undefined);
    else toast('Something broke on our side', 'blocked', 'Nothing you entered was lost.');
  }, [toast, t]);
  const value = useMemo(() => ({ toast, apiError }), [toast, apiError]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useToast(): ToastApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('useToast must be used within ToastProvider');
  return c;
}
