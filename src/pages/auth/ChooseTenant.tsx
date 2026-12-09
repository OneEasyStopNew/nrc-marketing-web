import type { ReactElement } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import type { Me } from '@/api/session';
import { Button } from '@/components/ui/Button';
import { Alert, List, ListItem } from '@/components/ui/Misc';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Icon } from '@/components/ui/Icon';
import { AuthFrame } from './AuthFrame';
import { useT } from '@/context/LanguageContext';

/** Explicit organisation choice when the account belongs to more than one. */
export default function ChooseTenant({ me, notice }: { me: Me; notice?: string }): ReactElement {
  const { chooseTenant, signOut, mode } = useAuth();
  const t = useT();
  return (
    <AuthFrame title={t('Choose an organisation')} simulation={mode === 'simulation'}>
      <Text type="body" color="secondary" justify="center">{t('Signed in as {name}. Work in one organisation at a time; switching clears what was loaded.', { name: me.display_name })}</Text>
      {notice && <Alert tone="waiting">{notice}</Alert>}
      <List>
        {me.tenants.map((tenant) => (
          <ListItem key={tenant.tenant_id} onClick={() => chooseTenant(tenant.tenant_id)} chevron
            lead={<Icon name="globe" size={20} color="secondary" />} title={tenant.name} />
        ))}
      </List>
      <VStack hAlign="center"><Button variant="ghost" icon="logout" onClick={signOut}>{t('Sign out')}</Button></VStack>
    </AuthFrame>
  );
}
