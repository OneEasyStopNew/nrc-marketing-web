import { describe, expect, it } from 'vitest';
import { readyForImage, tabOrder, withChosen } from './checksFlow';

describe('tabOrder', () => {
  it('puts Brief, Caption, Text on the image, Image in that order', () => {
    expect(tabOrder({ brief: false, text: false, image_text: false, image: false, video: true })).toEqual(['brief', 'text', 'image_text', 'image', 'video']);
  });
  it('moves the parts that were not given to the end, keeping their order', () => {
    expect(tabOrder({ brief: false, text: true, image_text: false, image: true, video: true })).toEqual(['brief', 'image_text', 'text', 'image', 'video']);
    expect(tabOrder({ brief: false, text: true, image_text: true, image: true, video: false })).toEqual(['brief', 'video', 'text', 'image_text', 'image']);
  });
});

describe('readyForImage', () => {
  const pass = { outcome: 'PASS' as const, current: true };
  it('is ready when every given text part passed and there is no image yet', () => {
    expect(readyForImage({ brief: pass, text: pass }, false)).toBe(true);
  });
  it('waits while a given part failed, needs review or is still checking', () => {
    expect(readyForImage({ brief: pass, text: { outcome: 'FAIL', current: true } }, false)).toBe(false);
    expect(readyForImage({ brief: pass, image_text: { outcome: 'NEEDS_REVIEW', current: true } }, false)).toBe(false);
    expect(readyForImage({ brief: { outcome: null, current: true } }, false)).toBe(false);
  });
  it('is not ready for an out-of-date result, without a brief, or when the image exists', () => {
    expect(readyForImage({ brief: { outcome: 'PASS', current: false } }, false)).toBe(false);
    expect(readyForImage({}, false)).toBe(false);
    expect(readyForImage({ brief: pass }, true)).toBe(false);
  });
});

describe('withChosen', () => {
  const base = { prompt: 'Old brief', caption: 'Old caption', imageText: '' };
  it('puts each chosen text in its field and keeps the rest', () => {
    expect(withChosen(base, { brief: 'New brief' })).toEqual({ prompt: 'New brief', caption: 'Old caption', imageText: '' });
    expect(withChosen(base, { text: 'New caption', image_text: 'Words' })).toEqual({ prompt: 'Old brief', caption: 'New caption', imageText: 'Words' });
  });
});
