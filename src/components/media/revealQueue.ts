/**
 * The order pictures appear in a grid (14 Dec 2026): in grid order, 60ms apart, never in the
 * order they happen to finish loading. A late picture holds the ones after it for at most 1.2s;
 * then they go ahead and it joins when it arrives.
 */
export interface RevealQueue {
  /** Picture `index` has loaded and is decoded: `show` runs when it is its turn. */
  ready: (index: number, show: () => void) => void;
  /** Place `index` takes no turn: no picture, a cached picture already shown, or a failed one. */
  skip: (index: number) => void;
  dispose: () => void;
}

export function createRevealQueue(gap = 60, stall = 1200): RevealQueue {
  const waiting = new Map<number, () => void>();
  const passed = new Set<number>();
  let next = 0;
  let last = 0;
  let hold: ReturnType<typeof setTimeout> | null = null;
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const fire = (index: number): void => {
    const show = waiting.get(index);
    if (!show) return;
    waiting.delete(index);
    passed.add(index);
    const delay = Math.max(0, last + gap - Date.now());
    last = Date.now() + delay;
    const t = setTimeout(() => { timers.delete(t); show(); }, delay);
    timers.add(t);
  };

  const pump = (): void => {
    while (waiting.has(next) || passed.has(next)) {
      fire(next);
      next += 1;
      if (hold) { clearTimeout(hold); hold = null; }
    }
    // A late picture whose turn was passed joins now.
    for (const index of [...waiting.keys()].sort((a, b) => a - b)) if (index < next) fire(index);
    if (!hold && [...waiting.keys()].some((index) => index > next)) {
      hold = setTimeout(() => { hold = null; passed.add(next); pump(); }, stall);
    }
  };

  return {
    ready: (index, show) => { waiting.set(index, show); pump(); },
    skip: (index) => { passed.add(index); pump(); },
    dispose: () => {
      if (hold) clearTimeout(hold);
      for (const t of timers) clearTimeout(t);
      timers.clear();
      waiting.clear();
    },
  };
}
