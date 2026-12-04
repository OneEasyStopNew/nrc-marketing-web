import { describe, expect, it } from 'vitest';
import { placeCard } from './PageTour';

// A rough card: 360 wide, 200 tall. Screens: desktop 1440 x 900, phone 390 x 844.
const CW = 360;
const CH = 200;
const box = (top: number, bottom: number, left: number, right: number) => ({ top, bottom, left, right });
const overlaps = (s: { top: number; bottom: number; left: number; right: number }, x: number, y: number) =>
  x < s.right && x + CW > s.left && y < s.bottom && y + CH > s.top;

describe('placeCard', () => {
  it('puts the card under a short item', () => {
    const { spot, at } = placeCard(box(100, 200, 300, 700), CW, CH, 1440, 900);
    expect(at.y).toBe(spot.bottom + 12);
    expect(overlaps(spot, at.x, at.y)).toBe(false);
  });

  it('puts the card above an item near the bottom of the screen', () => {
    const { spot, at } = placeCard(box(700, 760, 300, 700), CW, CH, 1440, 900);
    expect(at.y + CH).toBe(spot.top - 12);
  });

  it('puts the card beside a tall account card when there is no room above or below', () => {
    const { spot, at } = placeCard(box(195, 714, 286, 646), CW, CH, 1440, 900);
    expect(at.x).toBe(spot.right + 12);
    expect(overlaps(spot, at.x, at.y)).toBe(false);
  });

  it('lights only the top of an item bigger than the screen and puts the card under it', () => {
    const { spot, at } = placeCard(box(80, 1600, 286, 1400), CW, CH, 1440, 900);
    expect(spot.bottom).toBeLessThanOrEqual(at.y - 12);
    expect(at.y + CH).toBeLessThanOrEqual(900 - 16);
    expect(overlaps(spot, at.x, at.y)).toBe(false);
  });

  it('keeps the card off a tall card on a phone', () => {
    const { spot, at } = placeCard(box(80, 700, 16, 374), 358, 260, 390, 844);
    expect(at.x).toBeGreaterThanOrEqual(16);
    expect(at.y + 260).toBeLessThanOrEqual(844 - 16);
    expect(at.y).toBeGreaterThanOrEqual(spot.bottom);
  });
});
