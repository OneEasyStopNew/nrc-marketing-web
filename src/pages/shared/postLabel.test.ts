import { describe, expect, it } from 'vitest';
import { postLabel } from './postLabel';

describe('postLabel', () => {
  it('shortens the id and adds the version when known', () => {
    expect(postLabel('4f9c3814-7621-414e-be4e-1d71f9ca9385', 2)).toBe('Post 4f9c3814, version 2');
  });
  it('leaves the version out when it is not known yet', () => {
    expect(postLabel('4f9c3814-7621-414e-be4e-1d71f9ca9385')).toBe('Post 4f9c3814');
  });
});
