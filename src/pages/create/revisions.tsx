import { useT } from '@/context/LanguageContext';
import { useEffect, useMemo, useState, type ComponentProps, type ReactElement } from 'react';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { DateInput, TextInput } from '@/components/ui/fields';
import { Pagination } from '@astryxdesign/core/Pagination';
import { Selector } from '@/components/ui/Selector';
import { Link as AxLink } from '@astryxdesign/core/Link';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { Heading, Text } from '@/components/ui/Text';
import { List, ListItem } from '@astryxdesign/core/List';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack, VStack, StackItem } from '@astryxdesign/core/Layout';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useSession } from '@/auth/AuthProvider';
import { creativesApi, type BriefText, type Creative, type CreativeVersionPage } from '@/api/creatives';
import { isApiError } from '@/api/errors';
import { isInProgress, unassessedMandatory } from '@/api/validations';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { Alert, SkeletonRows } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Overlay';
import { diffWords, isUnchanged } from '@/lib/diff';
import { FIELD_NAME, useTextFindings, type FieldFindings, type FixField } from './flagged';
import { fmtDateTime } from '@/lib/utils';
import { Icon } from '@/components/ui/Icon';
import { versionPage, type VersionFilter, type VersionFilterMode, VERSIONS_PER_PAGE } from './versionList';
import { knownRuns } from '@/pages/validation/knownRuns';
import { useValidationRun } from '@/pages/validation/useValidation';
import { Person } from '@/lib/people';

type Version = CreativeVersionPage['items'][number];

/* ---------- Version timeline (NRC-22) ---------- */

type ISODate = NonNullable<ComponentProps<typeof DateInput>['value']>;

const FILTER_TYPES: { value: VersionFilterMode; label: string }[] = [
  { value: 'search', label: 'Search' },
  { value: 'date', label: 'Date saved' },
  { value: 'order', label: 'Order' },
];
/** Pages of the history loaded at most (50 a page): far more versions than one draft gets. */
const MAX_PAGES = 20;

/**
 * Every saved version with who saved it and what validation said about that exact version.
 * Versions are never changed: "Use this text" copies an older text into the editor, and saving
 * it makes a new version. Folded by default to the latest version (3 Dec 2026); opened, it shows
 * 5 a page with one filter box whose kind is chosen beside it: search, the day saved, or the order.
 */
export function VersionHistory({ creative, current, onRestore, readOnly }: {
  creative: Creative;
  /** The text in the editor now (may be unsaved). */
  current: BriefText;
  onRestore: (v: Version) => void;
  readOnly: boolean;
}): ReactElement {
  const t = useT();
  const { context } = useSession();
  const q = useInfiniteQuery({
    queryKey: ['creative-versions', context.tenant.tenant_id, creative.id, creative.version],
    queryFn: ({ pageParam, signal }) => creativesApi.versions(creative.id, { cursor: pageParam, limit: 50, signal }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  // The API has no search, day or order of its own yet: the whole history is loaded, then filtered here.
  const loaded = q.data?.pages.length ?? 0;
  useEffect(() => {
    if (q.hasNextPage && !q.isFetchingNextPage && loaded < MAX_PAGES) void q.fetchNextPage();
  }, [q.hasNextPage, q.isFetchingNextPage, loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const [compare, setCompare] = useState<Version | null>(null);
  const versions = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data]);
  const [filter, setFilter] = useState<VersionFilter>({ mode: 'search', query: '', date: undefined, order: 'newest' });
  const [page, setPage] = useState(1);
  const change = (patch: Partial<VersionFilter>) => { setFilter((f) => ({ ...f, ...patch })); setPage(1); };
  const view = versionPage(versions, filter, page);
  const filtered = (filter.mode === 'search' && !!filter.query.trim()) || (filter.mode === 'date' && !!filter.date);

  const trigger = (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <Icon name="clock" size={20} color="secondary" />
      <Heading level={3}>{t('Versions')}</Heading>
      <Text type="body" color="secondary">{t('Latest: Version {n}', { n: creative.version })}</Text>
      <Badge variant="brand">Current</Badge>
      <ValidationOf creative={creative} version={creative.version} />
    </HStack>
  );

  const box = filter.mode === 'search'
    ? <TextInput label={t('Search versions')} plain type="search" placeholder={t('Version 3')} value={filter.query} hasClear width="100%"
        startIcon={<Icon name="search" />} onChange={(v) => change({ query: v })} />
    : filter.mode === 'date'
      ? <DateInput label={t('Day saved')} plain value={filter.date as ISODate | undefined} hasClear width="100%" presentation="adaptive-bottom-sheet"
          onChange={(v) => change({ date: v ?? undefined })} />
      : <Selector label={t('Order')} plain width="100%" value={filter.order}
          options={[{ value: 'newest', label: t('Newest first') }, { value: 'oldest', label: t('Oldest first') }]}
          onChange={(v) => change({ order: v === 'oldest' ? 'oldest' : 'newest' })} />;

  return (
    <Card>
      <CardBody>
        <Collapsible trigger={trigger} defaultIsOpen={false}>
          {q.isPending ? (
            <SkeletonRows rows={3} />
          ) : q.isError ? (
            isApiError(q.error) && q.error.kind === 'not_implemented'
              ? <Text type="body" color="secondary">{t('Version history is not available yet.')}</Text>
              : <Alert tone="blocked" title={t('Versions could not be loaded')} action={<Button size="sm" variant="secondary" icon="refresh" onClick={() => void q.refetch()}>Try again</Button>} />
          ) : (
            <VStack gap={3} paddingBlockStart={3}>
              <HStack gap={2} vAlign="end" data-tour="version-filter">
                <VStack width={140}>
                  <Selector label={t('Filter by')} labelTooltip={t('Choose how to narrow the list: search by number, pick a day, or change the order.')} width="100%" value={filter.mode} options={FILTER_TYPES.map((o) => ({ ...o, label: t(o.label) }))}
                    onChange={(v) => change({ mode: (v as VersionFilterMode | null) ?? 'search' })} />
                </VStack>
                <StackItem size="fill">{box}</StackItem>
              </HStack>
              {view.items.length === 0 ? (
                <VStack gap={2} hAlign="start">
                  <Text type="body" color="secondary">
                    {t(filter.mode === 'date' ? 'No version was saved on that day.' : 'No version matches this search.')}
                  </Text>
                  <Button size="sm" variant="secondary" onClick={() => change({ query: '', date: undefined })}>Clear the filter</Button>
                </VStack>
              ) : (
                <List hasDividers aria-label={t(filter.mode === 'order' && filter.order === 'oldest' ? 'Saved versions, oldest first' : 'Saved versions, newest first')}>
                  {view.items.map((v) => (
                    <ListItem key={v.version} align="start"
                      label={(
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <Text type="body" weight="semibold">{t('Version {n}', { n: v.version })}</Text>
                          {v.version === creative.version && <Badge variant="brand">Current</Badge>}
                          {v.version === 1 && <Badge>First brief</Badge>}
                        </HStack>
                      )}
                      description={(
                        <VStack gap={1} hAlign="start">
                          <Text type="supporting" color="secondary">{t('Saved {date} by', { date: fmtDateTime(v.created_at) })} <Person id={v.created_by} name={v.created_by_name} /></Text>
                          <Button size="sm" variant="ghost" icon="eye" onClick={() => setCompare(v)}
                            aria-label={t('Compare version {n} with the text now', { n: v.version })}>Compare with now</Button>
                        </VStack>
                      )}
                      endContent={<ValidationOf creative={creative} version={v.version} />} />
                  ))}
                </List>
              )}
              {view.total > 0 && (
                <VStack gap={2} hAlign="center">
                  {view.total > VERSIONS_PER_PAGE && (
                    <Pagination page={view.page} onChange={setPage} totalItems={view.total} pageSize={VERSIONS_PER_PAGE}
                      size="sm" variant="pages" label={t('Pages of versions')} />
                  )}
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    {t(filtered
                      ? (view.total === 1 ? '{first}–{last} of {total} matching version' : '{first}–{last} of {total} matching versions')
                      : (view.total === 1 ? '{first}–{last} of {total} version' : '{first}–{last} of {total} versions'),
                    { first: (view.page - 1) * VERSIONS_PER_PAGE + 1, last: (view.page - 1) * VERSIONS_PER_PAGE + view.items.length, total: view.total })}
                    {q.hasNextPage && ` · ${t('loading older versions…')}`}
                  </Text>
                </VStack>
              )}
            </VStack>
          )}
        </Collapsible>
      </CardBody>
      {compare && (
        <CompareDialog version={compare} current={current} readOnly={readOnly}
          onClose={() => setCompare(null)}
          onRestore={() => { onRestore(compare); setCompare(null); }} />
      )}
    </Card>
  );
}

/**
 * What the brief check said about one exact version: from
 * CreativeRead.validation_runs when the API lists it, else from a check
 * started in this tab.
 */
function ValidationOf({ creative, version }: { creative: Creative; version: number }) {
  const t = useT();
  const { context } = useSession();
  const runs = (creative.validation_runs ?? []).filter((r) => r.creative_version === version);
  const listed = runs.find((r) => r.input_kind === 'brief') ?? runs[0];
  const known = listed ? undefined : knownRuns(context.tenant.tenant_id, creative.id).find((r) => r.kind === 'brief' && r.version === version);
  const fetched = useValidationRun(known?.id);
  const run = listed ?? fetched.data;
  if (!run) return <Badge>{known && fetched.isPending ? 'Loading' : 'Not validated'}</Badge>;
  if (isInProgress(run.state)) return <Badge variant="brand">Checking</Badge>;
  if (run.state === 'FAILED' || run.state === 'CANCELLED') return <Badge variant="blocked">Check did not finish</Badge>;
  if (run.outcome === 'PASS') return <Badge variant={run.is_current ? 'done' : 'neutral'}>{t(run.is_current ? 'Passed' : 'Passed (old)')}</Badge>;
  if (run.outcome === 'FAIL') return <Badge variant="blocked">Failed</Badge>;
  return <Badge variant="waiting">Needs review</Badge>;
}

/* ---------- Compare ---------- */

function CompareDialog({ version, current, readOnly, onClose, onRestore }: {
  version: Version;
  current: BriefText;
  readOnly: boolean;
  onClose: () => void;
  onRestore: () => void;
}) {
  const t = useT();
  const old: BriefText = { prompt: version.current_prompt, caption: version.caption ?? '', imageText: version.image_text ?? '' };
  const same = old.prompt === current.prompt && old.caption === current.caption && old.imageText === current.imageText;
  return (
    <Modal open onClose={onClose} size="xl" icon="eye" title={t('Version {n} compared with the text now', { n: version.version })}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          {!readOnly && !same && (
            <Button variant="primary" onClick={onRestore}>{t('Use version {n} text', { n: version.version })}</Button>
          )}
        </>
      )}>
      <VStack gap={4}>
        <Text type="body" color="secondary">
          <span className="diff-del">{t('Removed')}</span> {t('words are in version {n} only;', { n: version.version })}{' '}
          <span className="diff-ins">{t('added')}</span> {t('words are in the text now. Nothing changes until you choose.')}
        </Text>
        <DiffBlock label="Brief" before={old.prompt} after={current.prompt} />
        <DiffBlock label="Caption" before={old.caption} after={current.caption} />
        {(old.imageText || current.imageText) && <DiffBlock label="Text on the image" before={old.imageText} after={current.imageText} />}
        {!readOnly && !same && (
          <Text type="supporting" color="secondary">{t('Using an older text puts it in the editor. It saves as a new version; version {n} itself stays as it was.', { n: version.version })}</Text>
        )}
      </VStack>
    </Modal>
  );
}

/** Word differences between two texts, under a heading. */
export function DiffBlock({ label, before, after }: { label: string; before: string; after: string }): ReactElement {
  const t = useT();
  const parts = useMemo(() => diffWords(before, after), [before, after]);
  return (
    <section aria-label={t('{label} differences', { label: t(label) })}><VStack gap={2}>
      <Heading level={3}>{t(label)}</Heading>
      {isUnchanged(parts) ? (
        <Text type="body" color="secondary">{t(before ? 'No change.' : 'No change (empty in both).')}</Text>
      ) : (
        <AxCard variant="muted" padding={3}><Text type="body" wordBreak="break-word" as="p">
          {parts.map((p, i) => p.kind === 'same'
            ? <span key={i}>{p.text}</span>
            : p.kind === 'removed'
              ? <del key={i} className="diff-del"><VisuallyHidden>{t('removed: ')}</VisuallyHidden>{p.text}</del>
              : <ins key={i} className="diff-ins"><VisuallyHidden>{t('added: ')}</VisuallyHidden>{p.text}</ins>)}
        </Text></AxCard>
      )}
    </VStack></section>
  );
}

/* ---------- Findings to fix ---------- */

/** Where an applied suggestion goes: the brief, the caption or the words on the image. */
export type { FixField } from './flagged';

/**
 * "To fix from the last validation", beside the editor: what the last brief check and
 * the last caption check found, in one group each, because one click checks both
 * (NRC-7). Each fix with exact replacement words can be used on its own, one after
 * another: it finds its words in the text as it is now, so using one never hides the
 * others. A fix whose words are no longer there says so.
 */
/**
 * What the last validation found that cannot be fixed in the box itself ("Fix in place A",
 * 3 Dec 2026): findings that point at no words, and mandatory rules that could not be checked.
 * Findings that point at words are marked in the box and fixed there (TextFlags), so they are
 * not repeated here; once their words are gone they are gone from here too.
 */
export function FindingsToFix({ creative }: {
  creative: Creative;
  /** The text in the boxes now, saved or not. Kept for callers; the list no longer needs it. */
  current?: Record<FixField, string>;
}): ReactElement | null {
  const t = useT();
  const found = useTextFindings(creative);
  const groups = (['prompt', 'imageText', 'caption'] as const).map((f) => found[f]);
  const shown = groups.filter((g) => g.query.isError
    || (g.run && (unplaced(g).length > 0 || unassessedMandatory(g.run).length > 0)));
  if (!shown.length) return null;
  return (
    <section aria-label={t('Findings to fix')}><VStack gap={3}><Divider />
      <Text type="body" weight="semibold">{t('To fix from the last validation')}</Text>
      {shown.map((g) => <FixGroup key={g.field} group={g} creative={creative} />)}
    </VStack></section>
  );
}

/** The findings of a field's last check that point at no words, so they have no mark in the box. */
const unplaced = (g: FieldFindings) => (g.run?.findings ?? []).filter((f) => !g.flags.some((x) => x.finding === f));

const FIELD_WORD: Record<FixField, string> = { prompt: 'Brief', caption: 'Caption', imageText: 'Text on the image' };

function FixGroup({ group, creative }: {
  group: FieldFindings;
  creative: Creative;
}): ReactElement {
  const t = useT();
  const { run, query, field } = group;
  // A run that can't be read must not look like "nothing to fix" (e.g. a response that fails the contract).
  if (query.isError || !run) {
    return (
      <Alert tone="blocked" title={t('The findings to fix could not be loaded')}
        action={<Button size="sm" variant="secondary" icon="refresh" onClick={() => void query.refetch()}>Try again</Button>}>
        {t('The last {field} check may still have findings for this draft. Try again before you rely on this list.', { field: t(FIELD_NAME[field]) })}
      </Alert>
    );
  }
  const unassessed = unassessedMandatory(run);
  const older = run.creative_version !== creative.version;
  return (
    <VStack gap={1}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Text type="body" weight="semibold">{t(FIELD_WORD[field])}</Text>
        <Text type="supporting" color="secondary">{t('checked in version {n}', { n: run.creative_version })}</Text>
        <StackItem size="fill">{null}</StackItem>
        <AxLink href={`/marketing/validation/${encodeURIComponent(creative.id)}/${encodeURIComponent(run.validation_run_id)}`}>{t('Evidence')}</AxLink>
      </HStack>
      {older && <Text type="supporting" color="secondary">{t('These are for version {n}. After your changes, validate again to see what is still open.', { n: run.creative_version })}</Text>}
      <List listStyle="disc" density="compact">
        {unassessed.map((r) => <ListItem key={r.rule_id} label={r.reason ?? t('{rule} could not be assessed.', { rule: r.rule_id })} />)}
        {unplaced(group).map((f, i) => (
          <ListItem key={i} label={f.explanation}
            description={f.suggested_correction ? <Text type="supporting" color="secondary">{t('Suggested: {text}', { text: f.suggested_correction })}</Text> : undefined} />
        ))}
      </List>
    </VStack>
  );
}
