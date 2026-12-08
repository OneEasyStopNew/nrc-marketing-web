// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IMAGE_MAX_HEIGHT, ImageFrame, fillRatio, frameWidth } from './ImageFrame';

/**
 * 8 Dec 2026: post images filled the whole column, so a 9:16 story ran far below the screen.
 * ImageFrame caps the height, takes the width from the image's shape (never wider than the
 * column) and centres it; a Preview button on hover or focus opens the image full screen.
 */

afterEach(cleanup);
// jsdom has no modal dialog; Astryx opens its dialogs with showModal.
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };

describe('frameWidth', () => {
  it('keeps a square at the height cap', () => {
    expect(frameWidth(1)).toBe(IMAGE_MAX_HEIGHT);
  });

  it('makes a tall 9:16 story narrow, so its height stays at the cap', () => {
    expect(frameWidth(9 / 16)).toBe(Math.round(IMAGE_MAX_HEIGHT * 9 / 16));
  });

  it('lets a wide 16:9 image ask for more width; the column still limits it', () => {
    expect(frameWidth(16 / 9)).toBe(Math.round(IMAGE_MAX_HEIGHT * 16 / 9));
  });

  it('takes another cap where a smaller frame fits better', () => {
    expect(frameWidth(1, 200)).toBe(200);
  });
});

describe('fillRatio (a frame that fills a side panel edge to edge)', () => {
  it('crops a tall 9:16 image to the height cap across the full width', () => {
    expect(fillRatio(9 / 16, 560)).toBe(560 / IMAGE_MAX_HEIGHT);
  });

  it('keeps a wide 16:9 image whole, since it is already under the cap', () => {
    expect(fillRatio(16 / 9, 560)).toBe(16 / 9);
  });
});

describe('ImageFrame', () => {
  const img = <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="Synthetic picture" />;

  it('opens the image full screen from its Preview button, and closes again', async () => {
    render(<ImageFrame ratio={9 / 16} preview={{ src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', alt: 'Synthetic picture' }}>{img}</ImageFrame>);
    fireEvent.click(screen.getByRole('button', { name: 'Preview the image' }));
    const viewer = await screen.findByRole('dialog');
    expect(viewer).toBeTruthy();
    expect(screen.getAllByRole('img', { name: 'Synthetic picture' }).length).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: /close/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('has no Preview button when there is nothing to open yet', () => {
    render(<ImageFrame ratio={1}>{img}</ImageFrame>);
    expect(screen.queryByRole('button', { name: 'Preview the image' })).toBeNull();
    expect(screen.getByRole('img', { name: 'Synthetic picture' })).toBeTruthy();
  });
});
