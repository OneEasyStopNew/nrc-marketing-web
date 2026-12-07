import { describe, expect, it } from 'vitest';
import type { GenerationModel } from '@/api/generationModels';
import { EMPTY_CHOICE, briefCharsLeft, choiceToRequest, chosenModel, modelLabel, modelsFor } from './ModelChoice';

const model = (patch: Partial<GenerationModel>): GenerationModel => ({
  model: 'm', label: 'M', is_default: false, text_in_image: false, aspect_ratios: ['1:1'], max_brief_chars: 1000,
  estimated_usd_per_image: '0.04', price_checked_at: '2026-12-01', price_is_fixed: true, ...patch,
});

const SOUL = model({ model: 'soul-2', label: 'Soul 2', is_default: true });
const STUDIO = model({ model: 'studio', label: 'Marketing Studio' });
const IDEOGRAM = model({ model: 'ideogram', label: 'Ideogram', text_in_image: true });
const SECOND_WORDS = model({ model: 'words-2', label: 'Words 2', text_in_image: true });

describe('room left for the brief', () => {
  it('counts the brief alone: the image text has its own room in the template (API #59, Ideogram 1,148)', () => {
    const ideogram = model({ model: 'ideogram', text_in_image: true, max_brief_chars: 1148 });
    expect(briefCharsLeft(ideogram, 'a'.repeat(1100))).toBe(48);
    expect(briefCharsLeft(ideogram, 'a'.repeat(1149))).toBe(-1);
  });
});

describe('image model choice', () => {
  it('offers every model the backend lists for the answer, however many there are', () => {
    const all = [SOUL, STUDIO, IDEOGRAM, SECOND_WORDS];
    expect(modelsFor(false, all).map((m) => m.model)).toEqual(['soul-2', 'studio']);
    expect(modelsFor(true, all).map((m) => m.model)).toEqual(['ideogram', 'words-2']);
    expect(modelsFor(false, [SOUL])).toHaveLength(1);
  });

  it('starts at No text with that list\'s default, ready to generate', () => {
    expect(EMPTY_CHOICE.text).toBe(false);
    expect(chosenModel(EMPTY_CHOICE, [STUDIO, SOUL, IDEOGRAM])?.model).toBe('soul-2');
    expect(choiceToRequest(EMPTY_CHOICE, [STUDIO, SOUL, IDEOGRAM])).toEqual({ model: 'soul-2' });
  });

  it('keeps a picked model only while it belongs to the answer', () => {
    const all = [SOUL, STUDIO, IDEOGRAM, SECOND_WORDS];
    expect(chosenModel({ text: false, model: 'studio', imageText: '' }, all)?.model).toBe('studio');
    // A no-text pick does not carry over to With words: that list's first model is used.
    expect(chosenModel({ text: true, model: 'studio', imageText: '' }, all)?.model).toBe('ideogram');
    expect(chosenModel({ text: true, model: 'words-2', imageText: '' }, all)?.model).toBe('words-2');
  });

  it('sends only the model: the words are saved with the version (POST /creative-jobs refuses image_text)', () => {
    const all = [SOUL, IDEOGRAM];
    expect(choiceToRequest({ text: true, model: '', imageText: '  ' }, all)).toBeNull();
    expect(choiceToRequest({ text: true, model: '', imageText: 'Join us' }, all)).toEqual({ model: 'ideogram' });
    expect(choiceToRequest({ text: false, model: '', imageText: 'left over' }, all)).toEqual({ model: 'soul-2' });
    expect(choiceToRequest(EMPTY_CHOICE, undefined)).toBeNull();
  });

  it('names a model without any dollar estimate (cost display on hold, Firoz 4 Dec 2026)', () => {
    expect(modelLabel(SOUL)).toBe('Soul 2 · default');
    expect(modelLabel(STUDIO)).not.toContain('$');
  });
});
