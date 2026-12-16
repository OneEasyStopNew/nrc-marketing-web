import { describe, expect, it } from 'vitest';
import type { VideoModel } from '@/api/videoModels';
import { canMake, commonLength, videoLengths } from './calculatorRules';

const model = (allowed_seconds: number[], is_fixed_list = true) => ({ duration: { allowed_seconds, is_fixed_list } }) as VideoModel;

describe('cost calculator rules', () => {
  it('lists every length once, and starts with the one most models make', () => {
    const models = [model([5, 10]), model([8, 10]), model([3, 5], false)];
    expect(videoLengths(models)).toEqual([3, 4, 5, 8, 10]);
    expect(commonLength(models)).toBe(5);
    expect(commonLength([])).toBe(0);
  });
  it('counts whole ones only, and says nothing when the balance or the price is not known', () => {
    expect(canMake('0.6', 0.06)).toBe(10);
    expect(canMake('38.90', 0.5)).toBe(77);
    expect(canMake(null, 0.5)).toBeNull();
    expect(canMake('10', 0)).toBeNull();
  });
});
