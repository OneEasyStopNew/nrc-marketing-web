import { describe, expect, it } from 'vitest';
import { applyPicks, flagParts, optionsOf, tokensOf, writingPlan } from './suggestionText';

/** The AI suggestion card (the "Validation results" prototype, 3 Dec 2026): its text helpers and timings. */

describe('flagParts', () => {
  it('marks every flagged phrase once, in reading order, ignoring case', () => {
    expect(flagParts('A Guaranteed cure for everyone who joins.', ['everyone who joins', 'guaranteed cure'])).toEqual([
      { text: 'A ' },
      { text: 'Guaranteed cure', flag: 'guaranteed cure' },
      { text: ' for ' },
      { text: 'everyone who joins', flag: 'everyone who joins' },
      { text: '.' },
    ]);
  });

  it('marks a phrase each time it appears (a rewrite can use the same new words twice)', () => {
    expect(flagParts('[w] [w] end', ['[w]']).filter((p) => p.flag)).toHaveLength(2);
  });

  it('leaves the text whole when a phrase is not in it', () => {
    expect(flagParts('Plain text.', ['missing'])).toEqual([{ text: 'Plain text.' }]);
  });
});

describe('applyPicks', () => {
  it('puts each picked word in place of its flagged phrase', () => {
    expect(applyPicks('A guaranteed cure for all.', { 'guaranteed cure': 'research study' })).toBe('A research study for all.');
  });
});

describe('optionsOf', () => {
  it("shows each of the field's suggestions as one paragraph, in the backend's order", () => {
    const items = [{ replacement: 'a', scope: 'WHOLE_FIELD' as const }, { replacement: 'b', scope: 'FLAGGED_PART' as const }];
    expect(optionsOf(items)).toEqual([{ text: 'a', changed: [] }, { text: 'b', changed: [] }]);
  });

  it('shows at most three', () => {
    const items = ['a', 'b', 'c', 'd'].map((replacement) => ({ replacement, scope: 'WHOLE_FIELD' as const }));
    expect(optionsOf(items).map((o) => o.text)).toEqual(['a', 'b', 'c']);
  });
});

describe('tokensOf', () => {
  it('splits after spaces and tints the changed parts', () => {
    expect(tokensOf({ text: 'a research study here', changed: ['research study'] })).toEqual([
      { word: 'a ', changed: false },
      { word: 'research ', changed: true },
      { word: 'study', changed: true },
      { word: ' ', changed: false },
      { word: 'here', changed: false },
    ]);
  });
});

describe('writingPlan', () => {
  it('types each row after the one before at 28ms a word, with 220ms between rows', () => {
    const plan = writingPlan([{ text: 'a b', changed: [] }, { text: 'c', changed: [] }]);
    expect(plan.rowStarts).toEqual([0, 2 * 28 + 220]);
    expect(plan.done).toBe(2 * 28 + 220 + 1 * 28 + 220 + 100);
  });
});
