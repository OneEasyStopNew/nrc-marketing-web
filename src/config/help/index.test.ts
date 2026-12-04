import { describe, expect, it } from 'vitest';
import { tourStepsFor } from './index';

/** Which tour a page gets: the most specific address wins, so a page under a list can have its own. */
const targets = (path: string, roles: Parameters<typeof tourStepsFor>[1] = ['publisher']) => tourStepsFor(path, roles).map((s) => s.target);

describe('tourStepsFor', () => {
  it('the Publications list has its own tour: the pause control for publishers, the filters and the list', () => {
    expect(targets('/marketing/publications')).toEqual(['publishing-controls', 'publication-filters', 'publication-list', 'guide']);
  });

  it('a reader without publishing rights does not get the pause step', () => {
    expect(targets('/marketing/publications', ['reviewer'])).toEqual(['publication-filters', 'publication-list', 'guide']);
  });

  it('the planner under it gets the planner tour, not the list tour', () => {
    expect(targets('/marketing/publications/planner')).toEqual(['schedule-post', 'publication-tabs', 'publication-list', 'guide']);
  });

  it('one publication still uses the list tour', () => {
    expect(targets('/marketing/publications/item/abc')[0]).toBe('publishing-controls');
  });
});
