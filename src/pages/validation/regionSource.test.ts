import { describe, expect, it } from 'vitest';
import { areaLabel } from './parts';

/**
 * Image findings say where their area came from (Finding.region_source, NRC-8 #36, in API main):
 * `ocr` is exact, `model_estimate` is a vision model's guess and is shown as approximate.
 */
describe('region_source', () => {
  it('an OCR area is shown as exact', () => {
    expect(areaLabel('ocr')).toBe('Area of the image');
  });

  it('a model estimate is labelled approximate', () => {
    expect(areaLabel('model_estimate')).toBe('Approximate area of the image (estimated by the model)');
  });

  it('without region_source (a run stored before NRC-8) the plain wording stays', () => {
    expect(areaLabel(null)).toBe('Area of the image');
    expect(areaLabel(undefined)).toBe('Area of the image');
  });
});
