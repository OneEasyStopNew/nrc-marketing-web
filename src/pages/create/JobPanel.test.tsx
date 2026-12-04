// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { jobProgress, type Job } from '@/api/jobs';
import { JobPanel } from './Generation';

/**
 * The running image job's strip ("Generating 3" design): what the server is
 * doing shimmers as text, the current part of the five-part bar shimmers, and
 * there is no spinning circle. The shimmer itself is CSS (index.css); these
 * tests check which parts are marked to shimmer.
 */

const progressOf = (state: Job['state'], stage: Job['stage'] = null) => jobProgress({ state, stage });
const show = (state: Job['state'], stage: Job['stage'] = null, stopRequested = false): void => {
  render(<JobPanel progress={progressOf(state, stage)} stopRequested={stopRequested} stop={null} />);
};
const bar = (): HTMLElement => screen.getByRole('progressbar', { name: 'Image generation progress' });
const parts = (): string[] => [...bar().querySelectorAll('[data-part]')].map((el) => el.getAttribute('data-part') ?? '');
const isLive = (el: Element | null): boolean => !!el?.closest('.live-text');

afterEach(cleanup);

describe('JobPanel', () => {
  it('has no spinning circle: the only progress shown is the five-part bar', () => {
    show('QUEUED');
    expect(screen.getAllByRole('progressbar')).toHaveLength(1);
  });

  it('shimmers the line that says what the server is doing', () => {
    show('QUEUED');
    expect(isLive(screen.getByText('Waiting to start'))).toBe(true);
  });

  it('keeps the step count as plain text', () => {
    show('QUEUED');
    expect(isLive(screen.getByText('Step 1 of 5'))).toBe(false);
  });

  it('marks the first part of the bar as the current one when the job is queued', () => {
    show('QUEUED');
    expect(parts()).toEqual(['current', 'upcoming', 'upcoming', 'upcoming', 'upcoming']);
  });

  it('marks earlier parts as done and the part in progress as current', () => {
    show('WAITING_PROVIDER', 'waiting_provider');
    expect(parts()).toEqual(['done', 'done', 'current', 'upcoming', 'upcoming']);
  });

  it('shimmers only the name of the current step, written as still going', () => {
    show('WAITING_PROVIDER', 'waiting_provider');
    expect(isLive(screen.getByText('Generating…'))).toBe(true);
    expect(isLive(screen.getByText('Sending'))).toBe(false);
    expect(isLive(screen.getByText('Saving'))).toBe(false);
  });

  it('still tells assistive technology the step by number and name', () => {
    show('WAITING_PROVIDER', 'waiting_provider');
    expect(bar().getAttribute('aria-valuenow')).toBe('3');
    expect(bar().getAttribute('aria-valuemax')).toBe('5');
    expect(bar().getAttribute('aria-valuetext')).toBe('Step 3 of 5: Image service working');
  });

  it('hides the bar pieces from assistive technology, which reads the bar as one', () => {
    show('QUEUED');
    for (const el of bar().querySelectorAll('[data-part]')) expect(el.getAttribute('aria-hidden')).toBe('true');
  });

  it('shimmers "Stop requested" and drops the bar while a stop is waiting for confirmation', () => {
    show('CANCEL_REQUESTED', null, true);
    expect(isLive(screen.getByText('Stop requested'))).toBe(true);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});
