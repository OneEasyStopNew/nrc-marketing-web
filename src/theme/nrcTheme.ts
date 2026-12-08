import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral';

/**
 * The Astryx neutral theme as it ships (type, spacing, radius, surfaces,
 * status colours), with two changes: the accent is the NRC Connect brand blue,
 * and tooltips use the supporting text size in a narrower bubble (the "Fix in
 * place" Create post design, 3 Dec 2026), so short help reads as a small note. The selected menu item, tab and switch
 * are also bolder than the rest (3 Dec 2026). Toasts have no frame of their own: each shows only
 * its coloured message box (8 Dec 2026).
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
  },
  components: {
    tooltip: {
      base: {
        fontSize: 'var(--text-supporting-size)',
        lineHeight: 'var(--text-supporting-leading)',
        maxWidth: '240px',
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
    // Upload preview tiles on Check an existing post: 112px squares, as in the
    // "Images or video upload" prototype (agreed 4 Dec 2026). Astryx's own size is 64px.
    thumbnail: {
      base: { width: '112px' },
    },
    // Every toast shows only the page's coloured message box (components/ui/ToastCard.tsx): the
    // toast's own dark or red frame around it is taken away (agreed 8 Dec 2026).
    toast: {
      base: { padding: '0', backgroundColor: 'transparent', borderWidth: '0', boxShadow: 'none' },
      'type:error': { padding: '0', backgroundColor: 'transparent', borderWidth: '0', boxShadow: 'none' },
    },
    'segmented-control-item': {
      base: { fontWeight: 'var(--font-weight-normal)' },
      'selected:selected': { fontWeight: 'var(--font-weight-semibold)' },
    },
  },
});
