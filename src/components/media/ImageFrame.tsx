import { useState, type ReactElement, type ReactNode } from 'react';
import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Lightbox } from '@astryxdesign/core/Lightbox';
import { Overlay } from '@astryxdesign/core/Overlay';
import { Button } from '@/components/ui/Button';
import { useT } from '@/context/LanguageContext';
import { translateImageAlt } from './imageAlt';

/** The tallest a post image is drawn inside a page (8 Dec 2026): a 9:16 story stays on screen. */
export const IMAGE_MAX_HEIGHT = 420;

/**
 * The frame shape for a video: its own shape, but never narrower than 3:4, so the browser's player
 * controls (play, time, sound, full screen) have room even for a 9:16 reel. The video is drawn whole inside.
 */
export const videoFrameRatio = (ratio: number): number => Math.max(ratio, 3 / 4);

/** The width that keeps an image of this shape at most `maxHeight` tall. The column still caps it. */
export const frameWidth = (ratio: number, maxHeight = IMAGE_MAX_HEIGHT): number => Math.round(maxHeight * ratio);

/**
 * The frame's shape when it fills a known width edge to edge (a side panel): the image's own shape,
 * unless that would be taller than `maxHeight`; then the frame is cut to `maxHeight` and the picture
 * is cropped (cover) to it.
 */
export const fillRatio = (ratio: number, width: number, maxHeight = IMAGE_MAX_HEIGHT): number => Math.max(ratio, width / maxHeight);

/**
 * One frame for every post image and video in a page: at most `maxHeight` tall, its width from the
 * image's shape and never wider than the column, centred. With `fillWidth` it fills that width edge
 * to edge instead, cropping the height to `maxHeight` (the Media side panel, 8 Dec 2026). With
 * `preview`, pointing at the frame, tabbing to it or tapping it shows a Preview button that opens
 * the whole image full screen (Astryx Lightbox, with zoom), as the uploaded files do on Check an
 * existing post. Layout comes from Astryx props only.
 */
export function ImageFrame({ ratio, fit = 'cover', maxHeight = IMAGE_MAX_HEIGHT, fillWidth, preview, children }: {
  /** Width / height of the image or of its post format. */
  ratio: number;
  /** cover crops to the post format; contain shows the whole stored file; none lets the child size itself (a loading or error notice). */
  fit?: 'cover' | 'contain' | 'none';
  maxHeight?: number;
  /** Fill this width (in px, the width of the panel it sits in) and crop the height to `maxHeight`. */
  fillWidth?: number;
  /** The image to open full screen; left out while there is nothing to open (loading, an error). */
  preview?: { src: string; alt: string; caption?: string };
  /** One child: the image, video or placeholder drawn in the frame. */
  children: ReactNode;
}): ReactElement {
  const t = useT();
  const [open, setOpen] = useState(false);
  const shape = fillWidth ? fillRatio(ratio, fillWidth, maxHeight) : ratio;
  const frame = <AspectRatio ratio={shape} fit={fillWidth ? 'cover' : fit === 'none' ? undefined : fit}>{children}</AspectRatio>;
  const shown = preview ? (
    <Overlay showOn="hover" align="center" content={(
      <Button size="sm" icon="eye" aria-label={t('Preview the image')} onClick={() => setOpen(true)}>Preview</Button>
    )}>
      {/* Astryx shows hover content on focus within the frame, but hides the button itself until
          then, so the keyboard needs one stop on the image first: Tab shows Preview, Tab again reaches it. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the keyboard stop described above */}
      <div tabIndex={0} data-image-focus="" aria-label={t('{alt}. Press Tab for Preview.', { alt: translateImageAlt(t, preview.alt) })}>{frame}</div>
    </Overlay>
  ) : frame;
  // Only on the page while open, so the viewer's words are not read out with the page.
  const viewer = preview && open
    ? <Lightbox isOpen onOpenChange={setOpen} hasZoom media={{ src: preview.src, alt: translateImageAlt(t, preview.alt), caption: preview.caption }} />
    : null;
  if (fillWidth) return <VStack width="100%">{shown}{viewer}</VStack>;
  return (
    <HStack hAlign="center">
      <VStack width={frameWidth(ratio, maxHeight)} maxWidth="100%">{shown}</VStack>
      {viewer}
    </HStack>
  );
}
