import type { ReactElement } from 'react';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { Heading, Text } from '@astryxdesign/core/Text';
import type { ApprovalManifestRead } from '@/api/approvals';
import { GeneratedImagePreview } from '@/components/media/GeneratedImagePreview';
import { imageAltForBrief } from '@/components/media/imageAlt';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { imageCheck } from './multiImageRules';

/**
 * The images of a multi-image post, in the order they are shown (manifest.assets, API #100), each
 * with its own image check and what blocks it. On the review page this is what the reviewer
 * approves; on the publish page it is what goes out, in this order. Nothing for a one-image post,
 * nor for a text post (API #95): a text post goes out with no images, so none are shown (#53 review).
 */
export function PostImages({ manifest, creativeId, showChecks = true }: {
  manifest: Pick<ApprovalManifestRead, 'manifest' | 'blockers'>;
  creativeId: string;
  showChecks?: boolean;
}): ReactElement | null {
  const assets = manifest.manifest.assets;
  if (!assets || assets.length < 2 || manifest.manifest.placement?.post_format === 'text') return null;
  const alt = imageAltForBrief(manifest.manifest.content.prompt);
  return (
    <section aria-label="Images in this post">
      <Card>
        <Heading level={3}>{`Images in this post (${assets.length})`}</Heading>
        <Text type="supporting" color="secondary">Shown in this order.</Text>
        <Grid columns={{ minWidth: 160, repeat: 'fill' }} gap={4}>
          {assets.map((a, i) => {
            const check = showChecks ? imageCheck(manifest, a.asset_id, true) : null;
            return (
              <VStack key={a.asset_id} gap={2}>
                <GeneratedImagePreview assetId={a.asset_id} alt={`${alt} (image ${i + 1})`} ratio={a.width_px / a.height_px} provenance={false} />
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Text type="body">{`Image ${i + 1}`}</Text>
                  {check && <Badge variant={check.tone}>{check.word}</Badge>}
                </HStack>
                {check?.blockers.map((b) => <Text key={b} type="supporting" color="secondary">{b}</Text>)}
                {check?.runId && <Link href={`/marketing/validation/${encodeURIComponent(creativeId)}/${encodeURIComponent(check.runId)}`}>Evidence</Link>}
              </VStack>
            );
          })}
        </Grid>
      </Card>
    </section>
  );
}

/** "Image 2: …" for a blocker about one image of the list; the API's message as it is otherwise. */
export const blockerText = (b: { message: string; position?: number | null }): string =>
  (b.position != null ? `Image ${b.position + 1}: ${b.message}` : b.message);
