import { http } from './http';
import * as S from './schemas.gen';

/**
 * What each network's API allows, and the publish check (NRC-31, in API main). The registry is
 * one versioned record per network with its evidence; a network listed there does not mean an
 * account can publish, so the Publish page asks the publish check for its account. Scheduling
 * runs the same check again, and so does sending.
 */

export type CapabilityRecord = S.CapabilityRecord;
export type ContentType = S.ContentType;
export type PublishCheckRead = S.PublishCheckRead;
export type DispatchBlock = S.DispatchBlock;

export const channelCapabilitiesApi = {
  registry: async (signal?: AbortSignal): Promise<S.CapabilityRegistryRead> => http.get('/channel-capabilities', S.CapabilityRegistryRead, { signal }),
  /** May the caller publish this kind of content, for this study, to this account now? Reads only. */
  publishCheck: async (body: S.PublishCheckRequest): Promise<S.PublishCheckRead> => http.post('/publish-checks', S.PublishCheckRead, body),
};
