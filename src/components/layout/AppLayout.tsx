import { useEffect, useRef, useState, type ReactNode, type ReactElement } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AppShell } from '@astryxdesign/core/AppShell';
import { SideNav, SideNavCollapseButton, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav';
import { TopNav, TopNavHeading } from '@astryxdesign/core/TopNav';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@/components/ui/Text';
import { Avatar as AxAvatar } from '@astryxdesign/core/Avatar';
import {
  DropdownMenu, DropdownMenuDivider, DropdownMenuGroup, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem,
} from '@astryxdesign/core/DropdownMenu';
import { APP_VERSION, BUILD_DATE, BUILD_ID, SIMULATION_BUILD, buildLabel } from '@/config/env';
import { HOME_ITEM, activeItem, menuTree, titleFor, type NavItem } from '@/config/nav';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { useTheme } from '@/context/ThemeContext';
import { Theme } from '@astryxdesign/core/theme';
import { sideNavTheme } from '@/theme/sideNavTheme';
import { useLanguage, useT } from '@/context/LanguageContext';
import { isLanguage } from '@/i18n/translate';
import { inDevelopmentNow } from '@/config/inDevelopment';
import { Icon, iconComponent, selectedIcon } from '@/components/ui/Icon';
import nrcLogo from '@/assets/nrc-logo.png';
import nrcLogoDark from '@/assets/nrc-logo-dark.png';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import type { MarketingContext } from '@/api/session';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { HelpMenu } from '@/components/layout/PageTour';
import { MoreLink } from '@/components/ui/ReadMore';
import { trackScrollEdges } from '@/components/ui/scrollFade';

export const ROLE_LABELS: Record<MarketingContext['roles'][number], string> = {
  creator: 'Creator', reviewer: 'Reviewer', policy_admin: 'Policy administrator', policy_approver: 'Policy approver',
  publisher: 'Publisher', admin: 'Administrator', operator: 'Operator',
};

const CREATE_WAYS = [
  { href: '/marketing/create', icon: 'edit', label: 'Create with AI', description: 'Write a brief and generate the post' },
  { href: '/marketing/create/check', icon: 'shield', label: 'Check a post I already have', description: 'Upload your own post and check it' },
] as const;

/**
 * Open side menu width: the longest label ("Scheduled and published", inside a group, bold when selected) plus the
 * 16px the icons have on their left, so there is no empty band on the right (7 Dec 2026).
 * Astryx's default is 260px. Checked by e2e/side-nav.spec.ts.
 */
const MENU_WIDTH = 224;

/** Account menu width. Astryx reads menuWidth as a minimum, so the header holds the width itself. */
const ACCOUNT_MENU_WIDTH = 280;

/** Roles from the widest to the narrowest, so a person's main role is the one shown first. */
const ROLE_ORDER: MarketingContext['roles'][number][] = ['admin', 'policy_admin', 'policy_approver', 'reviewer', 'publisher', 'creator', 'operator'];

/** A person's role names, main role first. */
export function roleNames(roles: readonly MarketingContext['roles'][number][]): string[] {
  return [...roles].sort((a, b) => ROLE_ORDER.indexOf(a) - ROLE_ORDER.indexOf(b)).map((r) => ROLE_LABELS[r]);
}

/**
 * A person's roles, main role first: two of them, then "…" and Read more in the same sentence; Read less
 * closes the rest (Praneeth, 16 Dec 2026, option 1B).
 * Used in the account menu and on Home.
 */
export function RolesLine({ roles, after }: { roles: string[]; after?: string }): ReactElement {
  const [open, setOpen] = useState(false);
  const t = useT();
  const long = roles.length > 2;
  const names = roles.map((r) => t(r));
  const all = `${names.join(', ') || t('No role')}${after ? ` ${after}` : ''}`;
  return (
    <Text type="supporting" color="secondary">
      {long && !open ? `${names.slice(0, 2).join(', ')}… ` : `${all} `}
      {long && <MoreLink open={open} onToggle={() => setOpen((o) => !o)} />}
    </Text>
  );
}

/** The account menu's top: name, organisation and roles, at one fixed width for every user. */
function AccountHeader({ name, roles, tenant }: { name: string; roles: string[]; tenant: string }): ReactElement {
  return (
    <VStack padding={3} gap={0.5} width={ACCOUNT_MENU_WIDTH}>
      <Text type="body" weight="semibold" maxLines={1}>{name}</Text>
      <Text type="supporting" color="secondary" maxLines={1}>{tenant}</Text>
      <RolesLine roles={roles} />
    </VStack>
  );
}

/**
 * Signed-in frame on Astryx AppShell: top bar (product, organisation switcher,
 * account menu), a side navigation listing only what the server granted, and
 * the page. Menu visibility is usability only; every route checks the
 * capability too, and the API checks every request.
 */
export function AppLayout({ children }: { children: ReactNode }): ReactElement {
  const { signOut, switchTenant, chooseTenant, can, simulation, mode } = useAuth();
  const { me, context } = useSession();
  const { theme, resolved, setTheme } = useTheme();
  const { language, setLanguage, t } = useLanguage();
  const { toast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const lastPath = useRef(location.pathname);
  const pageTop = useRef<HTMLDivElement>(null);
  // Real builds leave out the sections with no backend yet; the simulation lists them all (config/nav.ts).
  const menu = menuTree(can, SIMULATION_BUILD && mode === 'simulation');
  const [year] = useState(() => new Date().getFullYear());
  const roleList = roleNames(context.roles);
  // The Language choice (English or Spanish) is hidden while `spanish` is on in config/inDevelopment.ts.
  const languageChoice = !inDevelopmentNow('spanish', SIMULATION_BUILD && mode === 'simulation');

  // The page area fades at an edge while there is more to scroll that way (src/index.css).
  useEffect(() => {
    const area = pageTop.current?.closest<HTMLElement>('[data-page-scroll]');
    return area ? trackScrollEdges(area) : undefined;
  }, []);
  useEffect(() => { document.title = `${t(titleFor(location.pathname, location.search) || 'Marketing')} · NRC Marketing`; }, [location.pathname, location.search, t]);
  // After navigation, move focus to the page so keyboard and screen-reader users start at the content.
  useEffect(() => {
    if (lastPath.current === location.pathname) return;
    lastPath.current = location.pathname;
    document.querySelector<HTMLElement>('[role="main"]')?.focus();
  }, [location.pathname]);

  const current = activeItem(location.pathname, location.search);
  const isActive = (href: string) => (href === HOME_ITEM.href ? location.pathname === href : current?.href === href);
  // One group open at a time keeps the menu short: the group of the page you are on, plus any you open yourself.
  const [hot, setHot] = useState<string | null>(null);
  // Folded side menu: the Create post button becomes a blue square with a plus (option A, 15 Dec 2026).
  const [folded, setFolded] = useState(false);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  // Phone menu: it closes when the page changes, also after a Create post choice, which is a dropdown
  // item and not a menu link, so the menu no longer stays over the new page (17 Dec 2026).
  const [phoneMenuOpen, setPhoneMenuOpen] = useState(false);
  const pageKey = location.pathname + location.search;
  const [menuPage, setMenuPage] = useState(pageKey);
  if (menuPage !== pageKey) { setMenuPage(pageKey); setPhoneMenuOpen(false); }
  const isClosed = (id: string) => (current?.group === id ? false : toggled[id] ?? true);
  const row = (item: NavItem) => (
    <SideNavItem key={item.href} label={t(item.name)} icon={item.group ? undefined : iconComponent(item.icon)} selectedIcon={item.group ? undefined : selectedIcon(item.icon)}
      href={item.href} isSelected={isActive(item.href)}
      onClick={(e) => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); void navigate(item.href); } }} />
  );

  const orgSwitcher = me.tenants.length > 1 ? (
    <DropdownMenu
      button={{ label: t('Organisation: {name}. Change organisation', { name: context.tenant.name }), children: context.tenant.name, variant: 'ghost', size: 'sm' }}
      menuWidth={260}>
      <DropdownMenuRadioGroup label={t('Organisation')} value={context.tenant.tenant_id}
        onChange={(id) => { if (id !== context.tenant.tenant_id) chooseTenant(id); }}>
        {me.tenants.map((t) => <DropdownMenuRadioItem key={t.tenant_id} value={t.tenant_id} label={t.name} />)}
      </DropdownMenuRadioGroup>
    </DropdownMenu>
  ) : (
    <Text type="supporting" color="secondary" maxLines={1}>{context.tenant.name}</Text>
  );

  const accountMenu = (
    <DropdownMenu
      menuWidth={ACCOUNT_MENU_WIDTH}
      alignment="end"
      hasChevron={false}
      button={{ label: t('Account menu'), icon: <AxAvatar name={me.display_name} size="sm" tooltip={false} />, isIconOnly: true, variant: 'ghost' }}
      header={<AccountHeader name={me.display_name} roles={roleList} tenant={context.tenant.name} />}>
      <DropdownMenuRadioGroup label={t('Theme')} value={theme} onChange={(v) => setTheme(v as typeof theme)} hasCloseOnSelect={false}>
        <DropdownMenuRadioItem value="light" label={t('Light')} icon={theme === 'light' ? selectedIcon('sun') : iconComponent('sun')} />
        <DropdownMenuRadioItem value="dark" label={t('Dark')} icon={theme === 'dark' ? selectedIcon('moon') : iconComponent('moon')} />
        <DropdownMenuRadioItem value="system" label={t('System')} icon={theme === 'system' ? selectedIcon('screen') : iconComponent('screen')} />
      </DropdownMenuRadioGroup>
      {languageChoice && (
        <>
          <DropdownMenuDivider />
          {/* English or Spanish for every screen (15 Dec 2026). Each language is named in itself, so someone who does not read the current one still finds theirs. */}
          <DropdownMenuRadioGroup label={t('Language')} value={language} onChange={(v) => { if (isLanguage(v)) setLanguage(v); }} hasCloseOnSelect={false}>
            <DropdownMenuRadioItem value="en" label="English" icon={iconComponent('globe')} />
            <DropdownMenuRadioItem value="es" label="Español" icon={iconComponent('globe')} />
          </DropdownMenuRadioGroup>
        </>
      )}
      {me.tenants.length > 1 && (
        <>
          <DropdownMenuDivider />
          <DropdownMenuItem icon={iconComponent('globe')} label={t('Change organisation')} onClick={() => switchTenant()} />
        </>
      )}
      {SIMULATION_BUILD && simulation && (
        <>
          <DropdownMenuDivider />
          <DropdownMenuGroup title={t('Simulation')}>
            <DropdownMenuItem icon={iconComponent('clock')} label={t('Expire access token')}
              onClick={() => { simulation.expireAccessToken(); toast(t('Access token expired'), 'waiting', t('The next request refreshes it once and retries.')); }} />
            <DropdownMenuItem icon={iconComponent('lock')} label={t('End session')}
              onClick={() => { simulation.endSession(); toast(t('Session ended on the server'), 'waiting', t('The next request fails to refresh and signs you out.')); }} />
          </DropdownMenuGroup>
        </>
      )}
      <DropdownMenuDivider />
      <DropdownMenuItem icon={iconComponent('logout')} label={t('Sign out')} onClick={() => signOut()} />
    </DropdownMenu>
  );

  // Each way explains itself only while it is pointed at or focused (14 Dec 2026).
  // Blue and as wide as the menu rows: it is what most people come to do (Praneeth, 14 Dec 2026).
  // Create is an action, not a place: one button above the menu, with the two ways to start a post.
  const createMenu = (
    <DropdownMenu menuWidth={300}
      // Folded, the menu is 48px wide: an icon-only blue square that opens the same two ways beside the menu.
      placement={folded ? 'end' : 'below'}
      button={folded
        ? { label: t('Create post'), variant: 'primary', isIconOnly: true, icon: <Icon name="plus" />, tooltip: t('Create post') }
        : { label: t('Create post'), children: t('Create post'), variant: 'primary', width: '100%', icon: <Icon name="plus" /> }}>
      {CREATE_WAYS.map((w) => (
        <DropdownMenuItem key={w.href} icon={iconComponent(w.icon)} label={t(w.label)} description={hot === w.href ? t(w.description) : undefined}
          onPointerEnter={() => setHot(w.href)} onPointerLeave={() => setHot(null)} onFocus={() => setHot(w.href)} onBlur={() => setHot(null)}
          onClick={() => void navigate(w.href)} />
      ))}
    </DropdownMenu>
  );

  return (
    <>
      <AppShell
        // Elevated (Astryx default): navigation on the wash background, the page on a raised panel,
        // so the page's cards no longer blend into one flat background (agreed 3 Dec 2026).
        variant="elevated"
        mobileNav={{ isOpen: phoneMenuOpen, onOpenChange: setPhoneMenuOpen }}
        topNav={(
          <TopNav
            label={t('Top')}
            heading={(
              <TopNavHeading
                heading="NRC Connect · Marketing"
                headingHref={HOME_ITEM.href}
                // National Research Centers logo, as supplied (not in a circle). The dark-theme copy has white lettering.
                // alt is empty: the heading next to it already names the link.
                logo={<img src={resolved === 'dark' ? nrcLogoDark : nrcLogo} alt="" height={36} width={80} />}
              />
            )}
            startContent={orgSwitcher}
            endContent={<HStack gap={2} vAlign="center"><HelpMenu roles={context.roles} />{accountMenu}</HStack>}
          />
        )}
        sideNav={(
          <Theme theme={sideNavTheme} mode={resolved}>
          <SideNav topContent={can('creative:write') ? createMenu : undefined}
            collapsible={{ hasButton: false, isCollapsed: folded, onCollapsedChange: setFolded }}
            // Open, the fold button says "Collapse" beside its arrow (Praneeth, 15 Dec 2026); folded, the rail is
            // 48px wide, so it is the arrow alone, named "Expand sidebar" for screen readers and on hover.
            footerIcons={folded
              ? <SideNavCollapseButton aria-label={t('Expand sidebar')} />
              // Astryx's own fold button is a 28px square in this row, so the word would not fit in it.
              : <Button variant="ghost" size="sm" icon="chev-left" onClick={() => setFolded(true)}>Collapse</Button>} resizable={{ defaultWidth: MENU_WIDTH, minWidth: MENU_WIDTH, maxWidth: 260 }} aria-label={t('Main')}>
            <SideNavSection title={t('Overview')} isHeaderHidden>
              <SideNavItem label={t(HOME_ITEM.name)} icon={iconComponent(HOME_ITEM.icon)} selectedIcon={selectedIcon(HOME_ITEM.icon)} href={HOME_ITEM.href} isSelected={isActive(HOME_ITEM.href)} />
            </SideNavSection>
            {menu.length > 0 && (
              <SideNavSection title={t('Marketing')} isHeaderHidden>
                {menu.map((entry) => (entry.kind === 'item' ? row(entry.item) : (
                  <SideNavItem key={entry.group.id} label={t(entry.group.name)} icon={current?.group === entry.group.id ? selectedIcon(entry.group.icon) : iconComponent(entry.group.icon)}
                    // Marks the group you are inside: bold with the filled icon, without the selected fill, which is the page's (src/index.css).
                    data-nav-group={current?.group === entry.group.id ? 'current' : undefined}
                    collapsible={{ isCollapsed: isClosed(entry.group.id), onCollapsedChange: (c) => setToggled((t) => ({ ...t, [entry.group.id]: c })) }}>
                    {entry.items.map(row)}
                  </SideNavItem>
                )))}
              </SideNavSection>
            )}
          </SideNav>
          </Theme>
        )}>
        {/* Fill height: the page scrolls inside the content area and the footer stays at the bottom of the screen. */}
        <Layout
          content={(
            // data-page-scroll: the page keeps its scrollbar's space, so it never shifts sideways when it grows past the screen;
            // data-thin-scroll: a slim scrollbar, like the Create post Post column (src/index.css).
            <LayoutContent padding={0} data-page-scroll="" data-thin-scroll="" data-scroll-fade="">
              {/* Padding sits on the stack, not on LayoutContent: Table bleeds past LayoutContent padding (as in the Astryx table template). */}
              <VStack ref={pageTop} key={location.pathname} gap={8} padding={6}>{children}</VStack>
            </LayoutContent>
          )}
          footer={(
            <LayoutFooter hasDivider padding={0}>
              {/* Same side padding as the page above, so the line starts where the content starts. */}
              <VStack paddingInline={6} paddingBlock={3}>
                {/* The version on the right; pointing at it says exactly which deploy is on screen (NRC-91). */}
                <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
                  <Text type="supporting" color="secondary">
                    {t('© {year} National Research Center (NRC) · Connected by Octavolab AI technology solutions', { year })}
                  </Text>
                  <Tooltip content={buildLabel(BUILD_ID, BUILD_DATE)}>
                    <Text type="supporting" color="secondary" data-build={BUILD_ID}>{t('Version {version}', { version: APP_VERSION })}</Text>
                  </Tooltip>
                </HStack>
              </VStack>
            </LayoutFooter>
          )}
        />
      </AppShell>
    </>
  );
}


