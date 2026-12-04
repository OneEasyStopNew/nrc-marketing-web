// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AiSuggestion, type AiSuggestionProps } from './AiSuggestion';

/** The AI suggestion card from the "Validation results" prototype (3 Dec 2026). */

afterEach(cleanup);

const item = {
  replacement: 'one',
  alternatives: [
    { text: 'A research study for eligible volunteers.', changed: ['research study'] },
    { text: 'B option.', changed: [] },
    { text: 'C option.', changed: [] },
  ],
  words: [{ text: 'guaranteed cure', reason: 'Claims a benefit', options: ['research study', 'study option', 'study treatment'] }],
};

const base: AiSuggestionProps = {
  label: 'Brief', noun: 'brief', version: 2,
  text: 'A guaranteed cure for everyone.',
  checking: false, outcome: 'FAIL', item, canUse: true, onUse: () => {},
};

let reduced = false;
beforeEach(() => {
  reduced = false;
  window.matchMedia = ((q: string) => ({ matches: q.includes('reduce') && reduced, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
});

describe('AiSuggestion', () => {
  it('while the check runs: the text is scanned and no suggestion is shown yet', () => {
    render(<AiSuggestion {...base} checking item={null} />);
    expect(screen.getAllByText('Checking…').length).toBeGreaterThan(0);
    expect(screen.getByText('Suggested paragraphs and words are written after the check finishes.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Use this' })).toBeNull();
  });

  it('opened after the check finished: the options are shown at once', () => {
    render(<AiSuggestion {...base} />);
    expect(screen.getByText('1 to fix')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Use this' })).toHaveLength(3);
    expect(screen.getByText(/options/).textContent).toContain('3');
  });

  it('plays marking, thinking and writing after the result lands, in that order', () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(<AiSuggestion {...base} checking item={null} />);
      rerender(<AiSuggestion {...base} />);
      expect(screen.getByText('Marking the words to fix…')).toBeTruthy();
      act(() => { vi.advanceTimersByTime(800 + 900); });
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
    const { rerender } = render(<AiSuggestion {...base} checking item={null} />);
    rerender(<AiSuggestion {...base} />);
    expect(screen.getAllByRole('button', { name: 'Use this' })).toHaveLength(3);
  });

  it('"Use this" hands that paragraph over', () => {
    const onUse = vi.fn();
    render(<AiSuggestion {...base} onUse={onUse} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Use this' })[1]);
    expect(onUse).toHaveBeenCalledWith('B option.', 'Paragraph 2');
  });

  it('"Apply words" waits until every flagged word has a pick, then hands the text with the picks', () => {
    const onUse = vi.fn();
    render(<AiSuggestion {...base} onUse={onUse} />);
    const apply = screen.getByRole('button', { name: 'Apply words' });
    expect(apply.getAttribute('aria-disabled') === 'true' || apply.hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'study option' }));
    expect(screen.getByText('1 of 1 picked')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Apply words' }));
    expect(onUse).toHaveBeenCalledWith('A study option for everyone.', '1 word replaced');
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
    render(<AiSuggestion {...base} outcome="PASS" item={null} />);
    expect(screen.getByText('Brief passed')).toBeTruthy();
    expect(screen.getByText('A guaranteed cure for everyone.')).toBeTruthy();
  });
});
