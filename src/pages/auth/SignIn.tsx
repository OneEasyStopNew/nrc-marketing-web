import { useEffect, useState, type ReactNode, type ReactElement } from 'react';
import { useAuth, type SignedOutReason } from '@/auth/AuthProvider';
import { DEVTOKEN_BUILD, SIMULATION_BUILD } from '@/config/env';
import { Button } from '@/components/ui/Button';
import { Alert, List, ListItem } from '@/components/ui/Misc';
import { Card } from '@astryxdesign/core/Card';
import { VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Icon } from '@/components/ui/Icon';
import { AuthFrame } from './AuthFrame';
import { useT } from '@/context/LanguageContext';

interface SimIdentity { id: string; label: string; sub: string; hidden?: boolean }

/** An automated browser (Playwright tests, guide shots) sees every identity; a person sees only the everyday ones. */
const showHidden = typeof navigator !== 'undefined' && navigator.webdriver;

/**
 * Dummy identities from the local, git-ignored src/mocks/data.ts, loaded only
 * in simulation mode. `missing` = the file is not there (e.g. a fresh clone).
 */
function useSimIdentities(on: boolean) {
  const [state, setState] = useState<{ list: SimIdentity[]; missing: boolean }>({ list: [], missing: false });
  useEffect(() => {
    if (!on || !SIMULATION_BUILD) return;
    void import('@/mocks/load').then(async (m) => {
      const data = await m.loadMockData();
      setState(data ? { list: data.USERS.filter((u) => showHidden || !u.hidden), missing: false } : { list: [], missing: true });
    });
  }, [on]);
  return state;
}

/** What happened, in plain words, for each way a user reaches this screen. */
const REASON: Record<Exclude<SignedOutReason, 'none'>, { tone: 'info' | 'waiting' | 'blocked'; text: string }> = {
  signed_out: { tone: 'info', text: 'You are signed out. Nothing from your session is kept in this browser.' },
  expired: { tone: 'waiting', text: 'Your session ended. Sign in again to continue where you were.' },
  cancelled: { tone: 'waiting', text: 'Sign-in was cancelled or not allowed. Try again, or ask your administrator for access.' },
  consent: { tone: 'blocked', text: 'The sign-in page needs you to confirm access. Sign in again and accept the request.' },
  expired_link: { tone: 'waiting', text: 'That sign-in link was already used or has expired. Start again.' },
  failed: { tone: 'blocked', text: 'Sign-in did not complete. Try again. If it keeps failing, contact support.' },
};

export default function SignIn({ reason }: { reason: SignedOutReason }): ReactElement {
  const { signIn, mode } = useAuth();
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const { list: identities, missing } = useSimIdentities(mode === 'simulation');
  const r = reason === 'none' ? null : REASON[reason];
  const go = (identity?: string) => { setBusy(identity ?? 'cognito'); signIn({ identity }); };

  let content: ReactNode;
  if (mode === 'simulation') {
    content = (
      <>
        <Text type="supporting" color="secondary">{t('Pick a fixture identity. These are not real accounts and nothing here counts as live evidence.')}</Text>
        {missing && <Alert tone="blocked">No local dummy data. Create <Text type="code">src/mocks/data.ts</Text> (shape in <Text type="code">src/mocks/types.ts</Text>), or switch to Cognito sign-in.</Alert>}
        {r && <Alert tone={r.tone}>{t(r.text)}</Alert>}
      </>
    );
  } else if (DEVTOKEN_BUILD && mode === 'devtoken') {
    content = (
      <>
        <Text type="body" color="secondary" justify="center">Development sign-in against the real Marketing API. The dev server adds the development token to each request; this browser never holds it.</Text>
        {reason === 'expired'
          ? <Alert tone="blocked" title="The development token was refused">Put a new DEV_API_TOKEN in .env, restart npm run dev, then continue.</Alert>
          : r && <Alert tone={r.tone}>{t(r.text)}</Alert>}
        <Button variant="primary" size="lg" block loading={busy === 'cognito'} onClick={() => go()}>{t('Continue')}</Button>
      </>
    );
  } else {
    content = (
      <>
        {/* "Signed out" is already the heading; other reasons (session ended, failed) still say what happened. */}
        {r && reason !== 'signed_out' && <Alert tone={r.tone}>{t(r.text)}</Alert>}
        <Button variant="primary" size="lg" block loading={busy === 'cognito'} onClick={() => go()}>{t('Sign in')}</Button>
      </>
    );
  }

  return (
    <AuthFrame
      title={t(reason === 'signed_out' ? 'Signed out' : 'Sign in')}
      simulation={mode === 'simulation'}
      below={mode === 'simulation' && (
        <Card padding={6} width="100%">
          <VStack gap={3}>
            <Heading level={2}>{t('Simulation identities')}</Heading>
            <List>
            {identities.map((u) => (
              <ListItem key={u.id} onClick={busy ? undefined : () => go(u.id)} chevron
                lead={<Icon name="user" size={20} color="secondary" />}
                title={u.label} sub={u.sub} />
            ))}
            </List>
          </VStack>
        </Card>
      )}
    >
      {content}
    </AuthFrame>
  );
}
