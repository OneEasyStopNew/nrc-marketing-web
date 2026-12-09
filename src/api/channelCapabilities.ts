import { z } from 'zod';
import { http } from './http';
import * as S from './schemas.gen';

/**
 * What each network's API allows, and the publish check (NRC-31, in API main). The registry is
 * one versioned record per network with its evidence; a network listed there does not mean an
 * account can publish, so the Publish page asks the publish check for its account. Scheduling
 * runs the same check again, and so does sending.
 */

/**
 * NRC-31 (Dinesh's API branch feature/NRC-31-channel-states, not merged yet): each channel also says
 * whether publishing works (ready, waiting for the platform's approval, or not built) and why, and X
 * joins the list. Read leniently: the network is any name (a new one such as "x" must not break the
 * page), and an API before NRC-31 reads as "not reported" (null).
 */
export const ChannelStatus = z.enum(['ready', 'waiting_for_platform_approval', 'not_built']);
export type ChannelStatus = z.infer<typeof ChannelStatus>;
const ChannelCapability = S.CapabilityRecord.extend({
  network: z.string(),
  status: ChannelStatus.nullable().catch(null).default(null),
  publishing_available: z.boolean().nullable().default(null),
  status_reason: z.string().nullable().default(null),
  publishable_content_types: z.array(z.string()).default([]),
});
const Registry = z.object({ items: z.array(ChannelCapability) });
export type ChannelCapability = z.infer<typeof ChannelCapability>;
export type CapabilityRecord = S.CapabilityRecord;
export type ContentType = S.ContentType;
export type PublishCheckRead = S.PublishCheckRead;
export type DispatchBlock = S.DispatchBlock;

export const channelCapabilitiesApi = {
  registry: async (signal?: AbortSignal): Promise<{ items: ChannelCapability[] }> => http.get('/channel-capabilities', Registry, { signal }),
  /** May the caller publish this kind of content, for this study, to this account now? Reads only. */
  publishCheck: async (body: S.PublishCheckRequest): Promise<S.PublishCheckRead> => http.post('/publish-checks', S.PublishCheckRead, body),
};
