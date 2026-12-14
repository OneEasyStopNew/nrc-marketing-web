import { z } from 'zod';
import { http } from './http';

/**
 * People by name (API: POST /members/lookup, GET /members). Many responses name who did
 * something only by user id (the Cognito sub); the lookup turns those ids into the names the
 * tenant has set. Written from the API PR's contracts/openapi.json; `npm run gen:api` replaces
 * these once it is in API main.
 */
export const MemberName = z.object({ user_sub: z.string(), display_name: z.string().nullable() });
export type MemberName = z.infer<typeof MemberName>;
const MemberLookupRead = z.object({ items: z.array(MemberName) });

/** The most ids one lookup may carry (the API's limit). */
export const MAX_LOOKUP_IDS = 200;

export const membersApi = {
  lookup: async (userSubs: string[], signal?: AbortSignal): Promise<MemberName[]> =>
    (await http.post('/members/lookup', MemberLookupRead, { user_subs: userSubs }, { signal })).items,
};
