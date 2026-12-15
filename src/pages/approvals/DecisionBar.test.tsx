// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DecisionBar } from './DecisionBar';

/**
 * The decision bar of one review ("Decision bar pinned at the bottom" design):
 * three choice buttons, one line saying what the choice does, the reason for
 * the creator and one button that records the decision. Approve needs a
 * current, passed validation; Reject and Request changes need a reason.
 */

afterEach(cleanup);

const bar = (props: Partial<Parameters<typeof DecisionBar>[0]> = {}) => {
  const onSubmit = props.onSubmit ?? vi.fn().mockResolvedValue(undefined);
  render(<DecisionBar version={2} canApprove blocked={false} busy={false} {...props} onSubmit={onSubmit} />);
  return onSubmit;
};
const choice = (name: string) => screen.getByRole('button', { name });
/** Off, either way a button can be: the disabled attribute or aria-disabled (the app's Button keeps it focusable). */
const isOff = (el: HTMLElement) => (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true';
const reason = () => screen.getByRole('textbox', { name: /^Reason for the creator/ });

describe('DecisionBar', () => {
  it('names the version and offers Reject, Request changes and Approve as buttons', () => {
    bar();
    expect(screen.getByText('Your decision on version 2')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Decision' })).toBeTruthy();
    for (const name of ['Reject', 'Request changes', 'Approve']) expect(choice(name).getAttribute('aria-pressed')).toBe('false');
  });

  it('says what the chosen decision does, and the button says it too', () => {
    bar();
    fireEvent.click(choice('Request changes'));
    expect(choice('Request changes').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Request changes: the creator fixes it and the new version comes back here once its checks pass.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send back for changes' })).toBeTruthy();
    fireEvent.click(choice('Reject'));
    expect(screen.getByRole('button', { name: 'Reject post' })).toBeTruthy();
  });

  it('asks for a choice before recording anything', () => {
    const onSubmit = bar();
    fireEvent.click(screen.getByRole('button', { name: 'Record decision' }));
    expect(screen.getByText('Choose a decision.')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('asks for a reason before sending back for changes', () => {
    const onSubmit = bar();
    fireEvent.click(choice('Request changes'));
    fireEvent.click(screen.getByRole('button', { name: 'Send back for changes' }));
    expect(screen.getByText('Say what needs to change, so the creator can fix it.')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('asks for at least 10 characters, as the API does, before sending back for changes', () => {
    const onSubmit = bar();
    fireEvent.click(choice('Request changes'));
    fireEvent.change(reason(), { target: { value: 'testing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send back for changes' }));
    expect(screen.getByText('Write at least 10 characters, so the creator knows what to change (7 so far).')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('records the decision with the reason the reviewer typed', async () => {
    const onSubmit = bar();
    fireEvent.click(choice('Request changes'));
    fireEvent.change(reason(), { target: { value: 'Name the study site.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send back for changes' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('REQUEST_CHANGES', 'Name the study site.'));
  });

  it('records an approval without a reason', async () => {
    const onSubmit = bar();
    fireEvent.click(choice('Approve'));
    fireEvent.click(screen.getByRole('button', { name: 'Record decision' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('APPROVE', ''));
  });

  it('turns Approve off and says why when validation did not pass', () => {
    bar({ canApprove: false, approveBlockedWhy: 'Validation for this version is out of date.' });
    expect(isOff(choice('Approve'))).toBe(true);
    expect(screen.getByText('Approve is not available. Validation for this version is out of date.')).toBeTruthy();
  });

  it('turns everything off when the reviewer cannot decide', () => {
    bar({ blocked: true });
    for (const name of ['Reject', 'Request changes', 'Approve', 'Record decision']) expect(isOff(choice(name))).toBe(true);
    expect(isOff(reason())).toBe(true);
  });

  it('shows the reason the server refused under the reason box', async () => {
    bar({ onSubmit: vi.fn().mockResolvedValue({ reason: 'The reason is too long.' }) });
    fireEvent.click(choice('Reject'));
    fireEvent.change(reason(), { target: { value: 'Not for this study.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reject post' }));
    expect(await screen.findByText('The reason is too long.')).toBeTruthy();
  });
});
