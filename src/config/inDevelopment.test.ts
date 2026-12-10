import { describe, expect, it } from 'vitest';
import { inDevelopmentNow } from './inDevelopment';

describe('Post for ad (API #81)', () => {
  it('shows in real builds now that API #81 is on API main', () => {
    expect(inDevelopmentNow('postForAd', false)).toBe(false);
  });

  it('shows in the simulation, which answers like API #81', () => {
    expect(inDevelopmentNow('postForAd', true)).toBe(false);
  });
});
