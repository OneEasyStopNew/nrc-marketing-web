import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral';

/**
 * The Astryx neutral theme as it ships (type, spacing, radius, surfaces,
 * status colours), with two changes: the accent is the NRC Connect brand blue,
 * and tooltips use the supporting text size in a narrower bubble (the "Fix in
 * place" Create post design, 3 Dec 2026), so short help reads as a small note. The selected menu item, tab and switch
 * are also bolder than the rest (3 Dec 2026). Toasts have no frame of their own: each shows only
 * its coloured message box (8 Dec 2026). Dropdown menus have a clear border (14 Dec 2026).
 * The card shadow is half as strong (14 Dec 2026).
 */
export const nrcTheme = defineTheme({
  name: 'nrc-connect',
  extends: neutralTheme,
  tokens: {
    '--color-accent': ['#2f5bd8', '#86a4ff'],
    '--color-accent-muted': ['#e8eeff', '#1c2650'],
    '--color-on-accent': ['#ffffff', '#0b0b24'],
    '--color-text-accent': ['#2246b0', '#a9beff'],
    '--color-icon-accent': ['#2246b0', '#a9beff'],
    // The shadow under every card at half of Astryx's strength, so cards sit quietly on the page (14 Dec 2026).
    '--shadow-low': '0px 1px 1px light-dark(rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.1)), 0px 2px 8px light-dark(rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.1))',
  },
  components: {
    tooltip: {
      base: {
        fontSize: 'var(--text-supporting-size)',
        lineHeight: 'var(--text-supporting-leading)',
        // 360px: half as wide again, easier to read (client review, 16 Dec 2026). Never wider than a phone.
        maxWidth: 'min(360px, calc(100vw - 32px))',
      },
    },
    // The menu item, tab or switch you are on reads bolder; the others are normal weight and a
    // softer grey, so the current page stands out (agreed 3 Dec 2026). The selected menu icon is
    // the filled one in the brand blue (selectedIcon in src/components/ui/Icon.tsx).
    'side-nav-item': {
      base: { fontWeight: 'var(--font-weight-normal)', color: 'var(--color-text-secondary)' },
      'selected:selected': { fontWeight: 'var(--font-weight-semibold)', color: 'var(--color-text-primary)' },
    },
    tab: {
      base: { fontWeight: 'var(--font-weight-normal)' },
      'selected:selected': { fontWeight: 'var(--font-weight-semibold)' },
    },
    // A date filter may be narrower than Astryx's 180px, so six filters and Clear filters fit in one
    // row on Posts without the date boxes covering each other (agreed 16 Dec 2026).
    'date-range-input': {
      base: { minWidth: '0' },
    },
    // Upload preview tiles on Check an existing post: 112px squares, as in the
    // "Images or video upload" prototype (agreed 4 Dec 2026). Astryx's own size is 64px.
    thumbnail: {
      base: { width: '112px' },
    },
    // Every toast shows only the neutral card of components/ui/ToastCard.tsx (14 Dec 2026): the
    // toast's own dark or red frame around it is taken away (agreed 8 Dec 2026).
    toast: {
      base: { padding: '0', backgroundColor: 'transparent', borderWidth: '0', boxShadow: 'none' },
      'type:error': { padding: '0', backgroundColor: 'transparent', borderWidth: '0', boxShadow: 'none' },
    },
    // Dropdown menus open over cards of the same colour, so each menu gets a thin stronger border and a
    // clearer shadow to stand apart from the card behind it (Connect an account; agreed 14 Dec 2026).
    'dropdown-menu': {
      'presentation:popover': {
        borderWidth: '1px', borderStyle: 'solid', borderColor: 'var(--color-border-emphasized)',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.14)',
      },
    },
    // A side panel has the same round corner as the page area (28px) at its top and bottom left, in
    // every part of the app (17 Dec 2026).
    drawer: {
      base: { borderStartStartRadius: '28px', borderEndStartRadius: '28px' },
    },
    'segmented-control-item': {
      base: { fontWeight: 'var(--font-weight-normal)' },
      'selected:selected': { fontWeight: 'var(--font-weight-semibold)' },
    },
  },
});
