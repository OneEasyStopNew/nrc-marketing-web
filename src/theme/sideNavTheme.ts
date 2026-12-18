import { defineTheme } from '@astryxdesign/core/theme';
import { nrcTheme } from './nrcTheme';

/**
 * The folded side menu (Praneeth, 15 Dec 2026): pointing at a one-page item (Home, Ads) shows its
 * name in the same white panel a group (Content, Settings) opens, not Astryx's black tooltip. Only
 * the side menu uses this theme (AppLayout); every other tooltip keeps the app's look.
 */
export const sideNavTheme = defineTheme({
  name: 'nrc-side-nav',
  extends: nrcTheme,
  components: {
    tooltip: {
      base: {
        fontSize: 'var(--text-body-size)',
        lineHeight: 'var(--text-body-leading)',
        maxWidth: 'min(360px, calc(100vw - 32px))',
        color: 'var(--color-text-primary)',
        backgroundColor: 'var(--color-background-surface)',
        borderWidth: '1px', borderStyle: 'solid', borderColor: 'var(--color-border-emphasized)',
        borderRadius: 'var(--radius-container)',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.14)',
        paddingBlock: '8px',
        paddingInline: '12px',
      },
    },
  },
});
