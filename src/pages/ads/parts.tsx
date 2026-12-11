import type { ReactElement, ReactNode } from 'react';
import type { AdRun } from '@/api/adRuns';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Misc';
import { useT } from '@/context/LanguageContext';
import { ADS_PATH } from './adAccountRules';
import { adRunProblem, runStateLook, type Tr } from './adRunRules';

export { ADS_PATH };
export const runHref = (id: string): string => `${ADS_PATH}/runs/${encodeURIComponent(id)}`;
/** "Run as ad" for one publication: the form opens with that post chosen. */
export const runAsAdHref = (publicationId: string): string => `${ADS_PATH}/new?post=${encodeURIComponent(publicationId)}`;

/** The run's state as a word and a colour; "Simulated" next to it in the ads simulator. */
export function RunStateBadge({ run }: { run: Pick<AdRun, 'state' | 'state_code' | 'pause_reason' | 'activated_at' | 'simulated'> }): ReactElement {
  const { label, variant } = runStateLook(run);
  return (
    <>
      <Badge variant={variant}>{label}</Badge>
      {run.simulated && <Badge variant="neutral">Simulated</Badge>}
    </>
  );
}

/** "Miami, 15 mi · ages 18–65+" */
export const audienceWords = (a: AdRun['audience'], t: Tr): string =>
  t('{site}, {radius} mi · ages {min}–{max}{plus}', { site: a.site_label, radius: a.radius_miles, min: a.age_min, max: a.age_max, plus: a.age_max === 65 ? '+' : '' });

/** A refused ad command, with the reference to quote, and the one way to fix it when there is one. */
export function AdProblem({ error, action }: { error: unknown; action?: ReactNode }): ReactElement {
  const t = useT();
  const p = adRunProblem(error, t);
  return (
    <Alert tone="blocked" title={p.title}
      action={action || (p.billing ? <Button size="sm" variant="secondary" endIcon="link" href={p.billing} target="_blank" rel="noopener noreferrer"
        tip="Opens Meta's billing settings in a new tab.">Open Meta billing</Button> : undefined)}>
      {`${p.text}${p.reference ? ' ' + t('Reference: {reference}.', { reference: p.reference }) : ''}`}
    </Alert>
  );
}
