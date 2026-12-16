import { forwardRef, type AnchorHTMLAttributes, type ReactNode, type ReactElement } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Theme } from '@astryxdesign/core/theme';
import { LinkProvider } from '@astryxdesign/core/Link';
import { LayerProvider } from '@astryxdesign/core/Layer';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { useTheme } from '@/context/ThemeContext';
import { nrcTheme } from './nrcTheme';
import { useAnyDrawerOpen } from '@/components/ui/drawerOpen';
import { isAppPath, safeExternalHref } from '@/lib/safeUrl';

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { href?: string; to?: string };

/**
 * Every Astryx Link and Button-with-href renders through this. In-app paths go
 * through React Router (no full page reload); in-page anchors stay anchors;
 * anything else must be an http(s), mailto or tel URL. Some destinations come
 * from the server (study contact URL, publication permalink, activity link),
 * so an unsafe one (`javascript:`, `data:`, `//host`) is shown as plain text,
 * never as a link (JS-33). Another site always opens in a new tab. New tabs never get access to this window.
 */
const AppLink = forwardRef<HTMLAnchorElement, LinkProps>(({ href, to, target, rel, children, ...rest }, ref) => {
  const dest = to ?? href ?? '';
  const safeRel = target === '_blank' ? 'noopener noreferrer' : rel;
  if (isAppPath(dest)) return <RouterLink ref={ref} to={dest} target={target} rel={safeRel} {...rest}>{children}</RouterLink>;
  if (dest.startsWith('#')) return <a ref={ref} href={dest} target={target} rel={safeRel} {...rest}>{children}</a>;
  const safe = safeExternalHref(dest);
  if (!safe) return <span className={rest.className} style={rest.style} id={rest.id}>{children}</span>;
  // Another site always opens in a new tab (agreed 14 Dec 2026), so Marketing stays open behind it.
  if (/^https?:/i.test(safe)) return <a ref={ref} href={safe} {...rest} target="_blank" rel="noopener noreferrer">{children}</a>;
  return <a ref={ref} href={safe} target={target} rel={safeRel} {...rest}>{children}</a>;
});
AppLink.displayName = 'AppLink';

/**
 * NRC Connect theme for every Astryx component, following the app's light/dark choice.
 * Messages are toasts, not boxes in the page (14 Dec 2026): bottom-right on a computer, at the
 * top on a phone, where a bottom toast would cover the page's main button. While a side drawer
 * is open they sit bottom-left, off the drawer's footer buttons.
 */
export function AstryxProvider({ children }: { children: ReactNode }): ReactElement {
  const { resolved } = useTheme();
  const phone = useMediaQuery('(max-width: 640px)');
  const drawer = useAnyDrawerOpen();
  const position = phone ? 'topEnd' : drawer ? 'bottomStart' : 'bottomEnd';
  return (
    <Theme theme={nrcTheme} mode={resolved}>
      {/* Links outside, toasts inside: a link in a toast must also go through React Router, or it reloads the app. */}
      <LinkProvider component={AppLink}>
        <LayerProvider toast={{ position, maxVisible: 5 }}>{children}</LayerProvider>
      </LinkProvider>
    </Theme>
  );
}
