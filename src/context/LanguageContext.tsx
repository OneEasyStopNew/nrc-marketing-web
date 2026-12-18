import { createContext, useCallback, useContext, useEffect, useState, type ReactNode, type ReactElement } from 'react';
import { isLanguage, translate, type Language, type Vars } from '@/i18n/translate';
import { SIMULATION_BUILD } from '@/config/env';
import { inDevelopmentNow } from '@/config/inDevelopment';

/** While the Spanish is unchecked, a real build stays English even if this browser kept Spanish from a test build. */
const spanishHidden = inDevelopmentNow('spanish', SIMULATION_BUILD);

export interface LanguageValue {
  language: Language;
  setLanguage: (l: Language) => void;
  /** The English text in the chosen language (i18n/translate.ts). */
  t: (text: string, vars?: Vars) => string;
}
const Ctx = createContext<LanguageValue | null>(null);

/**
 * English or Spanish for every screen, chosen in the account menu and kept on this device, like
 * the theme. Only the choice is stored, never anything about the person. <html lang> follows it
 * so screen readers and the browser read the page in the right language.
 */
export function LanguageProvider({ children }: { children: ReactNode }): ReactElement {
  const [language, setLanguage] = useState<Language>(() => {
    if (spanishHidden) return 'en';
    try { const v = localStorage.getItem('language'); return isLanguage(v) ? v : 'en'; } catch { return 'en'; }
  });

  useEffect(() => {
    document.documentElement.lang = language;
    try { localStorage.setItem('language', language); } catch { /* ignore */ }
  }, [language]);

  const t = useCallback((text: string, vars?: Vars) => translate(language, text, vars), [language]);
  return <Ctx.Provider value={{ language, setLanguage, t }}>{children}</Ctx.Provider>;
}

/** English, with no way to change it, outside a LanguageProvider (unit tests of one screen). */
const ENGLISH: LanguageValue = { language: 'en', setLanguage: () => undefined, t: (text, vars) => translate('en', text, vars) };

export function useLanguage(): LanguageValue {
  return useContext(Ctx) ?? ENGLISH;
}

/** The chosen language; English outside a LanguageProvider (unit tests). */
export function useLang(): Language {
  return useContext(Ctx)?.language ?? 'en';
}

/** The translate function of the chosen language; English outside a LanguageProvider (unit tests). */
export function useT(): LanguageValue['t'] {
  const c = useContext(Ctx);
  return c?.t ?? ((text, vars) => translate('en', text, vars));
}

/**
 * For the shared building blocks (headings, buttons, badges, empty states): a plain text is
 * translated, anything else (a name, a link, an icon) is shown as it is. Screens then read in the
 * chosen language as soon as their sentences are in i18n/es.ts.
 */
export function useTr(): <N extends ReactNode>(node: N) => N {
  const t = useT();
  return <N extends ReactNode>(node: N): N => (typeof node === 'string' ? t(node) as N : node);
}
