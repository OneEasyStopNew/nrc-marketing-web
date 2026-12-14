import { describe, expect, it } from 'vitest';
import type { Capability } from '@/api/session';
import { NAV, activeItem, capabilityOf, mayOpen, menuItems, menuTree, titleFor } from './nav';

/**
 * The side menu (7 Dec 2026 demo): a real build hides the sections with no backend yet
 * (config/inDevelopment.ts), so nobody lands on an in-development screen from the menu. The
 * simulation lists every built section. Capabilities still decide what each person sees.
 */

const all = (): boolean => true;
const names = (items: { name: string }[]) => items.map((i) => i.name);
const HIDDEN = ['Team'];

describe('menuItems', () => {
  it('hides Team in a real build, and shows Billing and usage now that API #122 is live', () => {
    const shown = names(menuItems(all, false));
    for (const name of HIDDEN) expect(shown).not.toContain(name);
    expect(shown).toEqual(['Create post', 'Posts', 'Media', 'Needs approval', 'Scheduled and published', 'Ads', 'Analytics', 'Studies', 'Rulebook', 'Connected accounts', 'Social sets', 'Billing and usage']);
  });

  it('lists every section in the simulation', () => {
    expect(names(menuItems(all, true))).toEqual(names(NAV.filter((i) => i.route !== false)));
  });

  it('still shows only what the person may open', () => {
    const creator = (c: Capability) => c === 'creative:read' || c === 'creative:write';
    // studyAdmin is live (API #94), so Studies is for admins only, in real builds and in the simulation (NRC-73).
    expect(names(menuItems(creator, false))).toEqual(['Create post', 'Posts', 'Media', 'Rulebook', 'Billing and usage']);
    expect(names(menuItems(creator, true))).toEqual(['Create post', 'Posts', 'Media', 'Rulebook', 'Billing and usage']);
  });

  it('opens Studies to admins only now that studyAdmin is live (NRC-73)', () => {
    const studies = NAV.find((i) => i.name === 'Studies');
    expect(studies && capabilityOf(studies, false)).toBe('membership:manage');
    expect(studies && capabilityOf(studies, true)).toBe('membership:manage');
  });

  it('shows Analytics only with analytics:read, as API main grants it', () => {
    const publisher = (c: Capability) => c === 'creative:read' || c === 'analytics:read';
    expect(names(menuItems(publisher, false))).toContain('Analytics');
  });

  // NRC-58: only an admin (membership:manage) may connect a Page or the ad account, so the admin
  // role alone (as API main grants it) must reach both sections. A publisher keeps them too.
  const ADMIN_ONLY = (c: Capability) => ['creative:read', 'membership:manage', 'media:archive', 'analytics:read', 'spend:read'].includes(c);

  it('shows Ads and Connected accounts to the admin role alone', () => {
    expect(names(menuItems(ADMIN_ONLY, false))).toEqual(['Posts', 'Media', 'Ads', 'Analytics', 'Studies', 'Rulebook', 'Connected accounts', 'Social sets', 'Billing and usage']);
  });

  it('still shows Ads and Connected accounts to a publisher', () => {
    const publisher = (c: Capability) => ['creative:read', 'publication:manage', 'analytics:read'].includes(c);
    expect(names(menuItems(publisher, false))).toEqual(['Posts', 'Media', 'Scheduled and published', 'Ads', 'Analytics', 'Rulebook', 'Connected accounts', 'Billing and usage']);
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

  it('keeps Scheduled and published for publishers only', () => {
    expect(mayOpen(item('Scheduled and published'), only('membership:manage'))).toBe(false);
    expect(mayOpen(item('Scheduled and published'), only('publication:manage'))).toBe(true);
  });
});

describe('menuTree', () => {
  const tree = (sim: boolean) => menuTree(all, sim).map((e) => (e.kind === 'item' ? e.item.name : `${e.group.name}: ${e.items.map((i) => i.name).join(', ')}`));

  it('groups the menu: daily work first, setup last, and Create post is not a row', () => {
    expect(tree(false)).toEqual([
      'Content: Posts, Media',
      'Publishing: Needs approval, Calendar, Scheduled and published',
      'Ads',
      'Analytics: Content generation, Compliance checks, Social posts',
      'Settings: Studies, Rulebook, Connected accounts, Ad accounts, Social sets, Billing and usage, Billing alerts',
    ]);
  });

  it('shows Calendar in every build and adds Team in the simulation', () => {
    expect(tree(true)[1]).toBe('Publishing: Needs approval, Calendar, Scheduled and published');
    expect(tree(true)[4]).toContain('Team');
  });

  it('leaves out a group with nothing the person may open', () => {
    const creator = (c: Capability) => c === 'creative:read' || c === 'creative:write';
    expect(menuTree(creator, false).map((e) => (e.kind === 'group' ? e.group.name : e.item.name))).toEqual(['Content', 'Settings']);
  });
});

describe('activeItem', () => {
  it('picks the row with the longest matching path', () => {
    expect(activeItem('/marketing/ads/accounts')?.name).toBe('Ad accounts');
    expect(activeItem('/marketing/ads/runs/1')?.name).toBe('Ads');
    expect(activeItem('/marketing/publications/item/1')?.name).toBe('Scheduled and published');
  });

  it('picks the Analytics page by its view, and the first one with no view', () => {
    expect(activeItem('/marketing/insights', '?view=social')?.name).toBe('Social posts');
    expect(activeItem('/marketing/insights')?.name).toBe('Content generation');
    expect(titleFor('/marketing/create/abc')).toBe('Create post');
  });
});
