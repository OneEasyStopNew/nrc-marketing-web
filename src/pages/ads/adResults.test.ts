import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/errors';
import { adRunProblem, clickRate, enrolledWords, syncedDays } from './adRunRules';

/** NRC-54 (Dinesh, 10 Dec): until recruitment is live the API answers NOT_REPORTED; never show 0. */
describe('enrolled', () => {
  const live = 'Shown once recruitment is live';
  it('says it comes once recruitment is live while nothing is reported', () => {
    expect(enrolledWords({ status: 'NOT_REPORTED', enrolled: null })).toBe(live);
  });

  it('says the same when the API sends no recruitment figures at all', () => {
    expect(enrolledWords(undefined)).toBe(live);
  });

  it('shows the count once it is reported, 0 included', () => {
    expect(enrolledWords({ status: 'REPORTED', enrolled: 1234 })).toBe('1,234');
    expect(enrolledWords({ status: 'REPORTED', enrolled: 0 })).toBe('0');
  });

  it('never shows an empty reported count as 0', () => {
    expect(enrolledWords({ status: 'REPORTED', enrolled: null })).toBe(live);
  });
});

/** NRC-63 on API PR #86: the results figures and the apply-link refusals. */
describe('ad results words', () => {
  it('shows the click rate with one decimal, and a dash before any impression', () => {
    expect(clickRate(31, 2200)).toBe('1.4%');
    expect(clickRate(0, 0)).toBe('–');
  });

  it('names the synced days, one day when they are the same, nothing before a sync', () => {
    expect(syncedDays('2026-12-10', '2026-12-11')).toBe('10 Dec to 11 Dec');
    expect(syncedDays('2026-12-10', '2026-12-10')).toBe('10 Dec');
    expect(syncedDays(null, null)).toBeNull();
  });
});

describe('apply link refusals', () => {
  it.each([
    ['APPLY_LINK_NOT_ALLOWED', 'This apply link is not on an allowed site'],
    ['APPLY_LINK_NEEDS_IMAGE_POST', 'A post with its own link must be text or one image to run as a link ad'],
    ['MEDIA_STORAGE_UNAVAILABLE', 'The post image could not be read for Meta'],
  ])('%s has its own title and keeps the server words', (code, title) => {
    const p = adRunProblem(new ApiError(409, { code, message: 'Server words.', request_id: 'req-1' }));
    expect(p).toMatchObject({ title, text: 'Server words.', reference: 'req-1' });
  });
});
