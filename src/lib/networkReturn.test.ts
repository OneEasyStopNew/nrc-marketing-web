import { describe, expect, it } from 'vitest';
import { networkReturnFromUrl } from './networkReturn';

describe('the return address of a Threads, TikTok, LinkedIn or YouTube login', () => {
  it('reads each network\'s own outcome and connection id', () => {
    expect(networkReturnFromUrl('?threads_connection=c1&threads_connect=confirm_account')).toEqual({ network: 'threads', connectionId: 'c1', outcome: 'confirm_account' });
    expect(networkReturnFromUrl('?tiktok_connection=c2&tiktok_connect=confirm_account')).toEqual({ network: 'tiktok', connectionId: 'c2', outcome: 'confirm_account' });
    expect(networkReturnFromUrl('?linkedin_connection=c3&linkedin_connect=select_accounts')).toEqual({ network: 'linkedin', connectionId: 'c3', outcome: 'select_accounts' });
    expect(networkReturnFromUrl('?youtube_connection=c4&youtube_connect=select_channel')).toEqual({ network: 'youtube', connectionId: 'c4', outcome: 'select_channel' });
    // X (NRC-71, API PR #97): the connection id is a UUID.
    expect(networkReturnFromUrl('?x_connection=a1b2c3d4-5e6f-4a7b-8c9d-0e1f2a3b4c61&x_connect=confirm_account'))
      .toEqual({ network: 'x', connectionId: 'a1b2c3d4-5e6f-4a7b-8c9d-0e1f2a3b4c61', outcome: 'confirm_account' });
    expect(networkReturnFromUrl('?x_connection=c5&x_connect=failed&reason=account_mismatch')).toEqual({ network: 'x', connectionId: 'c5', outcome: 'failed', reason: 'account_mismatch' });
  });

  it('reads a reconnect and a failure with its reason', () => {
    expect(networkReturnFromUrl('?youtube_connect=reconnected')).toEqual({ network: 'youtube', connectionId: null, outcome: 'reconnected' });
    expect(networkReturnFromUrl('?tiktok_connection=c2&tiktok_connect=failed&reason=account_mismatch'))
      .toEqual({ network: 'tiktok', connectionId: 'c2', outcome: 'failed', reason: 'account_mismatch' });
  });

  it('refuses an outcome another network uses, and values that do not look right', () => {
    // YouTube picks a channel; it never sends select_accounts.
    expect(networkReturnFromUrl('?youtube_connection=c4&youtube_connect=select_accounts')).toBeNull();
    expect(networkReturnFromUrl('?threads_connection=a/b&threads_connect=confirm_account')).toEqual({ network: 'threads', connectionId: null, outcome: 'confirm_account' });
    expect(networkReturnFromUrl('?linkedin_connect=failed&reason=<script>')).toEqual({ network: 'linkedin', connectionId: null, outcome: 'failed' });
    expect(networkReturnFromUrl('?meta_connect=select_accounts')).toBeNull();
    expect(networkReturnFromUrl('')).toBeNull();
  });
});
