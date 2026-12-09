import { useState, type ReactElement } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import type { ClientCreative, VersionedCreative } from '@/api/clientCreatives';
import type * as S from '@/api/schemas.gen';
import { GeneratedImagePreview } from '@/components/media/GeneratedImagePreview';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { useT } from '@/context/LanguageContext';
import { MoveButtons, moveItem } from './order';

/** Saves a new version from a manual change; false when it was not saved. */
export type SaveVersion = (body: S.ManualReplacement) => Promise<VersionedCreative | null>;

/**
 * The order the carousel images are posted in. Changing it saves a new version, because the
 * order is part of what was checked. Remount it with key={creative.version} so a new version
 * starts from the saved order.
 */
export function CarouselOrder({ creative, canEdit, saving, onSave }: {
  creative: ClientCreative;
  canEdit: boolean;
  saving: boolean;
  onSave: SaveVersion;
}): ReactElement | null {
  const t = useT();
  const media = creative.current.media;
  const [order, setOrder] = useState(() => media.map((m) => m.asset_id));
  if (media.length < 2) return null;

  const was = new Map(media.map((m) => [m.asset_id, m.position]));
  const changed = order.join() !== media.map((m) => m.asset_id).join();

  return (
    <Card>
      <CardHead title={t('Image order')} icon="sort" />
      <CardBody>
        <Text type="body" color="secondary">
          {t('The carousel shows the images in this order. A new order saves as version {n} and is checked again.', { n: creative.version + 1 })}
        </Text>
        <List hasDividers density="compact" aria-label={t('Carousel order')}>
          {order.map((assetId, i) => {
            const name = t('Image {n}', { n: (was.get(assetId) ?? i) + 1 });
            return (
              <ListItem key={assetId}
                label={(
                  <HStack gap={3} vAlign="center">
                    <VStack width={48}><GeneratedImagePreview assetId={assetId} alt={name} thumbnail provenance={false} /></VStack>
                    <Text type="body">{i + 1}. {name}{was.get(assetId) !== i ? ` ${t('(was {n})', { n: (was.get(assetId) ?? i) + 1 })}` : ''}</Text>
                  </HStack>
                )}
                endContent={canEdit ? <MoveButtons index={i} count={order.length} name={name} disabled={saving} onMove={(from, to) => setOrder((o) => moveItem(o, from, to))} /> : undefined} />
            );
          })}
        </List>
        {canEdit && changed && (
          <HStack gap={2} wrap="wrap">
            <Button variant="secondary" icon="check" loading={saving}
              onClick={() => void onSave({ media_asset_ids: order, note: 'Changed the image order' })}>
              {t('Save order as version {n}', { n: creative.version + 1 })}
            </Button>
            <Button variant="ghost" onClick={() => setOrder(media.map((m) => m.asset_id))}>Undo</Button>
          </HStack>
        )}
      </CardBody>
    </Card>
  );
}
