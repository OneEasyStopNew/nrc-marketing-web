// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { GlassImage, SavingPanel } from './Loading';

/** The Create post loading effects from the "Create post flow" prototype (3 Dec 2026). */

afterEach(cleanup);

const isLive = (el: Element | null): boolean => !!el?.querySelector('.live-text');

describe('GlassImage', () => {
  it('says what is happening and how far the job got', () => {
    render(<GlassImage ratio={1} progress={{ step: 2, label: 'Image service working', detail: '' }} />);
    expect(screen.getByRole('status').textContent).toContain('Image service working…');
    expect(isLive(screen.getByRole('status'))).toBe(true);
    expect(document.querySelector<HTMLElement>('[data-genbar-fill]')?.style.width).toBe('60%');
  });

  it('still says an image is coming before the job reports a step', () => {
    render(<GlassImage ratio={1} />);
    expect(screen.getByRole('status').textContent).toContain('Generating the image…');
    expect(document.querySelector<HTMLElement>('[data-genbar-fill]')?.style.width).toBe('0%');
  });

  it('says a new image is coming when the draft already had one', () => {
    render(<GlassImage ratio={1} again />);
    expect(screen.getByRole('status').textContent).toContain('Generating a new image…');
  });

  it('has the glass layers the stylesheet animates', () => {
    render(<GlassImage ratio={1} />);
    expect(document.querySelectorAll('[data-glass-slot] [data-blob]')).toHaveLength(3);
    expect(document.querySelector('[data-glass-slot] [data-frost]')).not.toBeNull();
    expect(document.querySelector('[data-glass-slot] [data-shine]')).not.toBeNull();
  });
});

describe('SavingPanel', () => {
  it('says the draft is saving, over shimmering blocks', () => {
    render(<SavingPanel />);
    expect(screen.getByRole('status').textContent).toContain('Saving the draft…');
    expect(isLive(screen.getByRole('status'))).toBe(true);
    expect(document.querySelectorAll('[data-sheen]').length).toBeGreaterThan(5);
  });
});
