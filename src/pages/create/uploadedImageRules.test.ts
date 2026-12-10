import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/errors';
import type { MediaItem } from '@/api/assets';
import { adjustmentsText, attachProblem, attachableUploads, canUseUpload } from './uploadedImageRules';

const item = (over: Partial<MediaItem>): MediaItem => ({
  asset_id: 'a', creative_id: null, creative_version: null, origin: 'uploaded', study_id: 's1', name: 'hall.png', mime_type: 'image/png',
  width_px: 1080, height_px: 1080, size_bytes: 1, created_at: '2026-12-01T00:00:00Z', created_by: 'u', created_by_name: null,
  download_url: null, download_url_expires_at: null, ...over,
});

describe('canUseUpload', () => {
  it('offers it on Instagram feed drafts only', () => {
    expect(canUseUpload({ channel: 'instagram', post_format: 'feed_image' })).toBe(true);
    expect(canUseUpload({ channel: 'facebook', post_format: 'feed_image' })).toBe(false);
    expect(canUseUpload({ channel: 'instagram', post_format: 'story_image' })).toBe(false);
  });
});

describe('attachableUploads', () => {
  it('keeps uploaded images of the draft study that are still in the library', () => {
    const rows = [
      item({ asset_id: 'ok' }),
      item({ asset_id: 'other-study', study_id: 's2' }),
      item({ asset_id: 'generated', origin: 'generated' }),
      item({ asset_id: 'video', mime_type: 'video/mp4' }),
      item({ asset_id: 'removed', archived: { archived_at: '2026-12-01T00:00:00Z', archived_by: 'u', reason: null } }),
    ];
    expect(attachableUploads(rows, 's1').map((m) => m.asset_id)).toEqual(['ok']);
  });
});

describe('attachProblem', () => {
  const err = (status: number, code: string, details?: unknown) => new ApiError(status, { code, message: 'server words', details });
  it('says what to do for each refusal', () => {
    expect(attachProblem(err(412, 'VERSION_CONFLICT'))).toMatch(/changed since you opened it/);
    expect(attachProblem(err(409, 'ASSET_ARCHIVED'))).toMatch(/Restore it on the Media page/);
    expect(attachProblem(err(409, 'MEDIA_ATTACH_NOT_SUPPORTED'))).toMatch(/Instagram feed posts only/);
    expect(attachProblem(err(404, 'NOT_FOUND'))).toMatch(/not an upload of this study/);
    expect(attachProblem(err(422, 'MEDIA_NOT_CONVERTIBLE', { reason: 'MEDIA_TOO_SMALL' }))).toMatch(/at least 80 px wide/);
    expect(attachProblem(err(422, 'MEDIA_NOT_CONVERTIBLE', { reason: 'MEDIA_CORRUPT' }))).toMatch(/cannot be read/);
  });
  it('falls back to the server words', () => {
    expect(attachProblem(err(500, 'SOMETHING'))).toBe('server words');
  });
});

describe('adjustmentsText', () => {
  it('says in words what making the Instagram copy changed', () => {
    expect(adjustmentsText([])).toBe('Instagram takes it as it is; only the file type changed.');
    expect(adjustmentsText(['padded', 'downscaled'])).toBe('Changed for Instagram: white bars added so nothing is cropped, made smaller.');
  });
});
