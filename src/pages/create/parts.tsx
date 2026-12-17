import { useT } from '@/context/LanguageContext';
import { plainTx, type Tx } from './tx';
import { reviewHref } from '@/pages/approvals/queueList';
import { InfoTip } from '@/components/ui/InfoTip';
import { TERMS } from '@/config/help';
import { useState, type ReactNode, type ReactElement } from 'react';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Stack } from '@astryxdesign/core/Stack';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { exhaustive } from '@/lib/exhaustive';
import { ChannelLabel } from '@/components/ui/PlatformLogo';
import { Heading, Text } from '@/components/ui/Text';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Banner } from '@astryxdesign/core/Banner';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Link as AxLink } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Section } from '@astryxdesign/core/Section';
import { Spinner } from '@astryxdesign/core/Spinner';
import { HStack, VStack, StackItem } from '@astryxdesign/core/Layout';
import type { PostFormat, StudySnapshot } from '@/api/session';
import type { Creative, Versioned } from '@/api/creatives';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardFoot, CardHead } from '@/components/ui/Card';
import { GeneratedImagePreview } from '@/components/media/GeneratedImagePreview';
import { ImageFrame, frameWidth } from '@/components/media/ImageFrame';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Overlay';
import { fmtDateTime } from '@/lib/utils';
import type { SaveState } from './useDraftEditor';
import type { CheckView } from './useDraftChecks';
import type { JobProgress } from '@/api/jobs';
import { GlassImage, GlassReveal } from './Loading';
import { Person } from '@/lib/people';

/* ---------- Labels ---------- */

const languageNames = (() => {
  try { return new Intl.DisplayNames(['en'], { type: 'language' }); } catch { return null; }
})();
/** The language's English name, in the chosen language when `t` is given ("English", "Spanish"). */
export const languageLabel = (code: string, t: Tx = plainTx): string => t(languageNames?.of(code) ?? code);

const words = (s: string) => s.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
/** A text post (API #95, NRC-14) has no image, so no size. */
export const formatLabel = (f: Pick<PostFormat, 'channel' | 'post_format'> & { aspect_ratio?: string | null }, t: Tx = plainTx): string =>
  `${words(f.channel)} · ${f.post_format === 'text' ? t('Text post') : t(words(f.post_format))}${f.aspect_ratio ? ` (${f.aspect_ratio})` : ''}`;
export const formatKey = (f: Pick<PostFormat, 'channel' | 'post_format'>): string => `${f.channel}|${f.post_format}`;

/* ---------- Step section (from the NRC Connect "Create post" studio) ---------- */

export function Step({ n, icon, title, hint, aside, children }: {
  n: number;
  /** Shown in place of the step number; the number is still read out as "Step n". */
  icon: IconName;
  title: string; hint?: ReactNode;
  /** Shown at the right end of the step's heading row, such as a status badge. */
  aside?: ReactNode;
  children: ReactNode;
}): ReactElement {
  const t = useT();
  return (
    <VStack gap={3}>
      {n > 1 && <Divider />}
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Icon name={icon} size={20} title={t('Step {n}', { n })} />
        <Heading level={2}>{t(title)}</Heading>
        {hint && <Text type="supporting" color="secondary">{typeof hint === 'string' ? t(hint) : hint}</Text>}
        {aside && <><StackItem size="fill">{null}</StackItem>{aside}</>}
      </HStack>
      {children}
    </VStack>
  );
}

/* ---------- Approved study facts (read-only) ---------- */

/**
 * Shown exactly as received from the study snapshot; never editable. One line
 * always shows the status and the key facts; the full facts open below it and
 * start open, because the writer needs them while writing the brief.
 */
export function StudyFacts({ study }: { study: StudySnapshot }): ReactElement {
  const t = useT();
  // Closed until the creator asks: the form, not the facts, is what the page opens on (3 Dec 2026).
  const [open, setOpen] = useState(false);
  const narrow = useMediaQuery('(max-width: 640px)');
  const f = study.facts;
  const ages = f.min_age != null || f.max_age != null
    ? t('{min} to {max} years', { min: f.min_age ?? t('Any'), max: f.max_age ?? t('any') })
    : null;
  const summary = [
    f.min_age != null || f.max_age != null ? t('Ages {min} to {max}', { min: f.min_age ?? t('any'), max: f.max_age ?? t('any') }) : null,
    f.sites.length ? f.sites.join(', ') : null,
  ].filter(Boolean).join(' · ');
  const recruiting = study.recruitment_status === 'recruiting';
  const rows: [string, ReactNode][] = [
    ['Condition', f.condition],
    ['Who can take part', f.eligibility_summary],
    ...(ages ? [['Ages', ages] as [string, ReactNode]] : []),
    ...(f.sites.length ? [['Sites', f.sites.join(', ')] as [string, ReactNode]] : []),
    ...(f.compensation_statement ? [['Compensation', f.compensation_statement] as [string, ReactNode]] : []),
    ...(f.approved_claims.length ? [['Approved claims', (
      <VStack gap={1}>{f.approved_claims.map((c, i) => <Text key={i} type="body">{c}</Text>)}</VStack>
    )] as [string, ReactNode]] : []),
    ...(f.contact_url ? [['Contact', <AxLink href={f.contact_url} target="_blank">{f.contact_url}</AxLink>] as [string, ReactNode]] : []),
  ];
  return (
    <AxCard padding={0}>
      {/* One line on wide screens, with the button at the end; on a phone the button sits under the facts line. */}
      <Stack direction={narrow ? 'vertical' : 'horizontal'} gap={narrow ? 2 : 3} vAlign={narrow ? undefined : 'center'}
        hAlign={narrow ? 'start' : undefined} paddingInline={3} paddingBlock={2}>
        <StackItem size={narrow ? undefined : 'fill'}>
          <HStack gap={3} vAlign="center" wrap="wrap">
            <HStack gap={1.5} vAlign="center">
              <Icon name="lock" title={t('Read-only')} />
              <Text type="body" weight="semibold">{t('Approved facts')}</Text>
              <InfoTip text={t(TERMS.create.approvedFacts.meaning)} label={t('What "{label}" means', { label: t('Approved facts') })} />
            </HStack>
            <HStack gap={1.5} vAlign="center">
              <StatusDot variant={recruiting ? 'success' : 'neutral'} label={t('Recruitment status')} />
              <Text type="body" weight="medium">{t(recruiting ? 'Recruiting' : 'Closed')}</Text>
            </HStack>
            {summary && <Text type="body" color="secondary">{summary}</Text>}
          </HStack>
        </StackItem>
        <StackItem>
          <Button variant="secondary" size="sm" endIcon={open ? 'chev-up' : 'chev'} aria-expanded={open}
            onClick={() => setOpen((o) => !o)}>
            {t(open ? 'Hide facts' : 'Show facts')}
          </Button>
        </StackItem>
      </Stack>
      {open && (
        <Section variant="muted" dividers={['top']} paddingInline={3} paddingBlock={4}>
          <VStack gap={4}>
            <MetadataList>
              {rows.map(([k, v]) => <MetadataListItem key={k} label={t(k)}>{v}</MetadataListItem>)}
            </MetadataList>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <Text type="supporting" color="secondary">
                {t('Approved by')} <Person id={study.approved_by} /> {t('on')} {fmtDateTime(study.approved_at)} · {t('snapshot')} <Text type="code" size="sm">{`${study.snapshot_id} v${study.version}`}</Text>
              </Text>
              <StackItem size="fill">{null}</StackItem>
              {study.is_synthetic && <Badge variant="waiting">{t('Synthetic staging study')}</Badge>}
            </HStack>
          </VStack>
        </Section>
      )}
    </AxCard>
  );
}

/** Required wording from the study, shown under the caption. The user includes it; the validator checks it. */
export function RequiredWording({ texts }: { texts: string[] }): ReactElement | null {
  const t = useT();
  if (!texts.length) return null;
  return (
    <Banner status="info" collapsible={false} icon={<Icon name="lock" />}
      title={t('Required wording: must appear exactly as written')}
      description={<VStack gap={1}>{texts.map((w, i) => <Text key={i} type="body" wordBreak="break-word">{w}</Text>)}</VStack>} />
  );
}

/* ---------- Live preview ---------- */

/** How the post reads, before any image exists. Always a draft for review. */
export function PostPreview({ tenantName, caption, format, image, media = 'image', full, generating, progress, reveal }: {
  tenantName: string;
  caption: string;
  format?: PostFormat;
  /** The stored image, once there is one: shown through the API, with its link renewed when it expires. */
  image?: { assetId: string; alt: string; provenance?: boolean };
  /** What the post will carry, for the words while there is nothing to show yet (15 Dec 2026). */
  media?: 'image' | 'video';
  /** Final preview: the caption is never shortened. */
  full?: boolean;
  /**
   * An image job is running: the picture area shows the glassy loading from the "Create post flow"
   * prototype (3 Dec 2026) until it ends, so the preview itself says a picture is coming.
   */
  generating?: boolean;
  /** The running job's step, for the words and the bar on the glass. */
  progress?: JobProgress;
  /** The image has just been made: the glass slides away to reveal it. */
  reveal?: boolean;
}): ReactElement {
  const t = useT();
  // A text post (API #95) is its caption only: no picture area.
  if (format?.has_image === false) return <PreviewCard tenantName={tenantName} caption={caption} format={format}>{null}</PreviewCard>;
  const ratio = format?.width_px && format.height_px ? format.width_px / format.height_px : 1;
  if (generating) {
    // While a job runs an earlier image is not its result, so the glass hides it.
    return (
      <PreviewCard tenantName={tenantName} caption={caption} format={format}>
        <GlassImage ratio={ratio} progress={progress} again={!!image} />
      </PreviewCard>
    );
  }
  return (
    <PreviewCard tenantName={tenantName} caption={caption} format={format}>
      {image && reveal
        ? (
          // The glass lies over the new picture and slides away (src/index.css, data-reveal-host). The
          // host takes the image frame's width, so the glass covers the picture and nothing beside it.
          <HStack hAlign="center">
            <VStack width={frameWidth(ratio)} maxWidth="100%" data-reveal-host="">
              <GeneratedImagePreview assetId={image.assetId} alt={image.alt} ratio={ratio} provenance={image.provenance} />
              <GlassReveal />
            </VStack>
          </HStack>
        )
        : image
        ? <GeneratedImagePreview assetId={image.assetId} alt={image.alt} ratio={ratio} provenance={image.provenance} />
        : (
          <ImageFrame ratio={ratio}>
            <Center axis="both" height="100%" padding={6}>
              <VStack gap={2} hAlign="center">
                <Icon name={media === 'video' ? 'film' : 'img'} size={24} color="secondary" />
                <Text type="supporting" color="secondary" justify="center">{t(media === 'video'
                  ? (full ? 'No video yet. The video is generated after the brief passes validation.' : 'The video is generated from the brief after it passes validation.')
                  : (full ? 'No image yet. The image is generated after the brief passes validation.' : 'The image is generated from the brief after it passes validation.'))}</Text>
              </VStack>
            </Center>
          </ImageFrame>
        )}
    </PreviewCard>
  );
}

/** The post card around the preview: who posts it, the format and the caption, then the picture area. */
function PreviewCard({ tenantName, caption, format, children }: {
  tenantName: string;
  caption: string;
  format?: PostFormat;
  children: ReactNode;
}): ReactElement {
  const t = useT();
  return (
    <AxCard padding={0} data-card="">
      <Section variant="transparent" padding={4}>
        <VStack gap={3}>
          <HStack gap={3} vAlign="center">
            <Avatar name={tenantName} size="sm" />
            <StackItem size="fill">
              <VStack gap={0.5}>
                <Text type="body" weight="semibold" maxLines={1}>{tenantName}</Text>
                {format
                  ? <ChannelLabel text={formatLabel(format, t)} supporting />
                  : <Text type="supporting" color="secondary">{t('Post')}</Text>}
              </VStack>
            </StackItem>
            <Badge>Draft for review</Badge>
          </HStack>
          <Text type="body" wordBreak="break-word" color={caption.trim() ? 'primary' : 'secondary'}>
            {caption.trim() || t('The caption appears here.')}
          </Text>
        </VStack>
      </Section>
      {children}
    </AxCard>
  );
}

/* ---------- Save status ---------- */

export function SaveStatus({ state, version }: { state: SaveState; version?: number }): ReactElement {
  const t = useT();
  const [variant, text] = ((): [Parameters<typeof Badge>[0]['variant'], string] => {
    switch (state.kind) {
      case 'unsaved': return ['neutral', 'Not saved yet'];
      case 'dirty': return ['waiting', 'Unsaved changes'];
      case 'saving': return ['brand', 'Saving'];
      case 'saved': return ['done', t('Saved · version {n}', { n: version ?? 0 })];
      case 'failed': return ['blocked', 'Save failed'];
      case 'conflict': return ['blocked', 'Version conflict'];
      case 'readonly': return ['neutral', 'Read-only'];
      default: return exhaustive(state, ['neutral', 'Status unknown']);
    }
  })();
  return <span role="status" aria-live="polite"><Badge variant={variant}>{t(text)}</Badge></span>;
}

/* ---------- Validation and generation readiness ---------- */

interface CheckAction { onClick: () => void; busy: boolean; disabled?: boolean }

/** Where the review of the draft stands (NRC-23 reviewer queue), shown as its Status. */
export interface ReviewView {
  /** "Waiting for review", "Approved", "Changes requested", "Rejected" or "Draft for review". */
  word: string;
  /** One line under it, such as the reviewer's reason. */
  note?: string;
  /** The note is the reviewer's own words: it stays on screen instead of behind an info icon. */
  quote?: boolean;
  /** The review request, when there is one. */
  href?: string;
}

/** The one "Validate version" action (NRC-7 one click), when it replaces the separate buttons. */
export interface OneClickValidate extends CheckAction {
  /** What this version has to check: the brief always, the caption when written, the image when made. */
  given: CheckView['kind'][];
  /** The results page of the last one-click check of this version, when this tab knows it. */
  resultsHref?: string;
}

/**
 * One line of the checklist (Validation 6 design): the mark first, the part's
 * name, and the result in words at the end. Grey until its check has a result
 * for this version; then a green tick (passed), a red cross (failed) or an
 * orange mark (a person must decide). The word says the same as the mark, so
 * the state never rests on colour alone. The name and the result are in italics, as in
 * the design: Astryx Text has no italic option, so the plain HTML <i> carries it.
 */
function CheckLine({ check }: { check: CheckView }): ReactElement {
  const t = useT();
  const outOfDate = check.text === t('Out of date');
  const [mark, word, settled] = ((): [ReactNode, string, boolean] => {
    if (check.inProgress) return [<Spinner size="md" aria-label={t('{label}: checking', { label: check.label })} />, t('Checking'), true];
    if (outOfDate) return [<Icon name="check-circle" color="disabled" />, t('Out of date'), false];
    switch (check.variant) {
      case 'done': return [<Icon name="check-circle" color="success" />, t('Passed'), true];
      case 'blocked': return [<Icon name="x-circle" color="error" />, check.text, true];
      case 'waiting': return [<Icon name="alert-circle" color="warning" />, check.text, true];
      default: return [<Icon name="check-circle" color="disabled" />, t('Not run yet'), false];
    }
  })();
  return (
    <VStack gap={0.5}>
      <HStack gap={2} vAlign="center">
        {mark}
        <StackItem size="fill">
          <Text type="body" color={settled ? 'primary' : 'secondary'}><i>{check.label}</i></Text>
        </StackItem>
        <Text type="body" color="secondary"><i>{word}</i></Text>
      </HStack>
      {/* An out-of-date line says why, such as which version was last validated. */}
      {outOfDate && check.note && <Text type="supporting" color="secondary">{check.note}</Text>}
    </VStack>
  );
}

/**
 * A label and status row of the one-button card: the label grey with the why
 * behind an info icon, the status as a badge. `shown` is a line that must stay
 * on screen, such as a reviewer's own words.
 */
function PlainRow({ label, note, shown, children }: { label: string; note?: string; shown?: string; children: ReactNode }): ReactElement {
  const t = useT();
  return (
    <VStack gap={1}>
      <HStack gap={2} hAlign="between" vAlign="center">
        <HStack gap={1} vAlign="center">
          <Text type="body" color="secondary">{t(label)}</Text>
          {note && <InfoTip text={t(note)} label={t('About {title}', { title: t(label).toLowerCase() })} />}
        </HStack>
        {children}
      </HStack>
      {shown && <Text type="supporting" color="secondary">{t(shown)}</Text>}
    </VStack>
  );
}

/** Where a reviewer opens this post (NRC-12): the link goes by creative id, because the backend lists no review queue. */

/** The link to this post's review page, to open or to copy and send to a reviewer. */
function ReviewLink({ creativeId }: { creativeId: string }): ReactElement {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard.writeText(`${window.location.origin}${reviewHref(creativeId)}`).then(() => setCopied(true));
  };
  return (
    <PlainRow label="Review link" note="Send this link to a reviewer. They open the post, choose the account it goes to and decide.">
      <HStack gap={2} vAlign="center" wrap="wrap">
        <AxLink href={reviewHref(creativeId)}>{t('Open review page')}</AxLink>
        <Button variant="ghost" size="sm" onClick={copy}>{t(copied ? 'Link copied' : 'Copy review link')}</Button>
      </HStack>
    </PlainRow>
  );
}

/** The review status as a badge colour: the word always says the same. */
const REVIEW_BADGE: Record<string, CheckView['variant']> = {
  'Waiting for review': 'waiting', Approved: 'done', 'Changes requested': 'blocked', Rejected: 'blocked',
};

/**
 * The card with one "Validate version" (NRC-7 one click), laid out as the
 * "Validation 6 — Plain, two columns" design: status and generation, a
 * divider, one line per part the version has, then the button with
 * "View results" beside it.
 */
function OneClickReadiness({ creative, editing, checks, generation, oneClick, review }: {
  creative: Creative;
  editing: boolean;
  checks: CheckView[];
  generation: { variant: CheckView['variant']; text: string; note?: string };
  oneClick: OneClickValidate;
  review?: ReviewView;
}): ReactElement {
  const t = useT();
  const link = (c: CheckView) => `/marketing/validation/${encodeURIComponent(creative.id)}/${encodeURIComponent(c.runId!)}`;
  return (
    <Card>
      <CardHead title="Validation and generation"
        info={t(editing ? 'Changes save first; then validate the new version.' : 'Validation is an automated check, not an approval.')} />
      <VStack gap={2}>
        {/* The reviewer's own words stay on screen; the other notes sit behind the info icon. */}
        <PlainRow label="Status" {...(review?.quote ? { shown: review.note } : { note: review?.note })}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Badge variant={REVIEW_BADGE[review?.word ?? ''] ?? 'neutral'}>{t(review?.word ?? 'Draft for review')}</Badge>
            {review?.href && <AxLink href={review.href}>{t('Open')}</AxLink>}
          </HStack>
        </PlainRow>
        {/* The note says why generation waits; when it is allowed, the green badge is enough. */}
        <PlainRow label="Generation" note={generation.variant === 'done' ? undefined : generation.note}>
          <Badge variant={generation.variant}>{generation.text}</Badge>
        </PlainRow>
        {!editing && <ReviewLink creativeId={creative.id} />}
      </VStack>
      <Divider />
      <section aria-label={t('Checks for version {n}', { n: creative.version })}>
        <VStack gap={3}>
          {checks.filter((c) => oneClick.given.includes(c.kind)).map((c) => <CheckLine key={c.kind} check={c} />)}
        </VStack>
      </section>
      <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
        {/* Blue until the brief passes; then the blue moves on to "Generate image" / "Generate video" (Praneeth, 10 Dec 2026). */}
        <Button variant={generation.variant === 'done' ? 'secondary' : 'primary'} icon="shield" disabled={!!oneClick.disabled || editing || checks.some((c) => c.inProgress)}
          loading={oneClick.busy} onClick={oneClick.onClick}>
          {t('Validate version {n}', { n: creative.version })}
        </Button>
        <HStack gap={3} vAlign="center" wrap="wrap">
          {/* The clip's check is its own run, so its results keep their own link beside the one-click results. */}
          {oneClick.resultsHref && checks.filter((c) => c.kind === 'video' && c.runId).map((c) => (
            <AxLink key={c.kind} href={link(c)}>{t(c.inProgress ? 'Follow the video check' : 'Video results')}</AxLink>
          ))}
          {oneClick.resultsHref
            ? <AxLink href={oneClick.resultsHref}>{t('View results')}</AxLink>
            // No one-click check known in this tab: link each run the draft knows.
            : checks.filter((c) => c.runId).map((c) => (
              <AxLink key={c.kind} href={link(c)}>
                {c.kind === 'brief' ? t(c.inProgress ? 'Follow the running check' : 'View results') : t('{label} results', { label: c.label })}
              </AxLink>
            ))}
        </HStack>
      </HStack>
    </Card>
  );
}

/**
 * What is known about the current version: the brief, caption and image
 * checks, and whether the server allows generating the image. Local edits make
 * every result out of date at once.
 */
export function ReadinessCard({ creative, editing, checks, generation, actions, oneClick, review }: {
  creative: Creative;
  editing: boolean;
  checks: CheckView[];
  generation: { variant: CheckView['variant']; text: string; note?: string };
  /** Present for a check when this user may run it on this draft now. */
  actions: Partial<Record<CheckView['kind'], CheckAction>>;
  /** One button for every check (NRC-7 one click). When given, it replaces the separate buttons and links. */
  oneClick?: OneClickValidate;
  /** Where the review stands, in the one-click card. */
  review?: ReviewView;
}): ReactElement {
  const t = useT();
  if (oneClick) return <OneClickReadiness creative={creative} editing={editing} checks={checks} generation={generation} oneClick={oneClick} review={review} />;
  const brief = checks.find((c) => c.kind === 'brief');
  const link = (c: CheckView) => `/marketing/validation/${encodeURIComponent(creative.id)}/${encodeURIComponent(c.runId!)}`;
  return (
    <Card>
      <CardHead title="Validation and generation" />
      <CardBody>
        <Row label="Status"><Badge>Draft for review</Badge></Row>
        {checks.map((c) => (
          <Row key={c.kind} label={c.kind === 'brief' ? 'Validation' : t('{label} check', { label: c.label })} note={c.note}>
            <Badge variant={c.variant}>{c.text}</Badge>
          </Row>
        ))}
        <Row label="Generation" note={generation.note}><Badge variant={generation.variant}>{generation.text}</Badge></Row>
      </CardBody>
      <CardFoot>
        <HStack gap={2} vAlign="center" wrap="wrap">
          {/* Blue until the brief passes; then the blue moves on to the generate button (Praneeth, 10 Dec 2026). */}
          <Button variant={generation.variant === 'done' ? 'secondary' : 'primary'} icon="shield" disabled={!actions.brief || !!actions.brief.disabled || editing || !!brief?.inProgress}
            loading={actions.brief?.busy} onClick={actions.brief?.onClick}>
            {t('Validate version {n}', { n: creative.version })}
          </Button>
          {actions.text && (
            <Button variant="secondary" disabled={!!actions.text.disabled || editing} loading={actions.text.busy} onClick={actions.text.onClick}>Check caption</Button>
          )}
          {actions.image && (
            <Button variant="secondary" disabled={!!actions.image.disabled || editing} loading={actions.image.busy} onClick={actions.image.onClick}>Check image</Button>
          )}
          {actions.video && (
            <Button variant="secondary" disabled={!!actions.video.disabled || editing} loading={actions.video.busy} onClick={actions.video.onClick}>Check video</Button>
          )}
        </HStack>
        {checks.filter((c) => c.runId).map((c) => (
          <AxLink key={c.kind} href={link(c)}>
            {c.kind === 'brief'
              ? (c.inProgress ? t('Follow the running check') : t('View results for version {n}', { n: c.runVersion ?? creative.version }))
              : t('{label} check results', { label: c.label })}
          </AxLink>
        ))}
        <Text type="supporting" color="secondary">
          {t(editing ? 'Changes save first; then validate the new version.' : 'Validation is an automated check, not an approval.')}
        </Text>
      </CardFoot>
    </Card>
  );
}

function Row({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  const t = useT();
  return (
    <VStack gap={1}>
      <HStack gap={2} hAlign="between" vAlign="center"><Text type="body" weight="semibold">{t(label)}</Text>{children}</HStack>
      {note && <Text type="supporting" color="secondary">{t(note)}</Text>}
    </VStack>
  );
}

/* ---------- Version conflict ---------- */

export function ConflictDialog({ open, server, mine, onClose, onUseTheirs, onSaveMine, onCopyMine }: {
  open: boolean;
  server: Versioned;
  mine: { prompt: string; caption: string };
  onClose: () => void;
  onUseTheirs: () => void;
  onSaveMine: () => void;
  onCopyMine: () => void;
}): ReactElement {
  const t = useT();
  const theirs = { prompt: server.creative.current_prompt, caption: server.creative.caption ?? '' };
  const version = server.creative.version;
  const rows = (['prompt', 'caption'] as const).filter((k) => theirs[k] !== mine[k]);
  return (
    <Modal open={open} onClose={onClose} size="xl" icon="warn" title={t('Someone saved a newer version')}
      footer={(
        <>
          <Button variant="ghost" icon="copy" onClick={onCopyMine}>{t('Copy my text')}</Button>
          <StackItem size="fill">{null}</StackItem>
          <Button variant="secondary" onClick={onUseTheirs}>{t('Use their version')}</Button>
          <Button variant="primary" onClick={onSaveMine}>{t('Save mine as version {n}', { n: version + 1 })}</Button>
        </>
      )}>
      <VStack gap={4}>
        <Text type="body" wordBreak="break-word">{t('Version {n} was saved while you were editing. Nothing has been overwritten. Choose which text to keep.', { n: version })}</Text>
        {rows.length === 0 && <Text type="body" color="secondary">{t('The brief and caption are the same in both versions.')}</Text>}
        {rows.map((k) => (
          <VStack key={k} gap={2}>
            <Text type="body" weight="semibold">{t(k === 'prompt' ? 'Brief' : 'Caption')}</Text>
            <Grid columns={{ minWidth: 240 }} gap={3}>
              <Compare title={t('Their version {n}', { n: version })} text={theirs[k]} />
              <Compare title={t('Your text')} text={mine[k]} mine />
            </Grid>
          </VStack>
        ))}
      </VStack>
    </Modal>
  );
}

function Compare({ title, text, mine }: { title: string; text: string; mine?: boolean }) {
  const t = useT();
  return (
    <AxCard padding={4} variant={mine ? 'blue' : 'default'}>
      <VStack gap={1}>
        <Text type="supporting" color="secondary">{title}</Text>
        <Text type="body" wordBreak="break-word" color={text ? 'primary' : 'secondary'}>{text || t('Empty')}</Text>
      </VStack>
    </AxCard>
  );
}
