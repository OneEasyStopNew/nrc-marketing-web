import { describe, expect, it } from 'vitest';
import { rememberSimTools, SIM_TOOLS_KEY, simToolsOn } from './simTools';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => { m.delete(k); },
    setItem: (k, v) => { m.set(k, v); },
  };
}

describe('simulation tools switch', () => {
  it('is off until the tab is opened with ?simtools=1', () => {
    const s = memoryStorage();
    rememberSimTools('?tab=all', s);
    expect(simToolsOn(s)).toBe(false);
    rememberSimTools('?tab=all&simtools=1', s);
    expect(simToolsOn(s)).toBe(true);
    expect(s.getItem(SIM_TOOLS_KEY)).toBe('1');
  });

  it('stays on after the address changes', () => {
    const s = memoryStorage();
    rememberSimTools('?simtools=1', s);
    rememberSimTools('', s);
    expect(simToolsOn(s)).toBe(true);
  });

  it('is off without storage', () => {
    rememberSimTools('?simtools=1', null);
    expect(simToolsOn(null)).toBe(false);
  });
});
