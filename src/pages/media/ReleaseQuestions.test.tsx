// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ReleaseQuestions } from './ReleaseQuestions';
import { NO_RELEASE_ANSWERS } from './releaseRules';

/**
 * The person-and-release questions explain themselves: each label carries an info tip, so a
 * creator does not mix up "is a person shown" with "the signed release record".
 */
afterEach(cleanup);

const tipNamed = (name: RegExp) => screen.getAllByRole('button').find((b) => name.test(b.getAttribute('aria-label') ?? b.textContent ?? ''));

describe('ReleaseQuestions info tips', () => {
  it('explains the person question, and that it is a statement nobody checks', async () => {
    render(<ReleaseQuestions many value={NO_RELEASE_ANSWERS} onChange={() => undefined} />);
    const tip = tipNamed(/identified/i);
    expect(tip).toBeDefined();
    fireEvent.focus(tip!);
    expect((await screen.findAllByText(/nobody checks the pictures/i)).length).toBeGreaterThan(0);
  });

  it('explains the release reference and the end date when a release is asked for', async () => {
    render(<ReleaseQuestions many value={{ ...NO_RELEASE_ANSWERS, person: 'yes' }} onChange={() => undefined} />);
    const ref = tipNamed(/release reference/i);
    expect(ref).toBeDefined();
    fireEvent.focus(ref!);
    expect((await screen.findAllByText(/Type only the ID/i)).length).toBeGreaterThan(0);
    const ends = tipNamed(/release ends/i);
    expect(ends).toBeDefined();
    fireEvent.focus(ends!);
    expect((await screen.findAllByText(/counts as having no permission/i)).length).toBeGreaterThan(0);
  });

  it('says the Facebook box is ticked only when the signed form allows Facebook', () => {
    render(<ReleaseQuestions many value={{ ...NO_RELEASE_ANSWERS, person: 'yes' }} onChange={() => undefined} />);
    expect(screen.getByText(/Tick only if the signed form allows Facebook/i)).toBeTruthy();
  });
});
