import { describe, expect, it } from 'vitest';
import { waitingForMe } from './Home';

describe('waitingForMe', () => {
  it('leaves out the reviewer\'s own posts by default', () => {
    expect(waitingForMe(false)).toEqual({ state: ['PENDING'], exclude_own: true });
  });
  it('keeps their own posts when they act alone in one-person mode', () => {
    expect(waitingForMe(true)).toEqual({ state: ['PENDING'] });
  });
});
