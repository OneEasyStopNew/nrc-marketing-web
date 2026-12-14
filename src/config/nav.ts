import type { IconName } from '@/components/ui/Icon';
import type { Capability } from '@/api/session';
import { inDevelopmentNow, type InDevelopmentFeature } from './inDevelopment';

export interface NavItem {
  name: string;
  href: string;
  icon: IconName;
  /**
   * Shown only when the server grants this capability in the current tenant. A list means any one
   * of them is enough (Ads and Connected accounts: a publisher reads them, an admin connects).
   */
  capability: Capability | readonly Capability[];
  /** One line on what the section is for (rail tooltip, home page). */
  hint: string;
  /** Validation is the one regulatory item: violet icon. */
  regulatory?: boolean;
  /**
   * A section with no backend yet: real builds leave it out of the menu while this feature is in
   * development (config/inDevelopment.ts). Its address still opens the in-development screen.
   */
  inDevelopment?: InDevelopmentFeature;
  /** Once this feature is live, the section is for admins only (membership:manage) instead of `capability`. */
  adminOnlyWith?: InDevelopmentFeature;
  /** The menu group the page sits in. None: a top-level item. */
  group?: NavGroupId;
  /** false: a page with no menu row of its own (Create post is the Create button; Analytics is its three pages). */
  menu?: false;
  /** false: a menu row inside another section's routes (its address may carry a query). */
  route?: false;
}

export type NavGroupId = 'content' | 'publishing' | 'analytics' | 'settings';

/**
 * Marketing sections (OR-102 "initial navigation"). Each page is built by its
 * own ticket; until then the route shows a not-built-yet state.
 */
export const NAV: NavItem[] = [
  { name: 'Create post', href: '/marketing/create', icon: 'edit', capability: 'creative:write', hint: 'Write a brief, check it and generate the image', menu: false },
  { name: 'Posts', href: '/marketing/validation', icon: 'shield', capability: 'creative:read', hint: 'Every draft and its check result. Open one to carry on', regulatory: true, group: 'content' },
  { name: 'Media', href: '/marketing/media', icon: 'img', capability: 'creative:read', hint: 'Images and files you may use', group: 'content' },
  { name: 'Needs approval', href: '/marketing/approvals', icon: 'check', capability: 'approval:decide', hint: 'Posts waiting for a reviewer decision', group: 'publishing' },
  { name: 'Calendar', href: '/marketing/publications/planner', icon: 'send', capability: 'publication:manage', hint: 'Plan posts on a calendar, for several networks', group: 'publishing', route: false, inDevelopment: 'publishingPlanner' },
  { name: 'Scheduled and published', href: '/marketing/publications', icon: 'send', capability: 'publication:manage', hint: 'What was scheduled or published, and where', group: 'publishing' },
  { name: 'Ads', href: '/marketing/ads', icon: 'mega', capability: ['publication:manage', 'membership:manage'], hint: 'Run approved Facebook posts as Meta ads, and see what they spend' },
  { name: 'Analytics', href: '/marketing/insights', icon: 'chart', capability: 'analytics:read', hint: 'Content generation, compliance checks and social posts', menu: false },
  { name: 'Content generation', href: '/marketing/insights?view=generation', icon: 'chart', capability: 'analytics:read', hint: 'Jobs, images made and what they cost', group: 'analytics', route: false },
  { name: 'Compliance checks', href: '/marketing/insights?view=validation', icon: 'chart', capability: 'analytics:read', hint: 'Check results and the rules with the most problems', group: 'analytics', route: false },
  { name: 'Social posts', href: '/marketing/insights?view=social', icon: 'chart', capability: 'analytics:read', hint: 'Published posts and how people reacted', group: 'analytics', route: false },
  { name: 'Studies', href: '/marketing/studies', icon: 'study', capability: 'creative:read', adminOnlyWith: 'studyAdmin', hint: 'The studies posts are written for, and their approved facts', group: 'settings' },
  { name: 'Rulebook', href: '/marketing/rules', icon: 'doc', capability: 'creative:read', hint: 'The active policy rules every post is checked against', group: 'settings' },
  { name: 'Connected accounts', href: '/marketing/integrations', icon: 'globe', capability: ['publication:manage', 'membership:manage'], hint: 'Social accounts Marketing may post to', group: 'settings' },
  { name: 'Ad accounts', href: '/marketing/ads/accounts', icon: 'mega', capability: ['publication:manage', 'membership:manage'], hint: 'The Meta ad account of each social set, and each study\'s ad limits', group: 'settings', route: false },
  { name: 'Social sets', href: '/marketing/social-sets', icon: 'sets', capability: 'membership:manage', hint: 'Group accounts by brand or region, and choose who may use each group', group: 'settings' },
  { name: 'Team', href: '/marketing/team', icon: 'users', capability: 'membership:manage', hint: 'Who works in Marketing and their roles', inDevelopment: 'team', group: 'settings' },
  { name: 'Billing and usage', href: '/marketing/usage', icon: 'dollar', capability: 'creative:read', hint: 'What AI generation cost and what the balance can still make', inDevelopment: 'usage', group: 'settings' },
  { name: 'Billing alerts', href: '/marketing/usage?view=alerts', icon: 'bell', capability: 'creative:read', hint: 'Warnings about a low or old balance, and refused generations', inDevelopment: 'usage', group: 'settings', route: false },
];

/**
 * The menu's groups (14 Dec 2026): daily work first, setup last, the way other social tools lay
 * it out (publishing with its approvals, analytics, settings). An item with no group sits at the
 * top level. Only the group of the page you are on is open, so the menu stays short.
 */
export const NAV_GROUPS: { id: NavGroupId; name: string; icon: IconName }[] = [
  { id: 'content', name: 'Content', icon: 'doc' },
  { id: 'publishing', name: 'Publishing', icon: 'send' },
  { id: 'analytics', name: 'Analytics', icon: 'chart' },
  { id: 'settings', name: 'Settings', icon: 'gear' },
];

/** One row of the side menu: a page, or a group with its pages. */
export type MenuEntry = { kind: 'item'; item: NavItem } | { kind: 'group'; group: (typeof NAV_GROUPS)[number]; items: NavItem[] };

/**
 * The side menu: what the person may open, without the sections that have no backend yet in a
 * real build (the 7 Dec 2026 demo). The simulation lists every built section. Hiding is not
 * authorization; every route checks the capability too.
 */
/** May this person open the section? Used by the menu and by the route guard (App.tsx). */
export function mayOpen(item: NavItem, can: (c: Capability) => boolean, simulation = false): boolean {
  const needs = capabilityOf(item, simulation);
  return typeof needs === 'string' ? can(needs) : needs.some(can);
}

const shown = (i: NavItem, can: (c: Capability) => boolean, simulation: boolean): boolean =>
  mayOpen(i, can, simulation) && !(i.inDevelopment && inDevelopmentNow(i.inDevelopment, simulation));

/** The sections the person may open (Home's "Start here"): one per section, without the menu-only rows. */
export function menuItems(can: (c: Capability) => boolean, simulation: boolean): NavItem[] {
  return NAV.filter((i) => i.route !== false && shown(i, can, simulation));
}

/** The side menu in order: top-level pages and groups, each group where its first page is. A group with no page to show is left out. */
export function menuTree(can: (c: Capability) => boolean, simulation: boolean): MenuEntry[] {
  const rows = NAV.filter((i) => i.menu !== false && shown(i, can, simulation));
  const out: MenuEntry[] = [];
  for (const item of rows) {
    if (!item.group) { out.push({ kind: 'item', item }); continue; }
    const open = out.find((e) => e.kind === 'group' && e.group.id === item.group);
    if (open?.kind === 'group') open.items.push(item);
    else out.push({ kind: 'group', group: NAV_GROUPS.find((g) => g.id === item.group)!, items: [item] });
  }
  return out;
}

/** The capability a section needs now: membership:manage once its admin-only feature is live (Studies, NRC-73). */
export function capabilityOf(item: NavItem, simulation: boolean): NavItem['capability'] {
  return item.adminOnlyWith && !inDevelopmentNow(item.adminOnlyWith, simulation) ? 'membership:manage' : item.capability;
}

export const HOME_ITEM = { name: 'Home', href: '/marketing', icon: 'home' as IconName };

const pathOf = (href: string): string => href.split('?')[0];
const viewOf = (href: string): string | null => new URLSearchParams(href.split('?')[1] ?? '').get('view');

/**
 * The menu row for an address: the row with the longest matching path. Rows that share a path
 * and differ by ?view= (the Analytics pages) match on the view; no view in the address means the first.
 */
export function activeItem(pathname: string, search = ''): NavItem | undefined {
  const view = new URLSearchParams(search).get('view');
  const hits = NAV.filter((i) => pathname === pathOf(i.href) || pathname.startsWith(pathOf(i.href) + '/'))
    .sort((a, b) => pathOf(b.href).length - pathOf(a.href).length);
  const longest = hits.filter((i) => pathOf(i.href).length === pathOf(hits[0].href).length);
  return longest.find((i) => viewOf(i.href) !== null && viewOf(i.href) === view) ?? longest.find((i) => i.menu !== false) ?? longest[0];
}

export function titleFor(pathname: string, search = ''): string {
  if (pathname === HOME_ITEM.href) return HOME_ITEM.name;
  return activeItem(pathname, search)?.name ?? '';
}
