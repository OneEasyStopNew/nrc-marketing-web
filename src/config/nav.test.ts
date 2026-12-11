import { describe, expect, it } from 'vitest';
import type { Capability } from '@/api/session';
import { NAV, mayOpen, menuItems } from './nav';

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
    const creator = (c: Capability) => c === 'creative:read';
    expect(studies && mayOpen(studies, creator, false)).toBe(true);
    expect(studies && mayOpen(studies, creator, true)).toBe(false);
    expect(studies && mayOpen(studies, (c) => c === 'membership:manage', true)).toBe(true);
  });

  it('shows Dashboards only with analytics:read, as API main grants it', () => {
    const publisher = (c: Capability) => c === 'creative:read' || c === 'analytics:read';
    expect(names(menuItems(publisher, false))).toContain('Dashboards');
  });

  // NRC-58: only an admin (membership:manage) may connect a Page or the ad account, so the admin
  // role alone (as API main grants it) must reach both sections. A publisher keeps them too.
  const ADMIN_ONLY = (c: Capability) => ['creative:read', 'membership:manage', 'media:archive', 'analytics:read', 'spend:read'].includes(c);

  it('shows Ads and Connected accounts to the admin role alone', () => {
    expect(names(menuItems(ADMIN_ONLY, false))).toEqual(['Validation', 'Media', 'Studies', 'Rules', 'Ads', 'Connected accounts', 'Social sets', 'Dashboards']);
  });

  it('still shows Ads and Connected accounts to a publisher', () => {
    const publisher = (c: Capability) => ['creative:read', 'publication:manage', 'analytics:read'].includes(c);
    expect(names(menuItems(publisher, false))).toEqual(['Validation', 'Media', 'Studies', 'Rules', 'Publications', 'Ads', 'Connected accounts', 'Dashboards']);
  });
});

describe('mayOpen', () => {
  const item = (name: string) => NAV.find((i) => i.name === name)!;
  const only = (cap: Capability) => (c: Capability) => c === cap;

  it('opens Ads and Connected accounts with either publication:manage or membership:manage', () => {
    for (const name of ['Ads', 'Connected accounts']) {
      expect(mayOpen(item(name), only('publication:manage'))).toBe(true);
      expect(mayOpen(item(name), only('membership:manage'))).toBe(true);
      expect(mayOpen(item(name), only('creative:read'))).toBe(false);
    }
  });

  it('keeps Publications for publishers only', () => {
    expect(mayOpen(item('Publications'), only('membership:manage'))).toBe(false);
    expect(mayOpen(item('Publications'), only('publication:manage'))).toBe(true);
  });
});
