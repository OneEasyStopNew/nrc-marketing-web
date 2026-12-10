import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/errors';
import { PERMISSION_LABEL, accessProblem, checkName, eventText, limitsLine, movedNote } from './socialSetRules';

describe('checkName', () => {
  it('asks for a name of 1 to 120 characters and a description of up to 500', () => {
    expect(checkName('  ', '')).toEqual({ name: 'Enter a name.' });
    expect(checkName('x'.repeat(121), '')).toEqual({ name: 'Keep the name to 120 characters.' });
    expect(checkName('NRC US', 'y'.repeat(501))).toEqual({ description: 'Keep the description to 500 characters.' });
    expect(checkName('NRC US', 'United States')).toEqual({});
  });
});

describe('accessProblem', () => {
  it('names the name that is taken and keeps the form open', () => {
    const e = new ApiError(409, { code: 'NAME_TAKEN', message: 'That name is already used in this tenant.', details: { name: 'NRC US' } });
    expect(accessProblem(e)).toEqual({ field: 'name', message: '"NRC US" is already used. Choose another name.' });
  });

  it('says which limit a set reached and what to do', () => {
    const e = new ApiError(409, {
      code: 'SOCIAL_LIMIT_REACHED', message: 'The tenant may have at most 6 (max_accounts_per_set).', request_id: 'r-1',
      details: { limit: 'max_accounts_per_set', configured: 6, used: 6, requested: 1, remedy: 'Move an account out of this set, or ask for a higher limit.' },
    });
    expect(accessProblem(e)).toEqual({ message: 'This set already holds 6 of its 6 accounts. Move an account out of this set, or ask for a higher limit.', reference: 'r-1' });
  });

  it('shows a refusal as a permission answer, and anything else with its reference', () => {
    expect(accessProblem(new ApiError(403, { message: 'no', request_id: 'r-2' })).message).toBe('Your role cannot do this. Ask an administrator who manages members.');
    expect(accessProblem(new ApiError(404, { message: 'No active member of this tenant has that id.', request_id: 'r-3' }))).toEqual({ message: 'No active member of this tenant has that id.', reference: 'r-3' });
    expect(accessProblem(new Error('x')).message).toBe('That did not work and nothing was changed. Try again.');
  });
});

describe('movedNote', () => {
  it('says where the account came from, or nothing when it was in no set or already here', () => {
    expect(movedNote('Sim Page A', 'NRC Spanish-language')).toBe('Sim Page A was moved here from NRC Spanish-language.');
    expect(movedNote('Sim Page A', null)).toBe('Sim Page A was added to this set.');
  });
});

describe('PERMISSION_LABEL', () => {
  it('words the two permissions', () => {
    expect(PERMISSION_LABEL).toEqual({ view: 'Can view', publish: 'Can publish' });
  });
});

describe('eventText', () => {
  const names = { set: (id: string) => ({ 's-1': 'NRC US', 's-2': 'NRC UK' })[id] ?? null, group: (id: string) => (id === 'g-1' ? 'Publishers' : null), account: (id: string) => (id === 'a-1' ? 'NRC Facebook' : null) };
  const base = { id: 'e-1', occurred_at: '2026-11-01T09:00:00Z', actor: 'u-1', account_id: null, social_set_id: null, group_id: null, subject_sub: null, details: {} };

  it('says what changed, with the names it knows', () => {
    expect(eventText({ ...base, action: 'SET_CREATED', social_set_id: 's-1', details: { name: 'NRC US' } }, names)).toBe('Social set NRC US made');
    expect(eventText({ ...base, action: 'ACCOUNT_MOVED', account_id: 'a-1', social_set_id: 's-1', details: { from_social_set_id: 's-2' } }, names))
      .toBe('NRC Facebook moved to NRC US from NRC UK');
    expect(eventText({ ...base, action: 'GRANT_SET', group_id: 'g-1', social_set_id: 's-1', details: { permission: 'publish', previous: 'view' } }, names))
      .toBe('Publishers: can publish on NRC US (was can view)');
    expect(eventText({ ...base, action: 'MEMBER_ADDED', group_id: 'g-1', subject_sub: 'u-9' }, names)).toBe('u-9 added to Publishers');
  });

  it('falls back to plain words when a name is not on the first pages', () => {
    expect(eventText({ ...base, action: 'ACCOUNT_REMOVED', account_id: 'a-x', social_set_id: 's-x' }, names)).toBe('An account taken out of a social set');
    expect(eventText({ ...base, action: 'DISPATCH_BLOCKED', account_id: 'a-1', details: { reason: 'ACCOUNT_NOT_IN_SET' } }, names)).toBe('Publishing to NRC Facebook refused (ACCOUNT_NOT_IN_SET)');
  });
});

describe('limitsLine', () => {
  it('reads usage against each limit, and says when there is none', () => {
    expect(limitsLine({ limits: { max_connected_accounts: 50, max_social_sets: null, max_accounts_per_set: 25 }, usage: { connected_accounts: 6, social_sets: 3 }, overages: [] }))
      .toEqual(['6 of 50 connected accounts', '3 social sets (no limit)', 'Up to 25 accounts in each set']);
  });
});
