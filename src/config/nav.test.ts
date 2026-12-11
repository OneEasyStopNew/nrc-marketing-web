import { describe, expect, it } from 'vitest';
import type { Capability } from '@/api/session';
import { NAV, capabilityOf, menuItems } from './nav';

/**
 * The side menu (7 Dec 2026 demo): a real build hides the sections with no backend yet
 * (config/inDevelopment.ts), so nobody lands on an in-development screen from the menu. The
 * simulation lists every built section. Capabilities still decide what each person sees.
 */

const all = (): boolean => true;
const names = (items: { name: string }[]) => items.map((i) => i.name);
const HIDDEN = ['Usage and balance', 'Team'];

describe('menuItems', () => {
  it('hides Usage and balance, and Team in a real build', () => {
    const shown = names(menuItems(all, false));
    for (const name of HIDDEN) expect(shown).not.toContain(name);
    expect(shown).toEqual(['Create post', 'Validation', 'Media', 'Studies', 'Rules', 'Approvals', 'Publications', 'Ads', 'Connected accounts', 'Social sets', 'Dashboards']);
  });

  it('lists every section in the simulation', () => {
    expect(names(menuItems(all, true))).toEqual(names(NAV));
  });

  it('still shows only what the person may open', () => {
    const creator = (c: Capability) => c === 'creative:read' || c === 'creative:write';
    expect(names(menuItems(creator, false))).toEqual(['Create post', 'Validation', 'Media', 'Studies', 'Rules']);
    // The simulation has the studyAdmin feature live, so Studies is for admins only there (NRC-73).
    expect(names(menuItems(creator, true))).toEqual(['Create post', 'Validation', 'Media', 'Rules', 'Usage and balance']);
  });

  it('keeps Studies for every reader until studyAdmin is live, then for admins only (NRC-73)', () => {
    const studies = NAV.find((i) => i.name === 'Studies');
    expect(studies && capabilityOf(studies, false)).toBe('creative:read');
    expect(studies && capabilityOf(studies, true)).toBe('membership:manage');
  });

  it('shows Dashboards only with analytics:read, as API main grants it', () => {
    const publisher = (c: Capability) => c === 'creative:read' || c === 'analytics:read';
    expect(names(menuItems(publisher, false))).toContain('Dashboards');
  });
});
