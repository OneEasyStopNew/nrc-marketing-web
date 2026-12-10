import { describe, expect, it } from 'vitest';
import { fitForInstagram } from './instagramCopy';

/** The size of the Instagram copy, as app/services/media.py (_fit_width_and_ratio) of API main makes it. */
describe('fitForInstagram', () => {
  it('keeps an image that already fits', () => {
    expect(fitForInstagram(1080, 1350)).toEqual({ width: 1080, height: 1350, adjustments: [] });
  });

  it('brings a wide image down to 1440 px wide', () => {
    expect(fitForInstagram(2880, 2880)).toEqual({ width: 1440, height: 1440, adjustments: ['downscaled'] });
  });

  it('adds white bars to a tall image instead of cropping it', () => {
    // 1000 x 2000 is narrower than 4:5: the canvas becomes 1600 x 2000, then 1440 x 1800.
    expect(fitForInstagram(1000, 2000)).toEqual({ width: 1440, height: 1800, adjustments: ['downscaled', 'padded'] });
  });

  it('adds white bars to a very wide image', () => {
    // 1910 x 500 is wider than 1.91:1: the canvas becomes 1910 x 1000, then 1440 x 754.
    expect(fitForInstagram(1910, 500)).toEqual({ width: 1440, height: 754, adjustments: ['downscaled', 'padded'] });
  });

  it('enlarges a small image to 320 px wide', () => {
    expect(fitForInstagram(100, 100)).toEqual({ width: 320, height: 320, adjustments: ['upscaled'] });
  });

  it('refuses an image under 80 px wide', () => {
    expect(fitForInstagram(79, 79)).toBe('MEDIA_TOO_SMALL');
  });
});
