import { describe, expect, it } from 'vitest';
import { countLabel, fileLimit, kindOf, planAdd } from './uploadRules';

describe('kindOf', () => {
  it('reads images and videos, and refuses anything else', () => {
    expect(kindOf('image/png')).toBe('image');
    expect(kindOf('video/mp4')).toBe('video');
    expect(kindOf('application/pdf')).toBeNull();
    expect(kindOf('')).toBeNull();
  });
});

describe('planAdd', () => {
  it('adds images while there is room', () => {
    expect(planAdd([], ['image', 'image'])).toEqual({ accepted: [0, 1], replaces: null, notes: [] });
  });

  it('skips files that are not images or videos, and says how many', () => {
    const plan = planAdd([], ['image', null, null]);
    expect(plan.accepted).toEqual([0]);
    expect(plan.notes).toEqual(['2 files were skipped: only images and videos are accepted.']);
  });

  it('stops at 10 images and says how many were left out', () => {
    const plan = planAdd(Array(9).fill('image'), ['image', 'image', 'image']);
    expect(plan.accepted).toEqual([0]);
    expect(plan.notes).toEqual(['2 images were not added: the limit is 10 images.']);
  });

  it('takes only the first video, which replaces the images already there', () => {
    const plan = planAdd(['image', 'image'], ['video', 'image', 'video']);
    expect(plan.accepted).toEqual([0]);
    expect(plan.replaces).toBe('images');
    expect(plan.notes).toEqual(['A post takes one video or up to 10 images, so only the first video was added.']);
  });

  it('lets new images replace a video', () => {
    expect(planAdd(['video'], ['image', 'image'])).toEqual({ accepted: [0, 1], replaces: 'video', notes: [] });
  });

  it('lets a new video replace the old one', () => {
    expect(planAdd(['video'], ['video'])).toEqual({ accepted: [0], replaces: 'video', notes: [] });
  });

  it('adds nothing when nothing usable was chosen', () => {
    expect(planAdd(['image'], [null])).toEqual({ accepted: [], replaces: null, notes: ['1 file was skipped: only images and videos are accepted.'] });
  });
});

describe('planAdd for a one-file post (feed image)', () => {
  it('takes the first usable file and says the rest were left out', () => {
    expect(planAdd([], ['image', 'image'], 1)).toEqual({
      accepted: [0], replaces: null, notes: ['A feed post takes one image or one video, so only the first file was used.'],
    });
  });

  it('replaces the file already there', () => {
    expect(planAdd(['image'], ['image'], 1)).toEqual({ accepted: [0], replaces: 'images', notes: [] });
    expect(planAdd(['image'], ['video'], 1)).toEqual({ accepted: [0], replaces: 'images', notes: [] });
    expect(planAdd(['video'], ['image'], 1)).toEqual({ accepted: [0], replaces: 'video', notes: [] });
  });
});

describe('fileLimit', () => {
  it('lets a feed image post hold one file', () => {
    expect(fileLimit('feed_image')).toBe(1);
  });
});

describe('countLabel', () => {
  it('counts images out of 10, or names the one video', () => {
    expect(countLabel([])).toBe('');
    expect(countLabel(['image', 'image', 'image'])).toBe('3 of 10 images');
    expect(countLabel(['video'])).toBe('1 video');
  });
});
