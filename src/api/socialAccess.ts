import { z } from 'zod';
import { ApiError } from './errors';
import { http, request } from './http';
import * as S from './schemas.gen';

/**
 * Social sets and access groups (NRC-31, screen NRC-58, in API main). A social set is a brand
 * or region group of connected accounts; an access group is a list of members with view or
 * publish on some sets. Tenant administrators manage both; the API decides who sees what. These
 * calls send only the tenant header: none of them takes an Idempotency-Key.
 */

export type SocialSetRead = S.SocialSetRead;
export type SocialSetPage = S.SocialSetPage;
export type AccessGroupRead = S.AccessGroupRead;
export type AccessGroupDetail = S.AccessGroupDetail;
export type SetPermission = S.SetPermission;
export type SetAccountBinding = S.SetAccountBinding;
export type SocialLimitsRead = S.SocialLimitsRead;
export type AccessEventRead = S.AccessEventRead;

/** Narrows the history to one account, set or group. */
export interface EventFilter { account_id?: string; social_set_id?: string; group_id?: string }

export interface PageQuery { cursor?: string; limit?: number }

const isSafeId = (id: string): boolean => id.trim() !== '' && !id.includes('/') && !id.includes('\\') && !id.includes('..');
const idOf = (id: string): string => {
  if (!isSafeId(id)) throw new ApiError(404);
  return encodeURIComponent(id);
};
const NO_CONTENT = z.undefined();

export const socialSetsApi = {
  /** The sets the caller can see, with the caller's permission on each (null = administrator, sees all). */
  list: async (q: PageQuery = {}, signal?: AbortSignal): Promise<S.SocialSetPage> =>
    http.get('/social-sets', S.SocialSetPage, { query: { cursor: q.cursor, limit: q.limit }, signal }),
  get: async (setId: string, signal?: AbortSignal): Promise<S.SocialSetRead> => http.get(`/social-sets/${idOf(setId)}`, S.SocialSetRead, { signal }),
  create: async (body: S.SocialSetCreate): Promise<S.SocialSetRead> => http.post('/social-sets', S.SocialSetRead, body),
  update: async (setId: string, body: S.SocialSetUpdate): Promise<S.SocialSetRead> => http.patch(`/social-sets/${idOf(setId)}`, S.SocialSetRead, body),

  /** The connected accounts in one set. */
  accounts: async (setId: string, q: PageQuery = {}, signal?: AbortSignal): Promise<S.ChannelAccountPage> =>
    http.get(`/social-sets/${idOf(setId)}/accounts`, S.ChannelAccountPage, { query: { cursor: q.cursor, limit: q.limit }, signal }),
  /** Puts an account in this set. An account is in one set only, so it moves out of its current one (`moved_from`). */
  addAccount: async (setId: string, accountId: string): Promise<S.SetAccountBinding> =>
    request('PUT', `/social-sets/${idOf(setId)}/accounts/${idOf(accountId)}`, S.SetAccountBinding),
  removeAccount: async (setId: string, accountId: string): Promise<undefined> =>
    request('DELETE', `/social-sets/${idOf(setId)}/accounts/${idOf(accountId)}`, NO_CONTENT),
};

export const accessGroupsApi = {
  list: async (q: PageQuery = {}, signal?: AbortSignal): Promise<S.AccessGroupPage> =>
    http.get('/access-groups', S.AccessGroupPage, { query: { cursor: q.cursor, limit: q.limit }, signal }),
  /** One group with its members and its grants. */
  get: async (groupId: string, signal?: AbortSignal): Promise<S.AccessGroupDetail> => http.get(`/access-groups/${idOf(groupId)}`, S.AccessGroupDetail, { signal }),
  create: async (body: S.AccessGroupCreate): Promise<S.AccessGroupRead> => http.post('/access-groups', S.AccessGroupRead, body),
  update: async (groupId: string, body: S.AccessGroupUpdate): Promise<S.AccessGroupRead> => http.patch(`/access-groups/${idOf(groupId)}`, S.AccessGroupRead, body),

  /** Adds an active member of the organisation, by user id. */
  addMember: async (groupId: string, userSub: string): Promise<S.GroupMemberRead> =>
    request('PUT', `/access-groups/${idOf(groupId)}/members/${idOf(userSub)}`, S.GroupMemberRead),
  removeMember: async (groupId: string, userSub: string): Promise<undefined> =>
    request('DELETE', `/access-groups/${idOf(groupId)}/members/${idOf(userSub)}`, NO_CONTENT),

  /** Gives the group view or publish on a set (replaces what it had there). */
  grant: async (groupId: string, setId: string, permission: S.SetPermission): Promise<S.GroupGrantRead> =>
    request('PUT', `/access-groups/${idOf(groupId)}/grants/${idOf(setId)}`, S.GroupGrantRead, { body: { permission } }),
  revoke: async (groupId: string, setId: string): Promise<undefined> =>
    request('DELETE', `/access-groups/${idOf(groupId)}/grants/${idOf(setId)}`, NO_CONTENT),
};

export const socialAdminApi = {
  /** Configured limits (null = none set), usage, and every limit the organisation is over. Nothing over a limit is deleted. */
  limits: async (signal?: AbortSignal): Promise<S.SocialLimitsRead> => http.get('/social-limits', S.SocialLimitsRead, { signal }),
  /** History of sets, groups, grants, connections and publish checks, newest first. */
  events: async (q: PageQuery & EventFilter = {}, signal?: AbortSignal): Promise<S.AccessEventPage> =>
    http.get('/social-access-events', S.AccessEventPage, {
      query: { cursor: q.cursor, limit: q.limit, account_id: q.account_id, social_set_id: q.social_set_id, group_id: q.group_id }, signal,
    }),
};
