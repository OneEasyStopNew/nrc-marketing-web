import { useReducer, type ReactElement } from 'react';
import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { Center } from '@astryxdesign/core/Center';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Section } from '@astryxdesign/core/Section';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@/components/ui/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { assetDenied, isPlaceholderImage, shortHash, useAsset, type Asset } from '@/api/assets';
import { isApiError } from '@/api/errors';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { fmtDateTime } from '@/lib/utils';
import { useT } from '@/context/LanguageContext';
import { ImageFrame, videoFrameRatio } from './ImageFrame';
import { translateImageAlt } from './imageAlt';
import { initialRenewal, renewalStep } from './imageRenewal';

/**
 * A stored image (generated or uploaded), loaded through `useAsset` so only
 * images the API lets this user see are shown. The short-lived signed link is
 * used as the <img> src and nowhere else: never in a link, storage or a log.
 * When the browser cannot draw it (usually an expired link) it fetches a fresh
 * link once; see imageRenewal.ts.
 *
 * A draft's file can also be a generated video clip (NRC-10): it is played in the same frame, with
 * the browser's own controls, instead of being drawn as a picture that cannot load.
 */
export function GeneratedImagePreview({
  assetId,
  alt,
  ratio = 1,
  provenance = true,
  thumbnail = false,
}: {
  assetId: string;
  /** What the image shows, e.g. from `imageAltForBrief`; never where it came from. */
  alt: string;
  /** Width / height of the frame; the image is cropped to fill it. */
  ratio?: number;
  /** Show origin, provider, size, time and checksum under the image. Off where the page shows them already. */
  provenance?: boolean;
  /** Only the picture, filling its parent's width, with no Preview button (a small thumbnail beside other content). */
  thumbnail?: boolean;
}): ReactElement {
  // A new asset starts from scratch: no error or renewal state carries over.
  return <ImagePreview key={assetId} assetId={assetId} alt={alt} ratio={ratio} provenance={provenance} thumbnail={thumbnail} />;
}

function ImagePreview({
  assetId,
  alt,
  ratio,
  provenance,
  thumbnail,
}: {
  assetId: string;
  alt: string;
  ratio: number;
  provenance: boolean;
  thumbnail: boolean;
}): ReactElement {
  const t = useT();
  const asset = useAsset(assetId);
  const [renewal, dispatch] = useReducer(renewalStep, initialRenewal);
  const { refetch } = asset;

  // Renewal runs in the event that needs it. The reducer ignores late answers, and the
  // component is keyed by assetId, so an answer for another image cannot land here.
  const renew = async (event: 'load_failed' | 'retry'): Promise<void> => {
    const next = renewalStep(renewal, { type: event });
    dispatch({ type: event });
    if (next.phase !== 'renewing') return;
    let renewed = false;
    try {
      renewed = !(await refetch()).isError;
    } catch {
      // refetch reports errors in its result; anything thrown still ends in the "Try again" state, never a rejection.
    }
    dispatch({ type: renewed ? 'renewed' : 'renew_failed' });
  };

  const denied = assetDenied(asset.error);
  const data = denied ? undefined : asset.data;
  const isVideo = !!data?.mime_type.startsWith('video/');
  const noun = isVideo ? 'video' : 'image';
  const shownAlt = translateImageAlt(t, alt);
  const fullAlt = data && isPlaceholderImage(data) ? t('{alt} (placeholder picture)', { alt: shownAlt }) : shownAlt;
  const unavailable = isApiError(asset.error) && asset.error.kind === 'unavailable';
  const tryAgain = (): void => {
    if (renewal.phase === 'failed') void renew('retry');
    else void refetch();
  };

  const drawing = !!data?.download_url && !asset.isPending && (renewal.phase === 'loading' || renewal.phase === 'shown');
  let frame;
  if (denied) {
    frame = (
      <Notice icon="lock" title="Image not available" text="It does not exist, or it is not available to you in this organisation." />
    );
  } else if (asset.isPending || renewal.phase === 'renewing') {
    frame = (
      <div aria-hidden data-loading="">
        <Skeleton height="100%" radius="none" />
      </div>
    );
  } else if (renewal.phase === 'failed' || !data?.download_url) {
    frame = unavailable ? (
      <Notice
        icon="warn"
        title={t(`The ${noun} is temporarily unavailable`)}
        text="File storage did not answer. Try again in a minute; the rest of the draft is unchanged."
        action={tryAgain}
      />
    ) : (
      <Notice
        icon="warn"
        title={t(`The ${noun} could not be shown`)}
        text="Its link could not be renewed. Try again; the rest of the draft is unchanged."
        action={tryAgain}
      />
    );
  } else if (isVideo) {
    // The clip plays in place; only its first frames load until Play is pressed.
    frame = (
      // eslint-disable-next-line jsx-a11y/media-has-caption -- the API gives no captions file for a generated video yet
      <video
        key={renewal.attempt}
        src={data.download_url}
        controls
        preload="metadata"
        playsInline
        aria-label={shownAlt}
        onLoadedMetadata={() => dispatch({ type: 'loaded' })}
        onError={() => void renew('load_failed')}
      />
    );
  } else {
    // The attempt key draws a fresh <img> for every renewed link, even when the link text is unchanged.
    frame = (
      <img
        key={renewal.attempt}
        src={data.download_url}
        alt={fullAlt}
        onLoad={() => dispatch({ type: 'loaded' })}
        onError={() => void renew('load_failed')}
      />
    );
  }

  // One region, mounted for the component's life: a live region that appears already filled is not announced.
  const status = denied
    ? 'Image not available'
    : asset.isPending
      ? 'Loading the image'
      : renewal.phase === 'renewing'
        ? 'Renewing the image link'
        : renewal.phase === 'failed' || !data?.download_url
          ? unavailable
            ? `The ${noun} is temporarily unavailable`
            : `The ${noun} could not be shown`
          : '';
  const statusText = t(status);

  return (
    <>
      <VisuallyHidden>
        <span role="status" aria-live="polite" data-image-status="">
          {statusText}
        </span>
      </VisuallyHidden>
      {thumbnail ? (
        <AspectRatio ratio={ratio} fit={drawing ? (isVideo ? 'contain' : 'cover') : undefined}>
          {frame}
        </AspectRatio>
      ) : isVideo && data ? (
        // The clip keeps its own shape (never narrower than 3:4, so the player controls fit) and is drawn whole.
        <ImageFrame ratio={videoFrameRatio(data.width_px / data.height_px)} fit={drawing ? 'contain' : 'none'}>
          {frame}
        </ImageFrame>
      ) : (
        // At most IMAGE_MAX_HEIGHT tall and centred (8 Dec 2026); Preview opens the whole file full screen.
        <ImageFrame ratio={ratio} fit={drawing ? 'cover' : 'none'} preview={data?.download_url && renewal.phase === 'shown' ? { src: data.download_url, alt: fullAlt } : undefined}>
          {frame}
        </ImageFrame>
      )}
      {data && drawing && renewal.phase === 'shown' && !thumbnail && provenance && (
        <Section variant="transparent" padding={4}>
          <AssetProvenance asset={data} />
        </Section>
      )}
    </>
  );
}

/** Where the image came from, its size and time, and a short checksum. Always a draft for review. */
export function AssetProvenance({ asset }: { asset: Asset }): ReactElement {
  const t = useT();
  const placeholder = isPlaceholderImage(asset);
  return (
    <VStack gap={1}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Badge>Draft for review</Badge>
        {placeholder ? (
          <Badge variant="waiting">Placeholder picture, not a generated image</Badge>
        ) : (
          <Text type="body">
            {t(asset.origin === 'generated' ? 'Generated' : 'Uploaded')}
            {asset.provider && (
              <>
                {' '}
                {t('by {provider}', { provider: asset.provider })}
                {asset.model && ` (${asset.model})`}
              </>
            )}
          </Text>
        )}
      </HStack>
      <Text type="supporting" color="secondary">
        {placeholder && `${t(asset.origin === 'generated' ? 'Generated' : 'Uploaded')} · `}
        {asset.width_px}×{asset.height_px} · {fmtDateTime(asset.created_at)} · {t('Checksum')} {shortHash(asset.checksum_sha256)}
      </Text>
    </VStack>
  );
}

function Notice({ icon, title, text, action }: { icon: IconName; title: string; text: string; action?: () => void }): ReactElement {
  const t = useT();
  return (
    <Center axis="both" height="100%" padding={6}>
      <VStack gap={2} hAlign="center">
        <Icon name={icon} size={24} color="secondary" />
        <Text type="body" weight="semibold" justify="center">
          {t(title)}
        </Text>
        <Text type="supporting" color="secondary" justify="center">
          {t(text)}
        </Text>
        {action && (
          <Button variant="secondary" size="sm" icon="refresh" onClick={action}>
            Try again
          </Button>
        )}
      </VStack>
    </Center>
  );
}
