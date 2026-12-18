import { useState, type ReactElement } from 'react';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@/components/ui/Text';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/auth/AuthProvider';
import { creativesApi } from '@/api/creatives';
import type { ApprovalRequest } from '@/api/workspace';
import { GeneratedImagePreview } from '@/components/media/GeneratedImagePreview';
import { imageAltForBrief } from '@/components/media/imageAlt';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Overlay';
import { PostPreview } from '@/pages/create/parts';
import { postTitle } from '@/lib/postTitle';
import { useT } from '@/context/LanguageContext';

/**
 * The approved post picked in Schedule a post (3 Dec 2026): a thumbnail of its picture beside its
 * caption, and "Preview" to see the whole post as it will read, before choosing accounts and a time.
 * The picture is the draft's, read the same way the review page reads it.
 */
export function ChosenPost({ approval }: { approval: ApprovalRequest }): ReactElement {
  const t = useT();
  const { context } = useSession();
  const [open, setOpen] = useState(false);
  const creative = useQuery({
    queryKey: ['creative-review', context.tenant.tenant_id, approval.creative_id],
    queryFn: ({ signal }) => creativesApi.get(approval.creative_id, signal),
  });
  const assetId = creative.data?.creative.asset_id ?? undefined;
  const format = context.post_formats[0];
  const alt = imageAltForBrief(approval.prompt);
  const name = `${postTitle(approval)} · ${t('version {n}', { n: approval.creative_version })}`;

  return (
    <AxCard padding={3} aria-label={t('Chosen post {name}', { name })}>
      <HStack gap={3} vAlign="center">
        <VStack width={72}>
          {assetId
            ? <GeneratedImagePreview assetId={assetId} alt={alt} provenance={false} thumbnail />
            : (
              <AxCard padding={0} variant="muted">
                <VStack height={72} hAlign="center" vAlign="center">
                  <Icon name="img" color="secondary" title={creative.isPending ? t('Loading the picture') : t('No picture')} />
                </VStack>
              </AxCard>
            )}
        </VStack>
        <StackItem size="fill">
          <VStack gap={0.5}>
            <Text type="body" weight="semibold" maxLines={1}>{approval.study_title}</Text>
            <Text type="supporting" color="secondary" maxLines={2}>{approval.caption}</Text>
          </VStack>
        </StackItem>
        {/* Its own item, so the caption gives way and the button keeps its whole word on a narrow window. */}
        <StackItem>
          <Button variant="secondary" size="sm" icon="eye" tip="See the whole post as it will read" onClick={() => setOpen(true)}>Preview</Button>
        </StackItem>
      </HStack>
      {open && (
        <Modal open onClose={() => setOpen(false)} title={t('Preview: {name}', { name })} icon="eye" size="md"
          footer={<Button variant="secondary" onClick={() => setOpen(false)}>Close preview</Button>}>
          <PostPreview tenantName={context.tenant.name} caption={approval.caption} format={format} full
            image={assetId ? { assetId, alt } : undefined} />
        </Modal>
      )}
    </AxCard>
  );
}
