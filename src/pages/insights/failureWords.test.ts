import { describe, expect, it } from 'vitest';
import { failureWord } from './failureWords';

describe('failureWord', () => {
  it('says a known code in words', () => {
    expect(failureWord('ESTIMATE_NOT_PRICED')).toBe('The provider gave no price for it');
  });
  it('turns a new code into words, never the raw code', () => {
    expect(failureWord('SOME_NEW_CODE')).toBe('Some new code');
    expect(failureWord(null)).toBe('No reason given');
  });
});
