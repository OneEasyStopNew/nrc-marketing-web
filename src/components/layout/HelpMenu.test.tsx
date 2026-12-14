// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LayerProvider } from '@astryxdesign/core/Layer';
import { HELP_CENTER_PATH, HelpMenu } from './PageTour';

/**
 * The Help menu in the top bar: "Page guide" on a page that has a tour, and "Help center",
 * which opens the static help pages in a new tab.
 */
afterEach(cleanup);

const menu = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <LayerProvider><HelpMenu roles={['admin']} /></LayerProvider>
  </MemoryRouter>,
);
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Help' }));
const items = () => screen.getAllByRole('menuitem').map((el) => el.textContent);

describe('HelpMenu', () => {
  it('is the item the last tour step points at', () => {
    menu('/marketing');
    expect(screen.getByRole('button', { name: 'Help' }).getAttribute('data-tour')).toBe('guide');
  });

  it('offers the page guide and the help center on a page with a tour', () => {
    menu('/marketing');
    open();
    expect(items()).toEqual([
      expect.stringContaining('Page guide'),
      expect.stringContaining('Help center'),
    ]);
  });

  it('offers only the help center on a page without a tour', () => {
    menu('/marketing/no-such-page');
    open();
    expect(items()).toEqual([expect.stringContaining('Help center')]);
  });

  it('opens the help center in a new tab, outside the app', () => {
    menu('/marketing');
    open();
    const link = screen.getByRole('menuitem', { name: /Help center/ });
    expect(link.getAttribute('href')).toBe(`${window.location.origin}${HELP_CENTER_PATH}`);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });
});
