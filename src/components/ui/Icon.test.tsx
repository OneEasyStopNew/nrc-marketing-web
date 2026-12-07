import { describe, expect, it } from 'vitest';
import { HOME_ITEM, NAV } from '../../config/nav';
import { iconComponent, selectedIcon } from './Icon';

describe('selectedIcon', () => {
  // The menu item you are on shows its filled icon; an item with no filled version stays outline and looks unselected.
  it.each([HOME_ITEM, ...NAV].map((item) => [item.name, item.icon] as const))('%s has a filled icon when selected', (_name, icon) => {
    expect((selectedIcon(icon).props as { icon: unknown }).icon).not.toBe(iconComponent(icon));
  });
});
