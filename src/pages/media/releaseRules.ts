import { RELEASE_REF, RELEASE_REF_MAX, type IdentifiablePerson } from '@/api/uploads';
import type * as S from '@/api/schemas.gen';

/**
 * The person-and-release answers every upload carries (NRC-3 MediaAuthorizationInput), asked the
 * same way on the Media page (one file) and on Check an existing post (once for all its files).
 */

/** What the person answered about who is shown, before an answer is chosen. */
export type PersonAnswer = IdentifiablePerson | '';

export interface ReleaseAnswers {
  person: PersonAnswer;
  ref: string;
  facebook: boolean;
  /** The last day the release is valid (YYYY-MM-DD), if it ends. */
  ends?: string;
}
export const NO_RELEASE_ANSWERS: ReleaseAnswers = { person: '', ref: '', facebook: false };

/** "Yes" and "Not sure" both ask for the release. */
export const asksRelease = (a: ReleaseAnswers): boolean => a.person === 'yes' || a.person === 'unknown';

export type ReleaseErrors = Partial<Record<'person' | 'ref' | 'ends', string>>;

/** What is missing or not accepted; empty when the answers can be sent. */
export function releaseErrors(a: ReleaseAnswers, now = new Date()): ReleaseErrors {
  const e: ReleaseErrors = {};
  if (!a.person) e.person = 'Say whether a person can be identified in the file.';
  const r = a.ref.trim();
  if (a.person === 'yes' && !r) e.ref = 'Give the reference of the signed release.';
  else if (r && (r.length > RELEASE_REF_MAX || !RELEASE_REF.test(r))) e.ref = 'Use the release record\'s reference: letters, digits and . _ : / - only.';
  if (a.ends && `${a.ends}T23:59:59Z` <= now.toISOString()) e.ends = 'Choose a date in the future, or leave it empty.';
  return e;
}

/** The answers as the API takes them. Release details are only sent when a release was asked for. */
export function authorizationOf(a: ReleaseAnswers & { person: IdentifiablePerson }): S.MediaAuthorizationInput {
  const ask = asksRelease(a);
  const r = a.ref.trim();
  return {
    identifiable_person: a.person,
    usage_authorization_ref: ask && r ? r : null,
    permitted_channels: ask && a.facebook ? ['facebook'] : [],
    expires_at: ask && a.ends ? `${a.ends}T23:59:59Z` : null,
  };
}
