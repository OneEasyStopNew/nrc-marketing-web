import { describe, expect, it } from 'vitest';
import { ApiError } from './errors';
import { requestProblemOf } from './generationModels';

const refused = (reason: string, extra: Record<string, unknown> = {}): ApiError =>
  new ApiError(422, { code: 'GENERATION_REQUEST_INVALID', message: 'Server says why.', details: { reason, ...extra } });

describe('requestProblemOf', () => {
  it('puts a model that cannot draw the image text on the image text field (API #59)', () => {
    const p = requestProblemOf(refused('IMAGE_TEXT_NOT_SUPPORTED'));
    expect(p?.field).toBe('image_text');
    expect(p?.message).toMatch(/cannot put this text in the image/);
  });

  it('puts image text the model cannot show exactly on the image text field (API #59)', () => {
    const p = requestProblemOf(refused('IMAGE_TEXT_INVALID'));
    expect(p?.field).toBe('image_text');
    expect(p?.message).toMatch(/cannot be shown exactly/);
  });

  it('keeps the reasons it already knew', () => {
    expect(requestProblemOf(refused('IMAGE_TEXT_REQUIRED'))?.field).toBe('image_text');
    expect(requestProblemOf(refused('BRIEF_TOO_LONG', { max_brief_chars: 1148 }))).toMatchObject({ field: 'brief', message: expect.stringContaining('1148') });
    expect(requestProblemOf(refused('MODEL_NOT_ENABLED'))?.field).toBe('model');
  });

  it('is null for any other error', () => {
    expect(requestProblemOf(new ApiError(409, { code: 'VALIDATION_NOT_PASSED', message: 'x' }))).toBeNull();
  });
});
