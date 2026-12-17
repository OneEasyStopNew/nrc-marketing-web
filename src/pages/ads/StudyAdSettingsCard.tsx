import { useState, type ReactElement } from 'react';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@/components/ui/Text';
import { useSession } from '@/auth/AuthProvider';
import { studyAdSettingsApi, type StudyAdSettings } from '@/api/adRuns';
import { isApiError } from '@/api/errors';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHead } from '@/components/ui/Card';
import { Input } from '@/components/ui/Form';
import { Alert, SkeletonRows } from '@/components/ui/Misc';
import { Selector } from '@/components/ui/Selector';
import { useToast } from '@/components/ui/Toast';
import { fmtDateTime } from '@/lib/utils';
import { useInDevelopment } from '@/pages/shared/ui';
import { fmtCents, toCents } from './adRunRules';
import { AdProblem } from './parts';
import { useAdsMutation, useStudyAdSettings } from './useAdRuns';
import { Person } from '@/lib/people';
import { useT } from '@/context/LanguageContext';

/**
 * The IRB number is optional with API #90 (NRC-65); when given, it is what the API accepts. Before #90
 * (the optionalIrb flag) it stays required, because that API refuses a cap saved without one.
 */
const IRB = /^[A-Za-z0-9][A-Za-z0-9 ./_-]{1,63}$/;
const irbOk = (v: string, optional: boolean): boolean => (optional && !v.trim()) || IRB.test(v.trim());
/** The apply page is optional (NRC-63); when given it must be an https link. The API also checks its host. */
const applyOk = (v: string): boolean => {
  if (!v.trim()) return true;
  try { return new URL(v.trim()).protocol === 'https:'; } catch { return false; }
};

/**
 * A study's monthly ad spend cap, optional IRB number and optional apply page (NRC-52, NRC-65, NRC-63 on
 * API PR #86), set by an administrator.
 * No ad of the study can run until the cap is set; the IRB number never blocks an ad. The cap counts
 * the committed budgets of the study's runs, not Meta's spend.
 */
export function StudyAdSettingsCard(): ReactElement {
  const { context } = useSession();
  const t = useT();
  const [studyId, setStudyId] = useState<string | null>(context.studies[0]?.study_id ?? null);
  const settings = useStudyAdSettings(studyId);
  const none = settings.isError && isApiError(settings.error) && settings.error.status === 404;
  const irbOptional = !useInDevelopment('optionalIrb');
  return (
    <Card aria-label={t('Study ad settings')} data-tour="ads-study-settings">
      <CardHead title="Study ad settings" icon="sliders" />
      <CardBody>
        <VStack gap={4}>
          <Text type="supporting" color="secondary">
            {irbOptional
              ? t('Each study needs a monthly ad spend cap before any of its posts can run as an ad. The IRB number is optional.')
              : t('Each study needs its IRB number and a monthly ad spend cap before any of its posts can run as an ad.')}
          </Text>
          <Selector label="Study" plain width="100%" value={studyId ?? undefined} onChange={(v: string) => setStudyId(v)}
            options={context.studies.map((s) => ({ value: s.study_id, label: s.study_title }))} placeholder="Choose a study" />
          {studyId && (settings.isPending ? <SkeletonRows rows={2} />
            : settings.isSuccess || none
              ? <SettingsForm key={`${studyId}-${settings.data?.version ?? 0}`} studyId={studyId} current={settings.data ?? null} />
              : <AdProblem error={settings.error} />)}
        </VStack>
      </CardBody>
    </Card>
  );
}

function SettingsForm({ studyId, current }: { studyId: string; current: StudyAdSettings | null }): ReactElement {
  const { toast } = useToast();
  const t = useT();
  const [irb, setIrb] = useState(current?.irb_number ?? '');
  const [cap, setCap] = useState(current ? (current.monthly_spend_cap / 100).toFixed(2) : '');
  const [apply, setApply] = useState(current?.apply_url ?? '');
  const [error, setError] = useState<unknown>(null);
  const save = useAdsMutation(studyAdSettingsApi.put);
  // NRC-63 (API PR #86): hidden in real builds until Vishnu's link checks pass on the matched build.
  const applyField = !useInDevelopment('applyLink');
  // API #90: until it ships, real builds keep the IRB number required and never send it blank.
  const irbOptional = !useInDevelopment('optionalIrb');
  const irbFine = irbOk(irb, irbOptional);
  const cents = toCents(cap);
  const capOk = cents != null && cents >= 100 && cents <= 100_000_000;
  const changed = (irb.trim() || null) !== (current?.irb_number ?? null) || cents !== current?.monthly_spend_cap
    || (apply.trim() || null) !== (current?.apply_url ?? null);
  const submit = () => {
    setError(null);
    // apply_url only when there is one to set or clear: an API before PR #86 refuses unknown fields.
    const link = apply.trim() || null;
    const withLink = link != null || current?.apply_url != null ? { apply_url: link } : {};
    save.mutate([studyId, { irb_number: irbOptional ? irb.trim() || null : irb.trim(), monthly_spend_cap: cents!, currency: current?.currency ?? 'USD', ...withLink }, current?.version ?? null], {
      onSuccess: () => toast(t('Study ad settings saved'), 'done', t('New ads of this study are checked against them.')),
      onError: setError,
    });
  };
  return (
    <VStack gap={4}>
      {!current && <Alert tone="waiting" title={t('Not set yet')}>{irbOptional ? t('No post of this study can run as an ad until the monthly cap is saved.') : t('No post of this study can run as an ad until these are saved.')}</Alert>}
      <Grid columns={{ minWidth: 220 }} gap={4}>
        {irbOptional
          ? <Input label="IRB number (optional)" value={irb} onChange={(e) => setIrb(e.target.value)} placeholder="IRB-2026-0417"
            info="The ethics board approval number for this study. Leave it empty if the study has none yet. Ads never wait for it."
            error={!irbFine ? 'Use letters, numbers, spaces and . / _ - (2 to 64 characters).' : undefined} />
          : <Input label="IRB number" required value={irb} onChange={(e) => setIrb(e.target.value)} placeholder="IRB-2026-0417"
            info="The ethics board approval number for this study."
            error={irb.trim() && !irbFine ? 'Use letters, numbers, spaces and . / _ - (2 to 64 characters).' : undefined} />}
        <Input label={t('Monthly ad cap ({currency})', { currency: current?.currency ?? 'USD' })} required value={cap} onChange={(e) => setCap(e.target.value)} placeholder="1500.00"
          info="The most this study can spend on ads in one month, in US dollars. It counts the budgets of every ad of the study that can still spend, per calendar month (UTC)."
          error={cap.trim() && !capOk ? 'Enter 1.00 to 1,000,000.00.' : undefined} />
      </Grid>
      {applyField && <Input label="Apply page (optional)" type="url" value={apply} onChange={(e) => setApply(e.target.value)} placeholder="https://apply.example.org/studies/…"
        info="The study's page on NRC's Apply to Study site. Ads send people there with a campaign code. Without it, ads promote the post without a link."
        error={!applyOk(apply) ? 'Enter an https link.' : undefined} />}
      {!!error && <AdProblem error={error} />}
      <HStack gap={3} vAlign="center" wrap="wrap">
        <Button variant="secondary" loading={save.isPending} disabled={!irbFine || !capOk || !applyOk(apply) || !changed} onClick={submit}>Save settings</Button>
        {current && (
          <Text type="supporting" color="secondary">
            {(() => {
              const [before, after = ''] = t('Now {irb}, {cap} a month · changed {date} by {name}', { irb: current.irb_number ?? t('no IRB number'), cap: fmtCents(current.monthly_spend_cap, current.currency), date: fmtDateTime(current.updated_at), name: '\u0001' }).split('\u0001');
              return <>{before}<Person id={current.updated_by} />{after}</>;
            })()}
          </Text>
        )}
      </HStack>
    </VStack>
  );
}
