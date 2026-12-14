import { describe, expect, it } from 'vitest';
import fixture from '@/api/__fixtures__/videoModels.nrc10.json';
import { VideoModelList } from '@/api/videoModels';
import {
  EMPTY_VIDEO_CHOICE, chosenVideoModel, estimateUsd, lengthsFor, maxUnderCap, modelForResolution, offersSound, overCap, resolutionsOf, settle, shapeLabel, shapesFor, usd,
  videoChoiceToRequest,
} from './videoChoiceRules';

/** Firoz's API PR #108 sample (not merged): Kling 3.0 Std (default, 3–15 s, sound), Wan 2.6 (5/10/15 s, silent), Kling 2.6 Pro (5/10 s, sound). */
const LIST = VideoModelList.parse(fixture.video_models.body);
const [KLING3, WAN, KLING26] = LIST.items;
if (!KLING3 || !WAN || !KLING26) throw new Error('The PR #108 sample changed');

describe('video choice rules', () => {
  it('starts on the default model', () => {
    expect(chosenVideoModel(EMPTY_VIDEO_CHOICE, LIST.items)?.label).toBe('Kling 3.0 Std');
    expect(chosenVideoModel({ ...EMPTY_VIDEO_CHOICE, model: WAN.model }, LIST.items)?.label).toBe('Wan 2.6');
  });

  it('offers every second of a range, and only the listed lengths of a fixed list', () => {
    expect(lengthsFor(KLING3)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(lengthsFor(WAN)).toEqual([5, 10, 15]);
  });

  it('offers the model shapes tall, square, wide', () => {
    expect(shapesFor(KLING3)).toEqual(['9:16', '1:1', '16:9']);
    expect(shapeLabel('9:16')).toBe('Tall 9:16');
  });

  it('lists each resolution once, lowest first, and picks a model that makes it', () => {
    expect(resolutionsOf(LIST.items)).toEqual(['720p', '1080p']);
    expect(modelForResolution('1080p', KLING3, LIST.items)?.label).toBe('Kling 2.6 Pro');
    expect(modelForResolution('720p', WAN, LIST.items)?.label).toBe('Wan 2.6');
    expect(modelForResolution('720p', KLING26, LIST.items)?.label).toBe('Kling 3.0 Std');
    expect(modelForResolution('4k', KLING3, LIST.items)).toBeUndefined();
  });

  it('offers sound only on models with an audio switch', () => {
    expect(offersSound(KLING3)).toBe(true);
    expect(offersSound(WAN)).toBe(false);
  });

  it('never keeps an input the new model refuses', () => {
    const picked = { model: KLING3.model, seconds: 7, sound: true, shape: '16:9' };
    expect(settle(picked, WAN)).toEqual({ model: WAN.model, seconds: 5, sound: false, shape: '16:9' });
    expect(settle({ ...picked, seconds: 10 }, KLING26)).toEqual({ model: KLING26.model, seconds: 10, sound: true, shape: '16:9' });
  });

  it('estimates from the price per second, with or without sound', () => {
    expect(usd(estimateUsd(KLING3, 5, false))).toBe('$0.36');
    expect(usd(estimateUsd(KLING3, 5, true))).toBe('$0.54');
    expect(usd(estimateUsd(WAN, 10, true))).toBe('$0.75');
  });

  it('flags a clip over the per-clip cap', () => {
    expect(overCap(LIST, KLING3, 15, true)).toBe(false);
    expect(overCap({ max_cost_usd_per_clip: '1.00' }, KLING3, 15, true)).toBe(true);
    expect(maxUnderCap(KLING26, true)).toBe(10);
  });

  it('builds the job request from a whole choice', () => {
    expect(videoChoiceToRequest(EMPTY_VIDEO_CHOICE, LIST)).toEqual({ model: KLING3.model, duration_seconds: 3, aspect_ratio: '9:16', audio: false });
    expect(videoChoiceToRequest({ model: WAN.model, seconds: 10, sound: true, shape: '1:1' }, LIST)).toEqual({ model: WAN.model, duration_seconds: 10, aspect_ratio: '1:1', audio: false });
    expect(videoChoiceToRequest(EMPTY_VIDEO_CHOICE, undefined)).toBeNull();
    expect(videoChoiceToRequest({ model: KLING3.model, seconds: 15, sound: true, shape: '9:16' }, { ...LIST, max_cost_usd_per_clip: '1.00' })).toBeNull();
  });
});
