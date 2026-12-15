import { describe, expect, it } from 'vitest';
import { rememberMedia, rememberedMedia } from './draftMedia';

function memory(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; }, clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); },
  };
}

describe('the Image or Video choice of a draft', () => {
  it('is remembered for that draft, so the page opens on it again after validating or reloading', () => {
    const s = memory();
    expect(rememberedMedia('cr-1', s)).toBeUndefined();
    rememberMedia('cr-1', 'video', s);
    expect(rememberedMedia('cr-1', s)).toBe('video');
    expect(rememberedMedia('cr-2', s)).toBeUndefined();
    rememberMedia('cr-1', 'image', s);
    expect(rememberedMedia('cr-1', s)).toBe('image');
  });

  it('ignores a damaged value and keeps working without storage', () => {
    const s = memory();
    s.setItem('nrc.draftMedia.v1', '{not json');
    expect(rememberedMedia('cr-1', s)).toBeUndefined();
    expect(() => rememberMedia('cr-1', 'video', null)).not.toThrow();
    expect(rememberedMedia('cr-1', null)).toBeUndefined();
  });
});
