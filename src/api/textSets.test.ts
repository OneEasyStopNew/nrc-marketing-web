import { describe, expect, it } from 'vitest';
import examples from './__fixtures__/textSets.nrc7.json';
import { suggestionsFor, TextSetAccepted, TextSetRead } from './textSets';

/**
 * The one-click text validation shapes (NRC-7), checked against the backend's
 * own sample responses: contracts/examples/nrc7-text-sets.json on Firoz's
 * feature/NRC-7-one-click-validation, copied here unchanged.
 */
describe('text sets', () => {
  it('reads every sample response from the backend', () => {
    expect(TextSetAccepted.safeParse(examples.text_set_accepted.body).success).toBe(true);
    expect(TextSetAccepted.safeParse(examples.text_set_accepted_brief_only_reused.body).success).toBe(true);
    expect(TextSetRead.safeParse(examples.text_set_waiting_for_caption.body).success).toBe(true);
    expect(TextSetRead.safeParse(examples.text_set_fail_with_suggestion.body).success).toBe(true);
  });

  it('reads suggestions without the fields API main makes optional (failure, is_simulated, model_id, prompt_version)', () => {
    const body = structuredClone(examples.text_set_fail_with_suggestion.body) as { suggestions: Record<string, unknown> };
    for (const k of ['failure', 'is_simulated', 'model_id', 'prompt_version']) delete body.suggestions[k];
    expect(TextSetRead.safeParse(body).success).toBe(true);
  });

  it('lists a field the version has no text for as not provided', () => {
    const accepted = TextSetAccepted.parse(examples.text_set_accepted_brief_only_reused.body);
    expect(accepted.not_provided).toEqual(['text']);
    expect(accepted.fields.map((f) => f.input_kind)).toEqual(['brief']);
  });

  it('gives a field its suggestions only when the backend has them ready', () => {
    const failed = TextSetRead.parse(examples.text_set_fail_with_suggestion.body);
    const kind = failed.suggestions.items[0].input_kind === 'brief' ? 'brief' : 'text';
    expect(suggestionsFor(failed, kind).map((i) => i.replacement)).toEqual([failed.suggestions.items[0].replacement]);
    expect(suggestionsFor(failed, kind === 'brief' ? 'text' : 'brief')).toEqual([]);

    // Still running, unavailable or not needed: nothing is shown.
    const running = TextSetRead.parse(examples.text_set_waiting_for_caption.body);
    expect(suggestionsFor(running, 'brief')).toEqual([]);
    expect(suggestionsFor({ ...failed, suggestions: { ...failed.suggestions, result: 'UNAVAILABLE' } }, kind)).toEqual([]);
    expect(suggestionsFor({ ...failed, suggestions: { ...failed.suggestions, result: 'NOT_NEEDED' } }, kind)).toEqual([]);
    expect(suggestionsFor(undefined, kind)).toEqual([]);
  });

  it('gives a field up to three suggestions, each a full replacement with its scope (Firoz, 4 Dec 2026)', () => {
    const failed = TextSetRead.parse(examples.text_set_fail_with_suggestion.body);
    const one = failed.suggestions.items[0];
    const items = ['a', 'b', 'c', 'd'].map((t, i) => ({ ...one, input_kind: 'brief' as const, replacement: t, scope: i % 2 ? 'FLAGGED_PART' as const : 'WHOLE_FIELD' as const }));
    const set = { ...failed, suggestions: { ...failed.suggestions, items: [...items, { ...one, input_kind: 'text' as const }] } };
    expect(suggestionsFor(set, 'brief').map((i) => [i.replacement, i.scope])).toEqual([['a', 'WHOLE_FIELD'], ['b', 'FLAGGED_PART'], ['c', 'WHOLE_FIELD']]);
  });

  it('no longer reads the alternatives and words proposal', () => {
    const failed = TextSetRead.parse(examples.text_set_fail_with_suggestion.body);
    const withOld = { ...failed.suggestions.items[0], alternatives: [{ text: 'x', changed: [] }], words: [] };
    const read = TextSetRead.parse({ ...examples.text_set_fail_with_suggestion.body, suggestions: { ...failed.suggestions, items: [withOld] } });
    expect(Object.keys(read.suggestions.items[0])).not.toContain('alternatives');
  });

  it('refuses a state the contract does not list instead of taking it as finished', () => {
    const body = { ...examples.text_set_waiting_for_caption.body, state: 'DONE' };
    expect(TextSetRead.safeParse(body).success).toBe(false);
  });
});
