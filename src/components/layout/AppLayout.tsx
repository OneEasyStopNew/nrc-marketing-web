import { useEffect, useRef, useState, type ReactNode, type ReactElement } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AppShell } from '@astryxdesign/core/AppShell';
import { SideNav, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav';
import { TopNav, TopNavHeading } from '@astryxdesign/core/TopNav';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Avatar as AxAvatar } from '@astryxdesign/core/Avatar';
import {
  DropdownMenu, DropdownMenuDivider, DropdownMenuGroup, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem,
} from '@astryxdesign/core/DropdownMenu';
import { SIMULATION_BUILD } from '@/config/env';
import { HOME_ITEM, menuItems, titleFor } from '@/config/nav';
import { useAuth, useSession } from '@/auth/AuthProvider';
import { useTheme } from '@/context/ThemeContext';
import { useLanguage } from '@/context/LanguageContext';
import { isLanguage } from '@/i18n/translate';
import { inDevelopmentNow } from '@/config/inDevelopment';
import { iconComponent, selectedIcon } from '@/components/ui/Icon';
import nrcLogo from '@/assets/nrc-logo.png';
import nrcLogoDark from '@/assets/nrc-logo-dark.png';
import { useToast } from '@/components/ui/Toast';
import type { MarketingContext } from '@/api/session';
import { GuideButton } from '@/components/layout/PageTour';
import { trackScrollEdges } from '@/components/ui/scrollFade';

export const ROLE_LABELS: Record<MarketingContext['roles'][number], string> = {
  creator: 'Creator', reviewer: 'Reviewer', policy_admin: 'Policy administrator', policy_approver: 'Policy approver',
  publisher: 'Publisher', admin: 'Administrator', operator: 'Operator',
};

/**
 * Open side menu width: the longest label ("Connected accounts", bold when selected) plus the
 * 16px the icons have on their left, so there is no empty band on the right (7 Dec 2026).
 * Astryx's default is 260px. Checked by e2e/side-nav.spec.ts.
 */
const MENU_WIDTH = 192;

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
  const items = menuItems(can, SIMULATION_BUILD && mode === 'simulation');
  // The Language choice is hidden in real builds until NRC has checked the Spanish (config/inDevelopment.ts).
  const languageChoice = !inDevelopmentNow('spanish', SIMULATION_BUILD && mode === 'simulation');
  const [year] = useState(() => new Date().getFullYear());
  const roles = context.roles.map((r) => t(ROLE_LABELS[r])).join(', ') || t('No role');

  // The page area fades at an edge while there is more to scroll that way (src/index.css).
  useEffect(() => {
    const area = pageTop.current?.closest<HTMLElement>('[data-page-scroll]');
    return area ? trackScrollEdges(area) : undefined;
  }, []);
  useEffect(() => { document.title = `${t(titleFor(location.pathname) || 'Marketing')} · NRC Marketing`; }, [location.pathname, t]);
  // After navigation, move focus to the page so keyboard and screen-reader users start at the content.
  useEffect(() => {
    if (lastPath.current === location.pathname) return;
    lastPath.current = location.pathname;
    document.querySelector<HTMLElement>('[role="main"]')?.focus();
  }, [location.pathname]);

  const isActive = (href: string) => (href === HOME_ITEM.href ? location.pathname === href : location.pathname === href || location.pathname.startsWith(href + '/'));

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
      menuWidth={280}
      alignment="end"
      hasChevron={false}
      button={{ label: t('Account menu'), icon: <AxAvatar name={me.display_name} size="sm" tooltip={false} />, isIconOnly: true, variant: 'ghost' }}
      header={(
        <VStack padding={3} gap={0.5}>
          <Text type="body" weight="semibold" maxLines={1}>{me.display_name}</Text>
          <Text type="supporting" color="secondary" maxLines={1}>{roles} · {context.tenant.name}</Text>
        </VStack>
      )}>
      <DropdownMenuRadioGroup label={t('Theme')} value={theme} onChange={(v) => setTheme(v as typeof theme)} hasCloseOnSelect={false}>
        <DropdownMenuRadioItem value="light" label={t('Light')} />
        <DropdownMenuRadioItem value="dark" label={t('Dark')} />
        <DropdownMenuRadioItem value="system" label={t('System')} />
      </DropdownMenuRadioGroup>
      {languageChoice && (
        <>
          <DropdownMenuDivider />
          {/* Each language is named in itself, so someone who does not read the current one still finds theirs. */}
          <DropdownMenuRadioGroup label={t('Language')} value={language} onChange={(v) => { if (isLanguage(v)) setLanguage(v); }} hasCloseOnSelect={false}>
            <DropdownMenuRadioItem value="en" label="English" />
            <DropdownMenuRadioItem value="es" label="Español" />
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

  return (
    <>
      <AppShell
        // Elevated (Astryx default): navigation on the wash background, the page on a raised panel,
        // so the page's cards no longer blend into one flat background (agreed 3 Dec 2026).
        variant="elevated"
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
            endContent={<HStack gap={2} vAlign="center"><GuideButton roles={context.roles} />{accountMenu}</HStack>}
          />
        )}
        sideNav={(
          <SideNav collapsible={{ hasButton: true, buttonLabel: t('Collapse sidebar') }} resizable={{ defaultWidth: MENU_WIDTH, minWidth: MENU_WIDTH, maxWidth: 260 }} aria-label={t('Main')}>
            <SideNavSection title={t('Overview')} isHeaderHidden>
              <SideNavItem label={t(HOME_ITEM.name)} icon={iconComponent(HOME_ITEM.icon)} selectedIcon={selectedIcon(HOME_ITEM.icon)} href={HOME_ITEM.href} isSelected={isActive(HOME_ITEM.href)} />
            </SideNavSection>
            {items.length > 0 && (
              <SideNavSection title={t('Marketing')}>
                {items.map((item) => (
                  <SideNavItem key={item.href} label={t(item.name)} icon={iconComponent(item.icon)} selectedIcon={selectedIcon(item.icon)} href={item.href} isSelected={isActive(item.href)}
                    onClick={(e) => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); void navigate(item.href); } }} />
                ))}
              </SideNavSection>
            )}
          </SideNav>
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
                <Text type="supporting" color="secondary">
                  {t('© {year} National Research Centers · NRC Connect by Octavo Lab AI Technology Solutions', { year })}
                </Text>
              </VStack>
            </LayoutFooter>
          )}
        />
      </AppShell>
    </>
  );
}


