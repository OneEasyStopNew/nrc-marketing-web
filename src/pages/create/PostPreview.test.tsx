// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { PostPreview } from './parts';

/**
 * The post preview on Create post while an image job runs: the picture area
 * shows a spinning circle, so the creator sees on the preview itself that the
 * image is being made.
 */

const WAITING_TEXT = 'The image is generated from the brief after it passes validation.';
const show = (props: Partial<Parameters<typeof PostPreview>[0]> = {}): void => {
  render(<PostPreview tenantName="NRC (simulation)" caption="Placeholder caption (simulation)." {...props} />);
};

afterEach(cleanup);

describe('PostPreview while generating', () => {
  it('shows a spinner named "Generating the image" when there is no image yet', () => {
    show({ generating: true });
    expect(screen.getByRole('progressbar', { name: 'Generating the image' })).toBeTruthy();
  });

  it('replaces the "image comes later" note while the job runs', () => {
    show({ generating: true });
    expect(screen.queryByText(WAITING_TEXT)).toBeNull();
  });

  it('says a new image is being made when the draft already has one', () => {
    show({ generating: true, image: { assetId: 'sim-asset-0001', alt: 'Generated image for the brief' } });
    expect(screen.getByRole('progressbar', { name: 'Generating a new image' })).toBeTruthy();
    // The earlier picture is not the result of this job, so it is not shown as if it were.
    expect(screen.queryByRole('img', { name: 'Generated image for the brief' })).toBeNull();
  });

  it('keeps who posts and the caption visible while the job runs', () => {
    show({ generating: true });
    // The name is there twice: once for the avatar, once as text.
    expect(screen.getAllByText('NRC (simulation)').length).toBeGreaterThan(0);
    expect(screen.getByText('Placeholder caption (simulation).')).toBeTruthy();
  });

  it('shows no spinner when nothing is being generated', () => {
    show();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByText(WAITING_TEXT)).toBeTruthy();
  });
});
