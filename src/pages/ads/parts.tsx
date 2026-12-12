import type { ReactElement, ReactNode } from 'react';
import type { AdRun } from '@/api/adRuns';
import { Badge } from '@/components/ui/Badge';
import { Alert } from '@/components/ui/Misc';
import { ADS_PATH } from './adAccountRules';
import { adRunProblem, runStateLook } from './adRunRules';

export { ADS_PATH };
export const runHref = (id: string): string => `${ADS_PATH}/runs/${encodeURIComponent(id)}`;
/** "Run as ad" for one publication: the form opens with that post chosen. */
export const runAsAdHref = (publicationId: string): string => `${ADS_PATH}/new?post=${encodeURIComponent(publicationId)}`;

/** The run's state as a word and a colour; "Simulated" next to it in the ads simulator. */
export function RunStateBadge({ run }: { run: Pick<AdRun, 'state' | 'pause_reason' | 'activated_at' | 'simulated'> }): ReactElement {
  const { label, variant } = runStateLook(run);
  return (
    <>
      <Badge variant={variant}>{label}</Badge>
      {run.simulated && <Badge variant="neutral">Simulated</Badge>}
    </>
  );
}

/** A refused ad command, with the reference to quote, and the one way to fix it when there is one. */
export function AdProblem({ error, action }: { error: unknown; action?: ReactNode }): ReactElement {
  const p = adRunProblem(error);
  return (
    <Alert tone="blocked" title={p.title} action={action || undefined}>
      {p.text}{p.reference ? ` Reference: ${p.reference}.` : ''}
    </Alert>
  );
}
