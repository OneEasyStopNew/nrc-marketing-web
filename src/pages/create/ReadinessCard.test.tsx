// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Creative } from '@/api/creatives';
import { ReadinessCard } from './parts';
import type { CheckView } from './useDraftChecks';

/** The one "Validate version" button and the checklist under it (NRC-7 one click). */

afterEach(cleanup);

// Test fixture: the card reads only these fields of the draft.
const CREATIVE = { id: 'sim-cr-0001', version: 3 } as unknown as Creative;
const GENERATION = { variant: 'neutral' as const, text: 'Not yet' };
const check = (kind: CheckView['kind'], patch: Partial<CheckView> = {}): CheckView => ({
  kind, label: { brief: 'Brief', image_text: 'Text on the image', text: 'Caption', image: 'Image', video: 'Video' }[kind], variant: 'neutral', text: 'Not checked', inProgress: false, ...patch,
});
const ALL = [check('brief'), check('text'), check('image')];

const card = (checks: CheckView[], given: CheckView['kind'][], onClick = vi.fn()) =>
  render(
    <ReadinessCard creative={CREATIVE} editing={false} checks={checks} generation={GENERATION} actions={{}}
      oneClick={{ onClick, busy: false, given }} />,
  );

describe('ReadinessCard with one Validate button', () => {
  it('shows one button and a line for each part the version has, all not run yet', () => {
    const onClick = vi.fn();
    card(ALL, ['brief', 'text'], onClick);
    // One action; the info icons beside the title and rows only explain, and copying the review link is not a check.
    const actions = screen.getAllByRole('button').filter((b) => !/^(About |Validation and generation)/.test(b.getAttribute('aria-label') ?? '') && b.textContent !== 'Copy review link');
    expect(actions).toHaveLength(1);
    expect(screen.getByText('Brief')).toBeTruthy();
    expect(screen.getByText('Caption')).toBeTruthy();
    // No image yet: no line for it.
    expect(screen.queryByText('Image')).toBeNull();
    expect(screen.getAllByText('Not run yet')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Validate version 3' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('says each result in words beside its mark', () => {
    card([
      check('brief', { variant: 'done', text: 'Passed the assessed checks' }),
      check('text', { variant: 'blocked', text: 'Failed' }),
      check('image', { variant: 'waiting', text: 'Needs review' }),
    ], ['brief', 'text', 'image']);
    expect(screen.getByText('Passed')).toBeTruthy();
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(screen.getByText('Needs review')).toBeTruthy();
    // The separate per-check rows are replaced by the checklist.
    expect(screen.queryByText('Caption check')).toBeNull();
  });

  it('shows the status and generation as words, and says why only when generation waits', () => {
    const { rerender } = card(ALL, ['brief']);
    expect(screen.getByText('Draft for review')).toBeTruthy();
    rerender(
      <ReadinessCard creative={CREATIVE} editing={false} checks={ALL} actions={{}}
        generation={{ variant: 'done', text: 'Allowed', note: 'The brief passed validation.' }}
        oneClick={{ onClick: vi.fn(), busy: false, given: ['brief'] }} />,
    );
    expect(screen.getByText('Allowed')).toBeTruthy();
    expect(screen.queryByText('The brief passed validation.')).toBeNull();
    rerender(
      <ReadinessCard creative={CREATIVE} editing={false} checks={ALL} actions={{}}
        generation={{ variant: 'waiting', text: 'Not yet', note: 'Validate this version first.' }}
        oneClick={{ onClick: vi.fn(), busy: false, given: ['brief'] }} />,
    );
    expect(screen.getByText('Not yet')).toBeTruthy();
    expect(screen.getByText('Validate this version first.')).toBeTruthy();
  });

  it('keeps the button off while a check runs, and says why a line is out of date', () => {
    card([
      check('brief', { variant: 'brand', text: 'Checking', inProgress: true }),
      check('text', { variant: 'waiting', text: 'Out of date', note: 'Last checked version 2.' }),
      check('image'),
    ], ['brief', 'text']);
    expect(screen.getByText('Checking')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Validate version 3' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText('Out of date')).toBeTruthy();
    expect(screen.getByText('Last checked version 2.')).toBeTruthy();
  });
});

describe('ReadinessCard review link', () => {
  it('gives the link to the review page of this post, to open or to copy for the reviewer', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    card(ALL, ['brief']);
    expect(screen.getByRole('link', { name: 'Open review page' }).getAttribute('href')).toBe('/marketing/approvals/post/sim-cr-0001');
    fireEvent.click(screen.getByRole('button', { name: 'Copy review link' }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/marketing/approvals/post/sim-cr-0001`);
    expect(await screen.findByText('Link copied')).toBeTruthy();
  });

  it('is not offered while the draft has unsaved changes', () => {
    render(
      <ReadinessCard creative={CREATIVE} editing checks={ALL} generation={GENERATION} actions={{}}
        oneClick={{ onClick: vi.fn(), busy: false, given: ['brief'] }} />,
    );
    expect(screen.queryByRole('link', { name: 'Open review page' })).toBeNull();
  });
});
