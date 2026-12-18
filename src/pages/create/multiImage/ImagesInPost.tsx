import { useState, type ReactElement } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckboxList, CheckboxListItem } from '@astryxdesign/core/CheckboxList';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { PlatformLogo } from '@/components/ui/PlatformLogo';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@/components/ui/Text';
import { Thumbnail } from '@astryxdesign/core/Thumbnail';
import { useSession } from '@/auth/AuthProvider';
import { approvalsApi } from '@/api/approvals';
import { assetsApi } from '@/api/assets';
import { channelCapabilitiesApi } from '@/api/channelCapabilities';
import type { Creative } from '@/api/creatives';
import { mediaItemsApi, mediaItemsProblem, multiImageRule, type MediaItemsRead, type MultiImageRule } from '@/api/mediaItems';
import { GeneratedImagePreview } from '@/components/media/GeneratedImagePreview';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert, EmptyState, ListPager } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/context/LanguageContext';
import { useCursorList } from '@/lib/useCursorList';
import { mediaName } from '@/pages/media/mediaLabels';
import { QueryState } from '@/pages/shared/ui';
import { MoveButtons, moveItem } from '../clientPost/order';
import { imageCheck, listableImages, listProblem, networkName, sameList } from './multiImageRules';

/**
 * "Images in this post" on a feed image draft (NRC-32, API #100; NRC-34/36 in #106): pick 2 or more of
 * the version's images, put them in the order they are shown, and check each one. The list is saved
 * whole (PUT /creatives/{id}/media-items) and binds the approval, so any change of it needs a new
 * approval. Each image's check and blockers come from the version's approval manifest, which lists
 * one image run per image. Behind the multiImage flag (config/inDevelopment.ts).
 */
export function ImagesInPost({ creative, etag, canEdit, onCheck, checking }: {
  creative: Creative;
  etag: string;
  canEdit: boolean;
  /** Starts the image check of one image; absent when the person can't run checks now. */
  onCheck?: (assetId: string) => void;
  checking?: boolean;
}): ReactElement {
  const { context } = useSession();
  const t = useT();
  const tenant = context.tenant.tenant_id;
  const registry = useQuery({
    queryKey: ['channel-capabilities', tenant],
    queryFn: ({ signal }) => channelCapabilitiesApi.registry(signal),
    staleTime: 5 * 60_000,
  });
  const rule = multiImageRule(registry.data?.items, creative.channel);
  const listKey = ['media-items', tenant, creative.id, creative.version];
  const list = useQuery({
    queryKey: listKey,
    queryFn: ({ signal }) => mediaItemsApi.get(creative.id, creative.version, signal),
    enabled: !!rule,
  });

  if (registry.isPending) return <Text type="supporting" color="secondary">{t('Loading what this network takes.')}</Text>;
  if (!rule) {
    return (
      <HStack gap={1.5} vAlign="center">
        <PlatformLogo platform={creative.channel} size={16} decorative />
        <Text type="body" color="secondary">{t('Not available: {network} posts from this app take one image.', { network: networkName(creative.channel) })}</Text>
      </HStack>
    );
  }
  return (
    <QueryState query={list} what="the images of this post">
      {(saved) => (
        // A new saved list (or a new version) starts the editor from it.
        <Editor key={`${saved.creative_version}:${saved.revision}`} creative={creative} etag={etag} rule={rule} saved={saved}
          canEdit={canEdit} onCheck={onCheck} checking={checking} listKey={listKey} />
      )}
    </QueryState>
  );
}

function Editor({ creative, etag, rule, saved, canEdit, onCheck, checking, listKey }: {
  creative: Creative; etag: string; rule: MultiImageRule; saved: MediaItemsRead; canEdit: boolean;
  onCheck?: (assetId: string) => void; checking?: boolean; listKey: unknown[];
}): ReactElement {
  const { context } = useSession();
  const t = useT();
  const tenant = context.tenant.tenant_id;
  const qc = useQueryClient();
  const { toast } = useToast();
  // On a phone the buttons go under the image, so its name and result keep the row's width.
  const narrow = useMediaQuery('(max-width: 640px)');
  const [order, setOrder] = useState<string[]>(saved.asset_ids);
  const [picking, setPicking] = useState(false);
  const changed = !sameList(order, saved.asset_ids);
  const manifestKey = ['media-items', tenant, 'manifest', creative.id, creative.version, saved.revision];
  const manifest = useQuery({
    queryKey: manifestKey,
    queryFn: ({ signal }) => approvalsApi.manifest(creative.id, { version: creative.version }, signal),
    enabled: saved.asset_ids.length > 1,
    // Checks finish on the validation screen, so the results are asked again each time the list shows.
    staleTime: 0,
    // Asked again while an image check is still running, so its result shows when it lands.
    refetchInterval: (q) => (q.state.data?.manifest.validation_runs.some((r) => r.input_kind === 'image' && !!r.asset_id && !r.outcome) ? 3000 : false),
  });
  const save = useMutation({
    mutationFn: () => mediaItemsApi.set(creative.id, etag, order),
    onSuccess: (next) => {
      qc.setQueryData(listKey, next);
      toast(t('{n} images saved in this order', { n: next.asset_ids.length }), 'done', 'Check each image. A new list needs a new approval.');
    },
    onError: (e) => { if (mediaItemsProblem(e).reload) void qc.invalidateQueries({ queryKey: listKey }); },
  });
  const nameOf = (id: string): string => t('Image {n}', { n: order.indexOf(id) + 1 });
  const problem = changed ? listProblem(order, rule, t) : null;

  return (
    <VStack gap={3}>
      <Text type="supporting" color="secondary">{t('{min} to {max} images, shown in this order. Each image is checked on its own.', { min: rule.min, max: rule.max })}</Text>
      {order.length === 0 ? (
        <EmptyState kind="none" icon="img" title="One image" description={t(creative.channel === 'instagram' ? 'Add {min} or more images to make this a carousel.' : 'Add {min} or more images to make this a multi-photo post.', { min: rule.min })} />
      ) : (
        <List hasDividers density="compact" aria-label={t('Images in this post')}>
          {order.map((id, i) => {
            const check = imageCheck(manifest.data, id, saved.asset_ids.includes(id) && !changed);
            const name = t('Image {n}', { n: i + 1 });
            // "Not checked" already says what the blocker says, so its sentence is left out.
            const lines = check && check.word !== 'Not checked' ? check.blockers : [];
            const actions = (
              <HStack gap={1} vAlign="center">
                {onCheck && !changed && check && check.tone !== 'done' && check.tone !== 'brand' && (
                  <Button variant="secondary" size="sm" disabled={checking} onClick={() => onCheck(id)}>Check</Button>
                )}
                {canEdit && (
                  <>
                    <MoveButtons index={i} count={order.length} name={name} disabled={save.isPending} onMove={(from, to) => setOrder((o) => moveItem(o, from, to))} />
                    <Button variant="ghost" size="sm" icon="x" iconOnly aria-label={t('Remove {name}', { name })} disabled={save.isPending}
                      onClick={() => setOrder((o) => o.filter((x) => x !== id))} />
                  </>
                )}
              </HStack>
            );
            return (
              <ListItem key={id}
                label={(
                  <HStack gap={3} vAlign="center">
                    <VStack width={48}><GeneratedImagePreview assetId={id} alt={name} thumbnail provenance={false} /></VStack>
                    <StackItem size="fill">
                      <VStack gap={1}>
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <Text type="body">{name}</Text>
                          {check && <Badge variant={check.tone}>{check.word}</Badge>}
                          {check?.runId && <Link href={`/marketing/validation/${encodeURIComponent(creative.id)}/${encodeURIComponent(check.runId)}`}>{t('Evidence')}</Link>}
                        </HStack>
                        {lines.map((b) => <Text key={b} type="supporting" color="secondary">{b}</Text>)}
                        {narrow && actions}
                      </VStack>
                    </StackItem>
                  </HStack>
                )}
                endContent={narrow ? undefined : actions} />
            );
          })}
        </List>
      )}
      {save.isError && <Alert tone="blocked" title="The images were not saved">{mediaItemsProblem(save.error, nameOf, t).message}</Alert>}
      {problem && <Text type="supporting" color="secondary">{problem}</Text>}
      {canEdit && (
        <HStack gap={2} wrap="wrap">
          <Button variant="secondary" size="sm" icon="plus" disabled={order.length >= rule.max || save.isPending} onClick={() => setPicking(true)}>Add images</Button>
          {changed && (
            <>
              <Button variant="secondary" size="sm" icon="check" loading={save.isPending} disabled={!!problem} onClick={() => save.mutate()}>Save images</Button>
              <Button variant="ghost" size="sm" onClick={() => { setOrder(saved.asset_ids); save.reset(); }}>Undo</Button>
            </>
          )}
        </HStack>
      )}
      {picking && (
        <Picker creative={creative} have={order} room={rule.max - order.length}
          onClose={() => setPicking(false)} onAdd={(ids) => { setOrder((o) => [...o, ...ids]); setPicking(false); }} />
      )}
    </VStack>
  );
}

/** Page size of the library while picking; the most GET /media takes is 50. */
const PAGE_SIZES = [20] as const;

/**
 * Adds images to the list. GET /media has no draft filter, so each page of the library is filtered
 * to the images this version may list (multiImageRules.listableImages).
 */
function Picker({ creative, have, room, onClose, onAdd }: {
  creative: Creative; have: readonly string[]; room: number; onClose: () => void; onAdd: (ids: string[]) => void;
}): ReactElement {
  const { context } = useSession();
  const t = useT();
  const [chosen, setChosen] = useState<string[]>([]);
  const media = useCursorList(['media', context.tenant.tenant_id, 'for-post', creative.id, creative.version], (q, s) => assetsApi.media(q.cursor ?? null, q.limit, s), PAGE_SIZES[0]);
  const choices = listableImages(media.items, creative);
  const tooMany = chosen.length > room;

  return (
    <Modal open onClose={onClose} title="Add images" icon="img" size="lg"
      subtitle={creative.channel === 'facebook' ? 'Images made for this version, and images uploaded for this study.' : 'Images made for this version.'}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={chosen.length === 0 || tooMany} onClick={() => onAdd(chosen)}>
            {chosen.length > 1 ? t('Add {n} images', { n: chosen.length }) : t('Add image')}
          </Button>
        </>
      )}>
      <VStack gap={4}>
        {tooMany && <Alert tone="waiting" title={t('Room for {n} more', { n: room })}>{t('Unselect some images.')}</Alert>}
        <QueryState query={media.query} what="the images">
          {() => choices.length
            ? (
              <CheckboxList label="Images" isLabelHidden value={chosen} onChange={setChosen}>
                {choices.map((m) => {
                  const inList = have.includes(m.asset_id);
                  return (
                    <CheckboxListItem key={m.asset_id} value={m.asset_id} isDisabled={inList}
                      label={m.origin === 'uploaded' ? mediaName(m, t) : t('Generated image')}
                      description={inList ? t('In the post') : t('{w}×{h} px', { w: m.width_px, h: m.height_px })}
                      endContent={<Thumbnail src={m.download_url ?? undefined} alt={m.origin === 'uploaded' ? t('Uploaded file {name}', { name: mediaName(m, t) }) : t('Generated image')} />} />
                  );
                })}
              </CheckboxList>
            )
            : (
              <EmptyState kind="none" icon="img" title={media.page > 1 || media.hasMore ? 'None on this page' : 'No images for this version'}
                description={media.hasMore ? 'Look at the next page.' : 'Generate images for this version first.'} />
            )}
        </QueryState>
        {media.query.isSuccess && (media.page > 1 || media.hasMore) && (
          <ListPager page={media.page} pageSize={media.limit} shown={media.items.length} hasMore={media.hasMore} sizes={PAGE_SIZES} what="library files" onPage={media.toPage} onPageSize={media.setLimit} />
        )}
      </VStack>
    </Modal>
  );
}
