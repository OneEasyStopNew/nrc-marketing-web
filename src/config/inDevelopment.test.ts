import { describe, expect, it } from 'vitest';
import { inDevelopmentNow } from './inDevelopment';

describe('Post for ad (API #81)', () => {
  it('is hidden in real builds until API #81 ships in the same deploy', () => {
    expect(inDevelopmentNow('postForAd', false)).toBe(true);
  });

  it('shows in the simulation, which answers like API #81', () => {
    expect(inDevelopmentNow('postForAd', true)).toBe(false);
  });
});
