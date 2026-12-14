import { useState, type ReactElement } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Heading, Text } from '@/components/ui/Text';
import type { ClientCreative, ClientVersion } from '@/api/clientCreatives';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Alert, SkeletonRows } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { fmtDateTime } from '@/lib/utils';
import { DiffBlock } from '../revisions';
import type { SaveVersion } from './CarouselOrder';
import { contentOf, mediaName, versionWord } from './clientRules';
import { VERSIONS_STEP, useVersions } from './useClientPost';
import { Wrap } from './Wrap';
import { Person } from '@/lib/people';

/**
 * Every saved version of a checked post, newest first: what made it, who saved it and what it
 * held. Versions never change; "Use version N" saves its caption and files as a new version, which
 * is checked at once. Shown ten at a time, so a long history stays quick.
 */
export function ClientVersions({ creative, canEdit, saving, onSave }: {
  creative: ClientCreative;
  canEdit: boolean;
  saving: boolean;
  onSave: SaveVersion;
}): ReactElement {
  const [shown, setShown] = useState(VERSIONS_STEP);
  const { versions, loading, failed } = useVersions(creative.id, creative.version, shown);
  const [compare, setCompare] = useState<ClientVersion | null>(null);

  return (
    <Card>
      <CardHead title="Versions" icon="clock" />
      {failed ? (
        <CardBody><Alert tone="blocked" title="Some versions could not be loaded">Reload the page to try again.</Alert></CardBody>
      ) : loading && !versions.length ? (
        <CardBody><SkeletonRows rows={3} /></CardBody>
      ) : (
        <>
          <List hasDividers aria-label="Saved versions, newest first">
            {versions.map((v) => (
              <ListItem key={v.version} align="start"
                label={(
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Text type="body" weight="semibold">Version {v.version}</Text>
                    {v.version === creative.version && <Badge variant="brand">Current</Badge>}
                  </HStack>
                )}
                description={(
                  <VStack gap={1} hAlign="start">
                    <Text type="supporting">{versionWord(v)}</Text>
                    <Text type="supporting" color="secondary">{contentOf(v)}</Text>
                    <Text type="supporting" color="secondary">Saved {fmtDateTime(v.created_at)} by <Person id={v.created_by} /></Text>
                    {v.version !== creative.version && (
                      <Button size="sm" variant="ghost" icon="eye" onClick={() => setCompare(v)}
                        aria-label={`Compare version ${v.version} with version ${creative.version}`}>Compare with current</Button>
                    )}
                  </VStack>
                )} />
            ))}
          </List>
          {creative.version > shown && (
            <CardBody>
              <Button size="sm" variant="secondary" loading={loading} onClick={() => setShown((n) => n + VERSIONS_STEP)}>
                Show older versions ({creative.version - shown} more)
              </Button>
            </CardBody>
          )}
        </>
      )}
      {compare && (
        <CompareVersions version={compare} creative={creative} canEdit={canEdit} saving={saving}
          onClose={() => setCompare(null)}
          onRestore={async () => {
            const ok = await onSave({ caption: compare.caption, media_asset_ids: compare.media.map((m) => m.asset_id), note: `Restored version ${compare.version}` });
            if (ok) setCompare(null);
          }} />
      )}
    </Card>
  );
}

function CompareVersions({ version, creative, canEdit, saving, onClose, onRestore }: {
  version: ClientVersion;
  creative: ClientCreative;
  canEdit: boolean;
  saving: boolean;
  onClose: () => void;
  onRestore: () => Promise<void>;
}) {
  const now = creative.current;
  const oldIds = version.media.map((m) => m.asset_id);
  const nowIds = now.media.map((m) => m.asset_id);
  const same = (version.caption ?? '') === (now.caption ?? '') && oldIds.join() === nowIds.join();
  const files = [
    ...version.media.map((m) => ({ m, count: version.media.length, status: nowIds.includes(m.asset_id) ? 'same' as const : 'removed' as const })),
    ...now.media.filter((m) => !oldIds.includes(m.asset_id)).map((m) => ({ m, count: now.media.length, status: 'added' as const })),
  ];

  return (
    <Modal open onClose={onClose} size="xl" icon="eye" title={`Version ${version.version} compared with version ${creative.version}`}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          {canEdit && !same && <Button variant="primary" loading={saving} onClick={() => void onRestore()}>Use version {version.version}</Button>}
        </>
      )}>
      <VStack gap={4}>
        <Text type="body" color="secondary">
          <span className="diff-del">Removed</span> words are in version {version.version} only;{' '}
          <span className="diff-ins">added</span> words are in version {creative.version}. Nothing changes until you choose.
        </Text>
        <DiffBlock label="Caption" before={version.caption ?? ''} after={now.caption ?? ''} />
        <section aria-label="File differences"><VStack gap={2}>
          <Heading level={3}>Files</Heading>
          {files.length === 0 ? <Text type="body" color="secondary">No files in either version.</Text> : (
            <List hasDividers density="compact" aria-label="Files in both versions">
              {files.map(({ m, count, status }) => {
                const was = oldIds.indexOf(m.asset_id);
                const is = nowIds.indexOf(m.asset_id);
                const moved = status === 'same' && was !== is;
                return (
                  <ListItem key={`${status}-${m.asset_id}`} label={<Wrap>{mediaName(m, count)}</Wrap>}
                    description={moved ? `Position ${was + 1} in version ${version.version}, ${is + 1} in version ${creative.version}` : undefined}
                    endContent={status === 'same' ? <Badge variant={moved ? 'brand' : 'neutral'}>{moved ? 'Moved' : 'In both'}</Badge>
                      : status === 'removed' ? <Badge variant="waiting">Only in version {version.version}</Badge>
                        : <Badge variant="brand">Only in version {creative.version}</Badge>} />
                );
              })}
            </List>
          )}
        </VStack></section>
        {canEdit && !same && (
          <Text type="supporting" color="secondary">
            Using version {version.version} saves its caption and files as version {creative.version + 1}, which is checked at once. Version {version.version} itself stays as it was.
          </Text>
        )}
        {same && <Text type="body" color="secondary">Version {version.version} has the same caption and files as version {creative.version}.</Text>}
      </VStack>
    </Modal>
  );
}
