import { describe, expect, it } from 'vitest';
import type { Capability } from '@/api/session';
import { NAV, capabilityOf, mayOpen, menuItems } from './nav';

/**
 * The side menu (7 Dec 2026 demo): a real build hides the sections with no backend yet
 * (config/inDevelopment.ts), so nobody lands on an in-development screen from the menu. The
 * simulation lists every built section. Capabilities still decide what each person sees.
 */

const all = (): boolean => true;
const names = (items: { name: string }[]) => items.map((i) => i.name);
const HIDDEN = ['Team'];

describe('menuItems', () => {
  it('hides Team in a real build, and shows Usage and balance now that API #122 is live', () => {
    const shown = names(menuItems(all, false));
    for (const name of HIDDEN) expect(shown).not.toContain(name);
    expect(shown).toEqual(['Create post', 'Validation', 'Media', 'Studies', 'Rules', 'Approvals', 'Publications', 'Ads', 'Connected accounts', 'Social sets', 'Dashboards', 'Usage and balance']);
  });

  it('lists every section in the simulation', () => {
    expect(names(menuItems(all, true))).toEqual(names(NAV));
  });

  it('still shows only what the person may open', () => {
    const creator = (c: Capability) => c === 'creative:read' || c === 'creative:write';
    // studyAdmin is live (API #94), so Studies is for admins only, in real builds and in the simulation (NRC-73).
    expect(names(menuItems(creator, false))).toEqual(['Create post', 'Validation', 'Media', 'Rules', 'Usage and balance']);
    expect(names(menuItems(creator, true))).toEqual(['Create post', 'Validation', 'Media', 'Rules', 'Usage and balance']);
  });

  it('opens Studies to admins only now that studyAdmin is live (NRC-73)', () => {
    const studies = NAV.find((i) => i.name === 'Studies');
    expect(studies && capabilityOf(studies, false)).toBe('membership:manage');
    expect(studies && capabilityOf(studies, true)).toBe('membership:manage');
  });

  it('shows Dashboards only with analytics:read, as API main grants it', () => {
    const publisher = (c: Capability) => c === 'creative:read' || c === 'analytics:read';
    expect(names(menuItems(publisher, false))).toContain('Dashboards');
  });

  // NRC-58: only an admin (membership:manage) may connect a Page or the ad account, so the admin
  // role alone (as API main grants it) must reach both sections. A publisher keeps them too.
  const ADMIN_ONLY = (c: Capability) => ['creative:read', 'membership:manage', 'media:archive', 'analytics:read', 'spend:read'].includes(c);

  it('shows Ads and Connected accounts to the admin role alone', () => {
    expect(names(menuItems(ADMIN_ONLY, false))).toEqual(['Validation', 'Media', 'Studies', 'Rules', 'Ads', 'Connected accounts', 'Social sets', 'Dashboards', 'Usage and balance']);
  });

  it('still shows Ads and Connected accounts to a publisher', () => {
    const publisher = (c: Capability) => ['creative:read', 'publication:manage', 'analytics:read'].includes(c);
    expect(names(menuItems(publisher, false))).toEqual(['Validation', 'Media', 'Rules', 'Publications', 'Ads', 'Connected accounts', 'Dashboards', 'Usage and balance']);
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
