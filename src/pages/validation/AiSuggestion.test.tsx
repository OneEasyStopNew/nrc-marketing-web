// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AiSuggestion, type AiSuggestionProps } from './AiSuggestion';

/** The AI suggestion card from the "Validation results" prototype (3 Dec 2026). */

afterEach(cleanup);

// Up to three items per field, each a full replacement with its scope (API main, Firoz 4 Dec 2026).
const items = [
  { replacement: 'A research study for eligible volunteers.', scope: 'WHOLE_FIELD' as const, rationale: 'Synthetic reason A' },
  { replacement: 'B option.', scope: 'FLAGGED_PART' as const, rationale: 'Synthetic reason B' },
  { replacement: 'C option.', scope: 'WHOLE_FIELD' as const, rationale: 'Synthetic reason C' },
];

const base: AiSuggestionProps = {
  label: 'Brief', noun: 'brief', version: 2,
  text: 'A guaranteed cure for everyone.',
  checking: false, outcome: 'FAIL', items, canUse: true, onUse: vi.fn(),
};

let reduced = false;
beforeEach(() => {
  reduced = false;
  window.matchMedia = ((q: string) => ({ matches: q.includes('reduce') && reduced, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia;
});

describe('AiSuggestion', () => {
  it('while the check runs: the text is scanned and no suggestion is shown yet', () => {
    render(<AiSuggestion {...base} checking items={[]} />);
    expect(screen.getAllByText('Checking…').length).toBeGreaterThan(0);
    expect(screen.getByText('Suggested rewrites are written after the check finishes.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Use this' })).toBeNull();
  });

  it('opened after the check finished: the options are shown at once', () => {
    render(<AiSuggestion {...base} />);
    expect(screen.getAllByRole('button', { name: 'Use this' })).toHaveLength(3);
    expect(screen.getByText(/options/).textContent).toContain('3');
  });

  it('says what each suggestion replaces, and why', () => {
    render(<AiSuggestion {...base} />);
    expect(screen.getAllByText(/Rewrites the whole brief/)).toHaveLength(2);
    expect(screen.getByText(/Changes only the flagged parts/)).toBeTruthy();
    expect(screen.getByText(/Synthetic reason B/)).toBeTruthy();
    expect(screen.queryByText('Suggested words')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Apply words' })).toBeNull();
  });

  it('plays thinking and writing after the result lands, in that order', () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(<AiSuggestion {...base} checking items={[]} />);
      rerender(<AiSuggestion {...base} />);
      expect(screen.getByText('Reading your brief…')).toBeTruthy();
      act(() => { vi.advanceTimersByTime(800); });
      expect(screen.getByText('Writing suggestions…')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Use this' })).toBeNull();
      // Step by step, so each phase's own timers exist before time passes them.
      for (let i = 0; i < 40; i += 1) act(() => { vi.advanceTimersByTime(100); });
      expect(screen.getAllByRole('button', { name: 'Use this' })).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('with reduced motion the result is shown directly', () => {
    reduced = true;
    const { rerender } = render(<AiSuggestion {...base} checking items={[]} />);
    rerender(<AiSuggestion {...base} />);
    expect(screen.getAllByRole('button', { name: 'Use this' })).toHaveLength(3);
  });

  it('"Use this" hands that paragraph over', () => {
    const onUse = vi.fn();
    render(<AiSuggestion {...base} onUse={onUse} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Use this' })[1]);
    expect(onUse).toHaveBeenCalledWith('B option.', 'Suggestion 2');
  });

  it('a chosen suggestion is shown with the Validate action, and can be taken back', () => {
    const onClear = vi.fn();
    render(<AiSuggestion {...base} chosen={{ text: 'B option.', what: 'Paragraph 2' }} onClear={onClear}
      validate={<button type="button">Validate version 3</button>} />);
    expect(screen.getByText('Chosen: Paragraph 2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Validate version 3' })).toBeTruthy();
    // The chosen paragraph says so; the others can still be chosen instead.
    expect(screen.getByRole('button', { name: 'Chosen' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByRole('button', { name: 'Use this' })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove choice' }));
    expect(onClear).toHaveBeenCalled();
  });

  it('a passed field says so and shows its text', () => {
    render(<AiSuggestion {...base} outcome="PASS" items={[]} />);
    expect(screen.getByText('Brief passed')).toBeTruthy();
    expect(screen.getByText('A guaranteed cure for everyone.')).toBeTruthy();
  });
});
