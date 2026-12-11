import { describe, expect, it } from 'vitest';
import type { ApprovalManifestRead } from '@/api/approvals';
import type { MediaItem } from '@/api/assets';
import fx from '@/api/__fixtures__/meta_formats.nrc32.json';
import { imageCheck, listableImages, listProblem, sameList } from './multiImageRules';

/** "Images in this post" (NRC-32, API #100): the manifest sample is #100's own, copied unchanged. */

const manifest = fx.manifest_carousel_image_not_validated.body as unknown as ApprovalManifestRead;
const [first, second, third] = fx.media_items_set.body.asset_ids;

describe('imageCheck', () => {
  it('reads each image\'s own run from the manifest', () => {
    expect(imageCheck(manifest, first, true)).toMatchObject({ word: 'Passed', tone: 'done', runId: '4d6f8a0b-5e7a-4c9b-8d1f-9b1c3d5e7f79', blockers: [] });
    expect(imageCheck(manifest, third, true)).toMatchObject({ word: 'Passed', tone: 'done' });
  });

  it('names an image with no check, and what blocks it', () => {
    expect(imageCheck(manifest, second, true)).toEqual({ word: 'Not checked', tone: 'neutral', blockers: ['This image has no stored validation under the active policy.'] });
  });

  it('says an image is not saved before the list is saved, and nothing while the manifest loads', () => {
    expect(imageCheck(manifest, 'new', false)).toEqual({ word: 'Not saved', tone: 'neutral', blockers: [] });
    expect(imageCheck(undefined, first, true)).toBeNull();
  });

  it('a run with no outcome yet is still checking; a failed one is failed', () => {
    const runs = manifest.manifest.validation_runs.map((r) => (r.asset_id === first ? { ...r, outcome: null } : r.asset_id === third ? { ...r, outcome: 'FAIL' as const } : r));
    const m = { ...manifest, manifest: { ...manifest.manifest, validation_runs: runs } };
    expect(imageCheck(m, first, true)?.word).toBe('Checking');
    expect(imageCheck(m, third, true)?.tone).toBe('blocked');
  });
});

describe('listableImages', () => {
  const item = (patch: Partial<MediaItem>): MediaItem => ({
    asset_id: 'a', creative_id: 'draft', creative_version: 2, origin: 'generated', study_id: null, name: null, authorization: null,
    mime_type: 'image/jpeg', kind: 'image', width_px: 1080, height_px: 1350, video: null, size_bytes: 1, created_at: '2026-12-01T00:00:00Z',
    created_by: 'u', created_by_name: null, download_url: null, download_url_expires_at: null, archived: null, ...patch,
  });
  const draft = { id: 'draft', version: 2, study_id: 'study', channel: 'instagram' };

  it('keeps the version\'s own images and Instagram copies', () => {
    const items = [item({ asset_id: 'gen' }), item({ asset_id: 'copy', origin: 'converted' }), item({ asset_id: 'old', creative_version: 1 }), item({ asset_id: 'other', creative_id: 'x' })];
    expect(listableImages(items, draft).map((m) => m.asset_id)).toEqual(['gen', 'copy']);
  });

  it('takes study uploads on Facebook only, and never removed files or videos', () => {
    const up = item({ asset_id: 'up', origin: 'uploaded', creative_id: null, creative_version: null, study_id: 'study' });
    expect(listableImages([up], draft)).toEqual([]);
    expect(listableImages([up], { ...draft, channel: 'facebook' }).map((m) => m.asset_id)).toEqual(['up']);
    expect(listableImages([item({ archived: { archived_at: '2026-12-01T00:00:00Z' } as unknown as MediaItem['archived'] })], draft)).toEqual([]);
    expect(listableImages([item({ mime_type: 'video/mp4' })], draft)).toEqual([]);
  });
});

describe('listProblem and sameList', () => {
  const rule = { network: 'instagram', min: 2, max: 10 };
  it('asks for at least the minimum and at most the maximum', () => {
    expect(listProblem(['a'], rule)).toBe('Choose at least 2 images.');
    expect(listProblem([], rule)).toBe('Choose at least 2 images.');
    expect(listProblem(Array.from({ length: 11 }, (_, i) => `${i}`), rule)).toBe('Choose at most 10 images.');
    expect(listProblem(['a', 'b'], rule)).toBeNull();
  });
  it('sees a new order as a change', () => {
    expect(sameList(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameList(['a', 'b'], ['b', 'a'])).toBe(false);
  });
});
