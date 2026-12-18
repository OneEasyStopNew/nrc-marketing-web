import { ES } from './es';

/** The languages the screens can be shown in. English is the source text. */
export type Language = 'en' | 'es';
export const LANGUAGES: readonly Language[] = ['en', 'es'];
export const isLanguage = (v: unknown): v is Language => LANGUAGES.includes(v as Language);

/** Values for the `{name}` places in a text. */
export type Vars = Record<string, string | number>;

const fill = (text: string, vars?: Vars): string =>
  vars ? text.replace(/\{(\w+)\}/g, (all, key: string) => (key in vars ? String(vars[key]) : all)) : text;

/**
 * The English text in the chosen language. The English text is its own key, so a screen reads
 * the same in code as on screen, and a text with no Spanish yet stays English, never blank.
 */
export function translate(lang: Language, text: string, vars?: Vars): string {
  return fill(lang === 'es' ? (ES[text] ?? text) : text, vars);
}
