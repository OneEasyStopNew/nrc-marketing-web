import { describe, expect, it } from 'vitest';
import { authorizationOf, releaseErrors } from './releaseRules';

const NOW = new Date('2026-12-08T10:00:00Z');

describe('releaseErrors', () => {
  it('asks whether a person can be identified', () => {
    expect(releaseErrors({ person: '', ref: '', facebook: false }, NOW).person).toMatch(/Say whether/);
  });

  it('needs the release reference when a person can be identified', () => {
    expect(releaseErrors({ person: 'yes', ref: ' ', facebook: false }, NOW).ref).toMatch(/reference of the signed release/);
    expect(releaseErrors({ person: 'yes', ref: 'REL-1', facebook: false }, NOW)).toEqual({});
  });

  it('takes no reference for "no", and refuses a badly formed one', () => {
    expect(releaseErrors({ person: 'no', ref: '', facebook: false }, NOW)).toEqual({});
    expect(releaseErrors({ person: 'unknown', ref: 'has spaces', facebook: false }, NOW).ref).toMatch(/letters, digits/);
  });

  it('refuses an end date that has passed', () => {
    expect(releaseErrors({ person: 'yes', ref: 'REL-1', facebook: false, ends: '2026-12-07' }, NOW).ends).toMatch(/future/);
    expect(releaseErrors({ person: 'yes', ref: 'REL-1', facebook: false, ends: '2026-12-31' }, NOW)).toEqual({});
  });
});

describe('authorizationOf', () => {
  it('sends the release only when it was asked for', () => {
    expect(authorizationOf({ person: 'no', ref: 'REL-1', facebook: true, ends: '2026-12-31' }))
      .toEqual({ identifiable_person: 'no', usage_authorization_ref: null, permitted_channels: [], expires_at: null });
    expect(authorizationOf({ person: 'yes', ref: ' REL-1 ', facebook: true, ends: '2026-12-31' }))
      .toEqual({ identifiable_person: 'yes', usage_authorization_ref: 'REL-1', permitted_channels: ['facebook'], expires_at: '2026-12-31T23:59:59Z' });
  });
});
