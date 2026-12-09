import { createContext, useCallback, useContext, useEffect, useState, type ReactNode, type ReactElement } from 'react';
import { isLanguage, translate, type Language, type Vars } from '@/i18n/translate';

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
    try { const v = localStorage.getItem('language'); return isLanguage(v) ? v : 'en'; } catch { return 'en'; }
  });

  useEffect(() => {
    document.documentElement.lang = language;
    try { localStorage.setItem('language', language); } catch { /* ignore */ }
  }, [language]);

  const t = useCallback((text: string, vars?: Vars) => translate(language, text, vars), [language]);
  return <Ctx.Provider value={{ language, setLanguage, t }}>{children}</Ctx.Provider>;
}

export function useLanguage(): LanguageValue {
  const c = useContext(Ctx);
  if (!c) throw new Error('useLanguage must be used within LanguageProvider');
  return c;
}

/** The translate function of the chosen language; English outside a LanguageProvider (unit tests). */
export function useT(): LanguageValue['t'] {
  const c = useContext(Ctx);
  return c?.t ?? ((text, vars) => translate('en', text, vars));
}
