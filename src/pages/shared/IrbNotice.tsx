import type { ReactElement } from 'react';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Badge } from '@/components/ui/Badge';
import { Alert } from '@/components/ui/Misc';
import { useT } from '@/context/LanguageContext';

/**
 * "Needs IRB" (NRC-66): the notice under a check's result and on the approval review page.
 * Amber, with the words found; it says that it does not block, because it never does.
 * The lines come from pages/shared/irb.ts. The last line inherits the box's text colour: grey fails contrast in dark mode.
 */
export function IrbNotice({ lines }: { lines: readonly string[] }): ReactElement {
  const t = useT();
  return (
    <Alert tone="waiting" icon="alert-circle" title="Needs IRB" data-tour="irb-notice">
      <VStack gap={1}>
        {lines.map((line) => <Text key={line} type="body">{line}</Text>)}
        <Text type="supporting" color="inherit">{t('The regulatory team sends this post to the IRB. It does not block approval.')}</Text>
      </VStack>
    </Alert>
  );
}

/** The short form, beside a result line. */
export function IrbBadge(): ReactElement {
  return <Badge variant="waiting" icon="alert-circle">Needs IRB</Badge>;
}
