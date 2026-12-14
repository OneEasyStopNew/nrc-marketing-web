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
}

/**
 * Marketing sections (OR-102 "initial navigation"). Each page is built by its
 * own ticket; until then the route shows a not-built-yet state.
 */
export const NAV: NavItem[] = [
  { name: 'Create post', href: '/marketing/create', icon: 'edit', capability: 'creative:write', hint: 'Write a brief, check it and generate the image' },
  { name: 'Validation', href: '/marketing/validation', icon: 'shield', capability: 'creative:read', hint: 'Rule findings and the evidence behind them', regulatory: true },
  { name: 'Media', href: '/marketing/media', icon: 'img', capability: 'creative:read', hint: 'Images and files you may use' },
  { name: 'Studies', href: '/marketing/studies', icon: 'study', capability: 'creative:read', adminOnlyWith: 'studyAdmin', hint: 'The studies posts are written for, and their approved facts' },
  { name: 'Rules', href: '/marketing/rules', icon: 'doc', capability: 'creative:read', hint: 'The active policy rules every post is checked against' },
  { name: 'Approvals', href: '/marketing/approvals', icon: 'check', capability: 'approval:decide', hint: 'Posts waiting for a reviewer decision' },
  { name: 'Publications', href: '/marketing/publications', icon: 'send', capability: 'publication:manage', hint: 'What was scheduled or published, and where' },
  { name: 'Ads', href: '/marketing/ads', icon: 'mega', capability: ['publication:manage', 'membership:manage'], hint: 'Run approved Facebook posts as Meta ads, and see what they spend' },
  { name: 'Connected accounts', href: '/marketing/integrations', icon: 'globe', capability: ['publication:manage', 'membership:manage'], hint: 'Social accounts Marketing may post to' },
  { name: 'Social sets', href: '/marketing/social-sets', icon: 'sets', capability: 'membership:manage', hint: 'Group accounts by brand or region, and choose who may use each group' },
  { name: 'Dashboards', href: '/marketing/insights', icon: 'chart', capability: 'analytics:read', hint: 'Image generation, validation and social posts' },
  { name: 'Usage and balance', href: '/marketing/usage', icon: 'dollar', capability: 'creative:read', hint: 'What AI generation cost and what the balance can still make', inDevelopment: 'usage' },
  { name: 'Team', href: '/marketing/team', icon: 'users', capability: 'membership:manage', hint: 'Who works in Marketing and their roles', inDevelopment: 'team' },
];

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

export function menuItems(can: (c: Capability) => boolean, simulation: boolean): NavItem[] {
  return NAV.filter((i) => mayOpen(i, can, simulation) && !(i.inDevelopment && inDevelopmentNow(i.inDevelopment, simulation)));
}

/** The capability a section needs now: membership:manage once its admin-only feature is live (Studies, NRC-73). */
export function capabilityOf(item: NavItem, simulation: boolean): NavItem['capability'] {
  return item.adminOnlyWith && !inDevelopmentNow(item.adminOnlyWith, simulation) ? 'membership:manage' : item.capability;
}

export const HOME_ITEM = { name: 'Home', href: '/marketing', icon: 'home' as IconName };

export function titleFor(pathname: string): string {
  if (pathname === HOME_ITEM.href) return HOME_ITEM.name;
  return NAV.find((i) => pathname === i.href || pathname.startsWith(i.href + '/'))?.name ?? '';
}
