import type { Schemas } from '@/api/schemas.gen';

/**
 * The size of an upload's Instagram copy, as app/services/media.py (_fit_width_and_ratio) of API
 * main makes it: 320 to 1440 px wide, between 4:5 and 1.91:1, white bars where the ratio is
 * outside that range (never a crop), and never enlarged more than 4 times.
 */

const MIN_WIDTH = 320;
const MAX_WIDTH = 1440;
const MAX_UPSCALE = 4;
// The ratios as fractions, so the rounding matches the API's integer arithmetic.
const MIN_N = 4, MIN_D = 5;
const MAX_N = 191, MAX_D = 100;

/** value * n / d, rounded half up. */
const scaled = (value: number, n: number, d: number): number => Math.floor((value * n + Math.floor(d / 2)) / d);

export function fitForInstagram(width: number, height: number): { width: number; height: number; adjustments: Schemas['ImageAdjustment'][] } | 'MEDIA_TOO_SMALL' {
  const adjustments: Schemas['ImageAdjustment'][] = [];
  const tooNarrow = width * MIN_D < height * MIN_N;
  const tooWide = width * MAX_D > height * MAX_N;
  const canvasWidth = tooNarrow ? Math.ceil((height * MIN_N) / MIN_D) : width;
  const canvasHeight = tooWide ? Math.ceil((width * MAX_D) / MAX_N) : height;
  const outWidth = Math.min(Math.max(canvasWidth, MIN_WIDTH), MAX_WIDTH);
  if (outWidth > canvasWidth * MAX_UPSCALE) return 'MEDIA_TOO_SMALL';
  const outHeight = Math.min(
    Math.max(scaled(canvasHeight, outWidth, canvasWidth), Math.ceil((outWidth * MAX_D) / MAX_N)),
    Math.floor((outWidth * MIN_D) / MIN_N),
  );
  const content = tooNarrow ? [Math.min(outWidth, Math.max(1, scaled(width, outHeight, height))), outHeight]
    : tooWide ? [outWidth, Math.min(outHeight, Math.max(1, scaled(height, outWidth, width)))]
      : [outWidth, outHeight];
  if (content[0] !== width || content[1] !== height) adjustments.push(content[0] < width ? 'downscaled' : 'upscaled');
  if (content[0] !== outWidth || content[1] !== outHeight) adjustments.push('padded');
  return { width: outWidth, height: outHeight, adjustments };
}
