import { describe, expect, it } from 'vitest';
import examples from './__fixtures__/textSets.nrc7.json';
import { suggestionFor, TextSetAccepted, TextSetRead } from './textSets';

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

  it('lists a field the version has no text for as not provided', () => {
    const accepted = TextSetAccepted.parse(examples.text_set_accepted_brief_only_reused.body);
    expect(accepted.not_provided).toEqual(['text']);
    expect(accepted.fields.map((f) => f.input_kind)).toEqual(['brief']);
  });

  it('gives a field its suggestion only when the backend has one ready', () => {
    const failed = TextSetRead.parse(examples.text_set_fail_with_suggestion.body);
    const kind = failed.suggestions.items[0].input_kind === 'brief' ? 'brief' : 'text';
    expect(suggestionFor(failed, kind)?.replacement).toBe(failed.suggestions.items[0].replacement);
    expect(suggestionFor(failed, kind === 'brief' ? 'text' : 'brief')).toBeNull();

    // Still running, unavailable or not needed: nothing is shown.
    const running = TextSetRead.parse(examples.text_set_waiting_for_caption.body);
    expect(suggestionFor(running, 'brief')).toBeNull();
    expect(suggestionFor({ ...failed, suggestions: { ...failed.suggestions, result: 'UNAVAILABLE' } }, kind)).toBeNull();
    expect(suggestionFor({ ...failed, suggestions: { ...failed.suggestions, result: 'NOT_NEEDED' } }, kind)).toBeNull();
    expect(suggestionFor(undefined, kind)).toBeNull();
  });

  it('refuses a state the contract does not list instead of taking it as finished', () => {
    const body = { ...examples.text_set_waiting_for_caption.body, state: 'DONE' };
    expect(TextSetRead.safeParse(body).success).toBe(false);
  });
});
