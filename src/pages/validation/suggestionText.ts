/**
 * Text helpers and timings of the AI suggestion card, taken from the "Create post and
 * validation flow" prototype (3 Dec 2026). The card's order is strict: the check runs,
 * the flagged words are crossed one by one, the AI "thinks", the rewrites are typed in.
 */

/** One rewritten paragraph, with the parts it changed (tinted green). */
export interface SuggestedOption { text: string; changed: string[] }

/** The prototype's timings, in milliseconds. */
export const TIMING = {
  /** The status line during the check: "Checking against the study facts…" then "Checking the policy rules…". */
  checkSteps: [1100, 2200],
  /** Each flagged word is marked this long after the one before; the marking ends 900ms after the last. */
  markEach: 800,
  markTail: 900,
  /** "Reading your …" then "Writing suggestions…" at 800ms; the typing starts at 1600ms. */
  thinkWriting: 800,
  thinkDone: 1600,
  /** A word typed every 28ms; 220ms between paragraphs; ready 100ms after the last. */
  perWord: 28,
  betweenRows: 220,
  readyTail: 100,
  /** The word chips start 300ms into the typing and pop in 140ms apart. */
  chipsStart: 300,
  chipEach: 140,
} as const;

/** Split a text into plain parts and flagged phrases (every match, ignoring case; overlaps keep the first). */
export function flagParts(text: string, phrases: string[]): { text: string; flag?: string }[] {
  const lower = text.toLowerCase();
  const found = phrases.filter(Boolean).flatMap((p) => {
    const at: { p: string; at: number }[] = [];
    for (let i = lower.indexOf(p.toLowerCase()); i >= 0; i = lower.indexOf(p.toLowerCase(), i + p.length)) at.push({ p, at: i });
    return at;
  }).sort((a, b) => a.at - b.at);
  const parts: { text: string; flag?: string }[] = [];
  let from = 0;
  for (const { p, at } of found) {
    if (at < from) continue;
    if (at > from) parts.push({ text: text.slice(from, at) });
    parts.push({ text: text.slice(at, at + p.length), flag: p });
    from = at + p.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}

/** The text with each picked word in place of its flagged phrase. */
export function applyPicks(text: string, picks: Record<string, string>): string {
  return flagParts(text, Object.keys(picks)).map((p) => (p.flag ? picks[p.flag] : p.text)).join('');
}

/** Whether a suggestion rewrites the whole field or only its flagged parts (API main). */
export type SuggestionScope = 'WHOLE_FIELD' | 'FLAGGED_PART';

/**
 * The rewrites to show: one per suggestion the backend sends for the field, at most three, in
 * its order. Each is a full replacement of the field (Firoz, 4 Dec 2026).
 */
export function optionsOf(items: { replacement: string; scope: SuggestionScope }[]): SuggestedOption[] {
  return items.slice(0, 3).map((i) => ({ text: i.replacement, changed: [] }));
}

/** The words a rewrite is typed in by, split after each space as the prototype does. */
export function tokensOf(option: SuggestedOption): { word: string; changed: boolean }[] {
  const parts = option.changed.length
    ? flagParts(option.text, option.changed).map((p) => ({ text: p.text, changed: !!p.flag }))
    : [{ text: option.text, changed: false }];
  return parts.flatMap((p) => p.text.split(/(?<= )/).filter(Boolean).map((word) => ({ word, changed: p.changed })));
}

/** When each paragraph starts typing, and when all of them are done. */
export function writingPlan(options: SuggestedOption[]): { rowStarts: number[]; done: number } {
  let t = 0;
  const rowStarts = options.map((o) => {
    const start = t;
    t += tokensOf(o).length * TIMING.perWord + TIMING.betweenRows;
    return start;
  });
  return { rowStarts, done: t + TIMING.readyTail };
}
