import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/errors';
import type * as S from '@/api/schemas.gen';
import type { PublicationRead } from '@/api/publications';
import approvals from '@/api/__fixtures__/approvals.nrc12.json';
import samples from '@/api/__fixtures__/publications.nrc49.json';
import nrc32 from '@/api/__fixtures__/meta_formats.nrc32.json';
import {
  BLOCKED_EXPIRED, actionsFor, approvedAccounts, buildBatch, buildCreate, contentTypeOf, kindOfPost, refusalWord, buildReschedule, publicationBlocked, publicationName, publicationStatus, publishCheckWord, publishProblem, publishableApproval, reconcileProblem, scheduleProblem,
} from './publishRules';

const history = (over: Partial<S.ApprovalHistory['effective']> = {}): S.ApprovalHistory => {
  const h = approvals.history_after_edit.body as unknown as S.ApprovalHistory;
  const first = h.items[0];
  return {
    ...h, items: [{ ...first, decision: 'APPROVE' }, ...h.items.slice(1)],
    effective: { ...h.effective, state: 'APPROVED', approval_id: first.approval_id, decision_version: first.creative_version, fresh: true, stale_reasons: [], next_action: 'DISPATCH', blockers: [], ...over },
  };
};
const pub = (over: Partial<PublicationRead> = {}): PublicationRead => ({ ...(samples.publication_scheduled.body as Omit<PublicationRead, 'batch_id'>), batch_id: null, ...over });
const err = (status: number, code: string, details?: unknown, message = 'Server words.') =>
  new ApiError(status, { code, message, request_id: 'req-abc123', details });

describe('the exact words for an expired approval', () => {
  it('are the agreed sentence', () => {
    expect(BLOCKED_EXPIRED).toBe('Blocked: the approval has expired. Nothing was sent to Meta. Get a new approval.');
  });

  it('are shown for a publication BLOCKED with APPROVAL_NOT_FRESH', () => {
    expect(publicationBlocked(pub({ state: 'BLOCKED', state_code: 'APPROVAL_NOT_FRESH', state_message: 'Something else.' }))).toBe(BLOCKED_EXPIRED);
  });

  it('are shown for a 409 PUBLICATION_NOT_ALLOWED with reason APPROVAL_NOT_FRESH, with its request id', () => {
    const p = publishProblem(err(409, 'PUBLICATION_NOT_ALLOWED', { reason: 'APPROVAL_NOT_FRESH', stale_reasons: ['EXPIRED'] }));
    expect(p.message).toBe(BLOCKED_EXPIRED);
    expect(p.expired).toBe(true);
    expect(p.reference).toBe('req-abc123');
  });

  it('is not claimed for a block with another reason', () => {
    expect(publicationBlocked(pub({ state: 'BLOCKED', state_code: 'SCHEDULE_MISSED', state_message: 'The time passed while publishing was paused.' })))
      .toBe('Blocked: The time passed while publishing was paused. Nothing was sent to Meta.');
    expect(publicationBlocked(pub({ state: 'PUBLISHED' }))).toBeNull();
    expect(publishProblem(err(409, 'PUBLICATION_NOT_ALLOWED', { reason: 'APPROVAL_PLACEMENT_MISMATCH', fields: ['channel_account_id'] })).expired).toBe(false);
  });

  it('says what to do when the kind of post does not fit the draft (CONTENT_TYPE_MISMATCH, API #95)', () => {
    const p = publishProblem(err(409, 'PUBLICATION_NOT_ALLOWED', { reason: 'CONTENT_TYPE_MISMATCH', content_type: 'image', post_format: 'text' }));
    expect(p.message).toBe('Blocked: the kind of post did not fit the draft (a text post goes out as text, and only a text post does). Nothing was sent to Meta. Reload the page, then try again.');
    expect(p.reload).toBe(true);
  });

  it('says the post changed when the approval is stale for another reason', () => {
    const p = publishProblem(err(409, 'PUBLICATION_NOT_ALLOWED', { reason: 'APPROVAL_NOT_FRESH', stale_reasons: ['CONTENT_CHANGED'] }));
    expect(p.expired).toBe(false);
    expect(p.message).toBe('Blocked: the approval no longer covers the post (Content changed since approval). Nothing was sent to Meta. Get a new approval.');
  });
});

describe('publicationStatus: a word and a colour', () => {
  it.each([
    ['QUEUED', 'Queued', 'waiting'], ['SCHEDULED', 'Scheduled', 'brand'], ['VALIDATING', 'Checking', 'brand'], ['SUBMITTING', 'Sending to Meta', 'brand'],
    ['PROCESSING', 'Meta is processing it', 'brand'], ['PUBLISHED', 'Published', 'done'], ['FAILED', 'Failed', 'blocked'],
    ['CANCELLED', 'Cancelled', 'neutral'], ['BLOCKED', 'Blocked', 'blocked'], ['UNKNOWN', 'Outcome unknown', 'waiting'],
  ] as const)('%s is "%s"', (state, word, tone) => {
    expect(publicationStatus(pub({ state }))).toEqual({ word, tone });
  });

  it('a simulated publication says so and is never shown as a real post', () => {
    expect(publicationStatus(pub({ state: 'PUBLISHED', simulated: true, state_code: 'SIMULATED' }))).toEqual({ word: 'Published in the simulator', tone: 'waiting' });
  });
});

describe('actionsFor', () => {
  it.each([
    ['QUEUED', { retry: false, reconcile: false, cancel: true, reschedule: true }],
    ['SCHEDULED', { retry: false, reconcile: false, cancel: true, reschedule: true }],
    ['FAILED', { retry: true, reconcile: false, cancel: true, reschedule: false }],
    ['BLOCKED', { retry: true, reconcile: false, cancel: true, reschedule: false }],
    ['UNKNOWN', { retry: false, reconcile: true, cancel: false, reschedule: false }],
    ['PUBLISHED', { retry: false, reconcile: false, cancel: false, reschedule: false }],
    ['SUBMITTING', { retry: false, reconcile: false, cancel: false, reschedule: false }],
    ['PROCESSING', { retry: false, reconcile: false, cancel: false, reschedule: false }],
    ['CANCELLED', { retry: false, reconcile: false, cancel: false, reschedule: false }],
    // Still being checked, nothing sent: the backend's CANCELLABLE includes VALIDATING (API main e51d4a8).
    ['VALIDATING', { retry: false, reconcile: false, cancel: true, reschedule: false }],
  ] as const)('%s', (state, want) => {
    expect(actionsFor(pub({ state }))).toEqual(want);
  });
});

describe('publishableApproval', () => {
  it('gives the effective approval of a fresh approved post', () => {
    const r = publishableApproval(history());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.approval.manifest_sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('says expired when the approval ran out', () => {
    expect(publishableApproval(history({ state: 'STALE', fresh: false, stale_reasons: ['EXPIRED'], next_action: 'REVIEW' }))).toEqual({ ok: false, reason: 'EXPIRED' });
  });

  it('says changed when the post changed after approval', () => {
    expect(publishableApproval(history({ state: 'STALE', fresh: false, stale_reasons: ['CONTENT_CHANGED'], next_action: 'REVIEW' }))).toEqual({ ok: false, reason: 'CHANGED', stale: ['CONTENT_CHANGED'] });
  });

  it.each(['NOT_REVIEWED', 'REJECTED', 'CHANGES_REQUESTED'] as const)('says not approved for %s', (state) => {
    expect(publishableApproval(history({ state, fresh: false }))).toEqual({ ok: false, reason: 'NOT_APPROVED' });
  });
});

const carousel = nrc32.manifest_carousel_image_not_validated.body as unknown as { manifest: S.ApprovalManifest };

describe('buildCreate and buildReschedule', () => {
  const ok = publishableApproval(history());
  if (!ok.ok) throw new Error('fixture');
  const a = ok.approval;

  it('publish now sends the approval, its hash, the account it covers and no time', () => {
    const b = buildCreate(a, { when: 'now' });
    expect(b).toMatchObject({
      publish_now: true, creative_id: a.creative_id, creative_version: a.creative_version, approval_id: a.approval_id,
      approval_manifest_hash: a.manifest_sha256, channel_account_id: a.manifest.placement.channel_account_id, content_type: 'image', asset_id: a.manifest.asset?.asset_id,
    });
    expect(b.scheduled_local_time).toBeUndefined();
    expect(b.timezone).toBeUndefined();
  });

  it('a later post sends the wall-clock time and the zone, with seconds and no offset', () => {
    const b = buildCreate(a, { when: 'later', localTime: '2026-12-10T09:30', timezone: 'America/New_York' });
    expect(b).toMatchObject({ publish_now: false, scheduled_local_time: '2026-12-10T09:30:00', timezone: 'America/New_York' });
  });

  // NRC-32 (API #100): the approved images go out in their order, and only them.
  it('a manifest with several images is sent as multi_image with those images in order', () => {
    const assets = carousel.manifest.assets ?? [];
    const b = buildCreate({ ...a, manifest: { ...a.manifest, assets } }, { when: 'now' });
    expect(b.content_type).toBe('multi_image');
    expect(b.asset_ids).toEqual(assets.map((x) => x.asset_id));
    expect(b.asset_id).toBeUndefined();
    expect(kindOfPost({ ...a.manifest, assets })).toBe('3 images');
    expect(contentTypeOf(a.manifest)).toBe('image');
  });

  // Joining NRC-32 with API #95: a text post format stays text even if the manifest lists images.
  it('a text post format is sent as text with no images, whatever the manifest lists', () => {
    const assets = carousel.manifest.assets ?? [];
    const text = { ...a.manifest, placement: { ...a.manifest.placement, post_format: 'text' as const }, assets };
    expect(contentTypeOf(text)).toBe('text');
    expect(kindOfPost(text)).toBe('Text post');
    const b = buildCreate({ ...a, manifest: text }, { when: 'now' });
    expect(b.content_type).toBe('text');
    expect(b.asset_id).toBeUndefined();
    expect(b.asset_ids).toBeUndefined();
  });

  it('a multi-image publish to several accounts sends the same images to each', () => {
    const assets = carousel.manifest.assets ?? [];
    const b = buildBatch({ ...a, channel_account_ids: ['acc-a', 'acc-b'], manifest: { ...a.manifest, assets } }, { when: 'now' });
    expect(b).toMatchObject({ content_type: 'multi_image', asset_ids: assets.map((x) => x.asset_id), channel_account_ids: ['acc-a', 'acc-b'] });
  });

  it('marks an account that cannot take several images as not available', () => {
    expect(refusalWord({ reason: 'MEDIA_ITEMS_NOT_SUPPORTED', message: '' })).toMatch(/^Not available/);
    expect(publishCheckWord({ allowed: false, reason: 'CONTENT_TYPE_NOT_AVAILABLE', details: { content_type: 'multi_image' } } as unknown as S.PublishCheckRead)).toMatch(/^Not available/);
  });

  it('a post with no image is a text post with no asset', () => {
    const b = buildCreate({ ...a, manifest: { ...a.manifest, asset: null } }, { when: 'now' });
    expect(b.content_type).toBe('text');
    expect(b.asset_id).toBeUndefined();
  });

  // Dinesh's API #95 (NRC-14): a text post goes out as content_type text with no asset_id.
  it('a text post is sent as text with no asset, by its post format', () => {
    // Even with an asset on the manifest, the post format decides: a text post never sends one.
    const text = { ...a, manifest: { ...a.manifest, placement: { ...a.manifest.placement, post_format: 'text' as const } } };
    const b = buildCreate(text, { when: 'now' });
    expect(b.content_type).toBe('text');
    expect(b.asset_id).toBeUndefined();
  });

  it('reschedule sends only the time fields', () => {
    expect(buildReschedule({ when: 'later', localTime: '2026-12-11T10:00', timezone: 'Europe/London' }))
      .toEqual({ publish_now: false, scheduled_local_time: '2026-12-11T10:00:00', timezone: 'Europe/London' });
    expect(buildReschedule({ when: 'now' })).toEqual({ publish_now: true });
  });
});

describe('scheduleProblem', () => {
  it('asks for a time and a zone when the post is for later', () => {
    expect(scheduleProblem({ when: 'later', localTime: '', timezone: 'UTC' })).toBe('Choose the date and time.');
    expect(scheduleProblem({ when: 'later', localTime: '2026-12-10T09:30', timezone: '' })).toBe('Choose the time zone.');
    expect(scheduleProblem({ when: 'later', localTime: '2026-12-10T09:30', timezone: 'UTC' })).toBeNull();
    expect(scheduleProblem({ when: 'now' })).toBeNull();
  });
});

describe('publishProblem for the other refusals', () => {
  it('412 VERSION_CONFLICT says someone changed it, and asks to reload', () => {
    const p = publishProblem(err(412, 'VERSION_CONFLICT', { current_version: 6 }));
    expect(p.reload).toBe(true);
    expect(p.message).toMatch(/changed this publication first/);
    expect(p.reference).toBe('req-abc123');
  });

  it('428 says the version was missing and asks to reload', () => {
    const p = publishProblem(err(428, 'PRECONDITION_REQUIRED'));
    expect(p.reload).toBe(true);
    expect(p.message).toMatch(/version/);
  });

  it('a 403 is shown as a permission answer', () => {
    expect(publishProblem(err(403, 'FORBIDDEN')).message).toBe('Your account cannot do this.');
  });

  it('PUBLICATION_EXISTS names the publication already made', () => {
    const p = publishProblem(err(409, 'PUBLICATION_EXISTS', { publication_id: 'abc-1' }));
    expect(p.existing).toBe('abc-1');
  });

  it('a state conflict keeps the residual risk', () => {
    const p = publishProblem(err(409, 'PUBLICATION_STATE_CONFLICT', { state: 'PUBLISHED', residual_risk: 'Remove it on the Facebook Page if needed.' }, 'A PUBLISHED publication cannot be cancelled.'));
    expect(p.message).toBe('A PUBLISHED publication cannot be cancelled. Remove it on the Facebook Page if needed.');
    expect(p.reload).toBe(true);
  });

  it('anything else shows the server words', () => {
    expect(publishProblem(err(500, 'SERVER', undefined, 'Boom.')).message).toBe('Boom.');
    expect(publishProblem(new Error('x')).message).toBe('That did not work. Try again.');
  });
});

describe('reconcileProblem', () => {
  it('RECONCILE_NEEDS_REVIEW tells the person to check the Page', () => {
    expect(reconcileProblem(err(409, 'RECONCILE_NEEDS_REVIEW'))).toMatch(/Check the Facebook Page/);
  });
});

describe('publishCheckWord', () => {
  const blocked = (reason: S.DispatchBlock, details: Record<string, unknown> = {}): S.PublishCheckRead => ({ allowed: false, reason, message: 'x', details, authorization: null });

  it('says nothing when the post may go', () => {
    expect(publishCheckWord({ allowed: true, reason: null, message: 'Allowed.', details: {}, authorization: null })).toBeNull();
  });

  it('says why the account cannot take the post, and what to do', () => {
    expect(publishCheckWord(blocked('ACCOUNT_NOT_IN_SET'))).toBe('Blocked: this account is in no social set, so nobody can publish to it. An administrator puts it in a set on the Social sets page.');
    expect(publishCheckWord(blocked('GROUP_PERMISSION_MISSING', { permission: 'view' }))).toBe('Blocked: your access groups can only view this account\'s social set, not publish to it. Ask an administrator to give one of your groups publish on that set.');
    expect(publishCheckWord(blocked('CONTENT_TYPE_NOT_AVAILABLE', { content_type: 'image' }))).toBe('Blocked: this network does not take image posts from this app yet.');
    expect(publishCheckWord(blocked('ACCOUNT_NOT_PUBLISHABLE', { state: 'EXPIRED' }))).toBe('Blocked: the account cannot publish now (EXPIRED). An administrator reconnects it on the Connected accounts page.');
  });
});

describe('publicationName', () => {
  it('names a post by its kind and the first 8 characters of a long id, so a row is readable', () => {
    expect(publicationName({ creative_id: 'a63ebf4b-9b5f-455a-97fd-f750029b454b', creative_version: 1, content_type: 'image' })).toBe('Image post a63ebf4b · version 1');
  });

  it('keeps a short id whole', () => {
    expect(publicationName({ creative_id: 'sim-cr-0003', creative_version: 2, content_type: 'text' })).toBe('Text post sim-cr-0003 · version 2');
  });

  it('uses the same words as the Connected accounts page for every kind of post', () => {
    const name = (content_type: S.ContentType) => publicationName({ creative_id: 'x', creative_version: 1, content_type });
    expect(name('multi_image')).toBe('Several images post x · version 1');
    expect(name('short_video')).toBe('Short video post x · version 1');
  });
});

describe('one publish to several accounts (NRC-68, API #93)', () => {
  const ok = publishableApproval(history());
  if (!ok.ok) throw new Error('fixture');
  const one = ok.approval;
  const both = {
    ...one, channel_account_ids: ['acc-a', 'acc-b'],
    manifest: { ...one.manifest, placement: { ...one.manifest.placement, channel_account_id: null, channel_accounts: [{ channel_account_id: 'acc-a', channel: 'facebook' as const }, { channel_account_id: 'acc-b', channel: 'facebook' as const }] } },
  };

  it('reads the approved accounts from the decision, else from the manifest, in order', () => {
    expect(approvedAccounts(both)).toEqual(['acc-a', 'acc-b']);
    expect(approvedAccounts({ ...both, channel_account_ids: undefined })).toEqual(['acc-a', 'acc-b']);
    expect(approvedAccounts(one)).toEqual([one.manifest.placement.channel_account_id]);
  });

  it('sends the publish body with the account list instead of one account, less the ones left out', () => {
    const b = buildBatch(both, { when: 'now' });
    expect(b).toMatchObject({ publish_now: true, approval_id: one.approval_id, approval_manifest_hash: one.manifest_sha256, channel_account_ids: ['acc-a', 'acc-b'] });
    expect(b).not.toHaveProperty('channel_account_id');
    expect(buildBatch(both, { when: 'now' }, ['acc-a']).channel_account_ids).toEqual(['acc-b']);
    expect(() => buildBatch(both, { when: 'now' }, ['acc-a', 'acc-b'])).toThrow();
  });

  it('says why an account was refused: the API\'s words first, plain words when it sent none', () => {
    expect(refusalWord({ reason: 'ACCOUNT_NOT_COVERED', message: 'Server words.' })).toBe('Server words.');
    expect(refusalWord({ reason: 'ACCOUNT_NOT_COVERED', message: ' ' })).toBe('The approval does not cover this account.');
    expect(refusalWord({ reason: 'APPROVAL_NOT_FRESH', message: 'x' })).toBe(BLOCKED_EXPIRED);
    expect(refusalWord({ reason: 'SOMETHING_NEW', message: '' })).toBe('This account cannot take the post.');
  });
});
