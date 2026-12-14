import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRevealQueue } from './revealQueue';

describe('createRevealQueue', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('shows pictures in grid order, 60ms apart, whatever order they loaded in', () => {
    const q = createRevealQueue();
    const shown: number[] = [];
    q.ready(2, () => shown.push(2));
    q.ready(1, () => shown.push(1));
    vi.advanceTimersByTime(500);
    expect(shown).toEqual([]);
    q.ready(0, () => shown.push(0));
    vi.advanceTimersByTime(0);
    expect(shown).toEqual([0]);
    vi.advanceTimersByTime(60);
    expect(shown).toEqual([0, 1]);
    vi.advanceTimersByTime(60);
    expect(shown).toEqual([0, 1, 2]);
  });

  it('a late picture holds the others for at most 1.2s, then joins when it arrives', () => {
    const q = createRevealQueue();
    const shown: number[] = [];
    q.ready(1, () => shown.push(1));
    vi.advanceTimersByTime(1199);
    expect(shown).toEqual([]);
    vi.advanceTimersByTime(61);
    expect(shown).toEqual([1]);
    q.ready(0, () => shown.push(0));
    vi.advanceTimersByTime(60);
    expect(shown).toEqual([1, 0]);
  });

  it('a place with no picture takes no turn', () => {
    const q = createRevealQueue();
    const shown: number[] = [];
    q.ready(1, () => shown.push(1));
    q.skip(0);
    vi.advanceTimersByTime(0);
    expect(shown).toEqual([1]);
  });

  it('shows nothing after it is disposed', () => {
    const q = createRevealQueue();
    const shown: number[] = [];
    q.ready(0, () => shown.push(0));
    q.dispose();
    vi.advanceTimersByTime(2000);
    expect(shown).toEqual([]);
  });
});
