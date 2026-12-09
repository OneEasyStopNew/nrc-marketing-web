/**
 * The shape of the translate function (`t` from useT) for plain .ts rule files. Passing it is
 * optional: without it the English text is used as it is, so the rule files and their tests
 * stay in English.
 */
export type Tx = (text: string, vars?: Record<string, string | number>) => string;

/** English: fills the {name} places and nothing else. */
export const plainTx: Tx = (text, vars) =>
  (vars ? text.replace(/\{(\w+)\}/g, (all, key: string) => (key in vars ? String(vars[key]) : all)) : text);
