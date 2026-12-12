import { describe, expect, it } from 'vitest';
import * as S from './schemas.gen';
import { ContextWireSchema } from './session';
import { TextSetRead } from './textSets';
import { publishProblem } from '@/pages/publications/publishRules';
import { eventText } from '@/pages/socialSets/socialSetRules';
import { ApiError } from './errors';
import approvals from './__fixtures__/approvals.nrc12.json';
import textSets from './__fixtures__/textSets.nrc7.json';
import video from './__fixtures__/videoFormat.pr110.json';
import batches from './__fixtures__/publicationBatches.pr93.json';
import metaFormats from './__fixtures__/metaFormats.pr117.json';
import channelAccounts from './__fixtures__/channelAccounts.nrc13.json';

/**
 * Words the API adds as it grows (new roles, permissions, channels, post formats and reasons) must
 * never fail a whole answer: an admin who gains a new permission must still get in. The API PRs'
 * own sample answers are copied here unchanged: #110 (contracts/examples/nrc9-video-format.json),
 * #93 (publication_batches.json) and #117 (meta_formats.json).
 */

const membership = (roles: string[], capabilities: string[]) => ({ tenant_id: 't1', tenant_name: 'NRC (sample)', roles, capabilities, one_person_mode: false, acts_alone: false });

const formatOption = (channel: string, post_format: string) => ({
  channel, post_format, aspect_ratio: '1:1', width_px: 1080, height_px: 1080, link_fields: [], refused_fields: [], mime_type: 'image/png',
});

const context = (post_formats: unknown[]) => ({
  ...membership(['admin'], ['creative:read', 'policy_alert:manage']),
  studies: [], languages: ['en'], post_formats, call_to_actions: [], active_policy: null,
});

describe('words the API adds', () => {
  it('signs in a person whose role or permissions are new (API #124 operator, #126 policy_alert:manage)', () => {
    const me = S.MeRead.safeParse({
      sub: 'u1', username: 'sample',
      memberships: [membership(['admin', 'operator', 'astronaut'], ['membership:manage', 'policy_alert:manage', 'job:operate', 'made:up'])],
    });
    expect(me.success).toBe(true);
    // Known words are kept; a word this web has never heard of is left out, never a failed sign-in.
    expect(me.data?.memberships[0].roles).toEqual(['admin', 'operator']);
    expect(me.data?.memberships[0].capabilities).toEqual(['membership:manage', 'policy_alert:manage', 'job:operate']);
  });

  it('offers only the formats Create post can make, and skips a new format or channel (API #110 short_video)', () => {
    const c = ContextWireSchema.safeParse(context([
      formatOption('facebook', 'feed_image'), formatOption('instagram', 'story_image'),
      formatOption('instagram', 'short_video'), formatOption('tiktok', 'feed_image'), formatOption('facebook', 'hologram'),
    ]));
    expect(c.success).toBe(true);
    expect(c.data?.post_formats.map((f) => `${f.channel}|${f.post_format}`)).toEqual(['facebook|feed_image', 'instagram|story_image']);
    expect(c.data?.capabilities).toContain('policy_alert:manage');
  });

  // The PR samples' manifests also carry changes outside these words (#93's approval-manifest-v2, and no
  // gap_acknowledgements_required), so their blockers are read on their own, and a whole manifest
  // comes from this web's own approvals sample.
  it('reads the video blockers of API #110 and keeps their codes', () => {
    const blockers = [...video.manifest_reel_video_missing.body.blockers, ...video.manifest_reel_video_not_validated.body.blockers];
    const codes = blockers.map((b) => S.ApprovalBlocker.parse(b).code);
    expect(codes).toEqual(['VIDEO_MISSING', 'VIDEO_NOT_VALIDATED']);
    expect(video.manifest_reel_video_missing.body.manifest.placement.post_format).toBe('short_video');
    expect(S.PostFormat.safeParse('short_video').success).toBe(true);
    // A video blocker names input_kind "video", which this web cannot check yet: kept as its text.
    expect(blockers.map((b) => S.ApprovalBlocker.parse(b).input_kind)).toEqual([null, 'video']);
  });

  it('reads the several-account blockers of API #93 and keeps their codes', () => {
    const blockers = [...batches.manifest_blocked_channel_rules.body.blockers, ...batches.manifest_blocked_facebook_draft_to_instagram.body.blockers];
    expect(blockers.map((b) => S.ApprovalBlocker.parse(b).code)).toEqual(['CHANNEL_RULES_NOT_CHECKED', 'ACCOUNT_FORMAT_NOT_SUPPORTED']);
  });

  it('keeps a blocker it does not know, with its message, so the post still cannot be approved', () => {
    const body = structuredClone(approvals.manifest_blocked.body) as { blockers: { code: string; message: string }[] };
    body.blockers[0] = { ...body.blockers[0], code: 'SOMETHING_NEW', message: 'A reason the API added later.' };
    const m = S.ApprovalManifestRead.safeParse(body);
    expect(m.success).toBe(true);
    expect(m.data?.blockers).toHaveLength(1);
    expect(m.data?.blockers[0]).toMatchObject({ code: 'SOMETHING_NEW', message: 'A reason the API added later.' });
  });

  it('reads the new suggestion failures of API #115, and one it does not know', () => {
    for (const failure of ['VALIDATION_COST_LIMIT', 'VALIDATION_DAILY_BUDGET_REACHED', 'SOMETHING_NEW']) {
      const body = structuredClone(textSets.text_set_fail_with_suggestion.body) as { suggestions: { failure: string | null } };
      body.suggestions.failure = failure;
      expect(TextSetRead.safeParse(body).success, failure).toBe(true);
    }
  });

  it('names a history entry it knows (API #107) and says one it does not in plain words', () => {
    const names = { set: () => null, group: () => null, account: () => 'Doral Page' };
    const entry = (action: string) => S.AccessEventRead.parse({
      id: 'e1', occurred_at: '2026-12-11T10:00:00Z', actor: null, action, social_set_id: null, group_id: null, account_id: 'a1', subject_sub: null, details: {},
    });
    expect(eventText(entry('ACCOUNT_DATA_DELETED'), names)).toBe("Doral Page: its data was deleted at the network's request");
    expect(eventText(entry('SOMETHING_NEW'), names)).toBe('Something new');
  });

  it('says plainly why a Story of a feed approval was refused (API #117)', () => {
    const answer = metaFormats.error_story_of_a_feed_approval;
    const e = new ApiError(answer.status, answer.body);
    expect(publishProblem(e).message).toMatch(/^Blocked: the approval is for another post format \(feed or Story\)\. Nothing was sent to Meta\./);
  });

  it('lists an X account (API main, NRC-31) and one on a channel it does not know, instead of failing the list', () => {
    const [sample] = channelAccounts.channel_accounts.body.items;
    const page = S.ChannelAccountPage.safeParse({
      items: [sample, { ...sample, id: 'x-1', channel: 'x' }, { ...sample, id: 'new-1', channel: 'bluesky' }],
      next_cursor: null,
    });
    expect(page.success).toBe(true);
    // Each channel is kept as its text, so the screen can name X and show an unknown one as it is.
    expect(page.data?.items.map((a) => a.channel)).toEqual([sample.channel, 'x', 'bluesky']);
    expect(S.AccountChannel.safeParse('x').success).toBe(true);
  });
});
