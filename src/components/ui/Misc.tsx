import { Children, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type ReactElement, type RefObject } from 'react';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { Layout, LayoutContent, LayoutPanel } from '@astryxdesign/core/Layout';
import { Avatar as AxAvatar } from '@astryxdesign/core/Avatar';
import { Badge as AxBadge } from '@astryxdesign/core/Badge';
import { BreadcrumbItem, Breadcrumbs as AxBreadcrumbs } from '@astryxdesign/core/Breadcrumbs';
import { Center } from '@astryxdesign/core/Center';
import { EmptyState as AxEmptyState } from '@astryxdesign/core/EmptyState';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { List as AxList, ListItem as AxListItem } from '@astryxdesign/core/List';
import { Pagination } from '@astryxdesign/core/Pagination';
import { ProgressBar as AxProgressBar } from '@astryxdesign/core/ProgressBar';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Skeleton as AxSkeleton } from '@astryxdesign/core/Skeleton';
import { Spinner as AxSpinner } from '@astryxdesign/core/Spinner';
import { Tab as AxTab, TabList } from '@astryxdesign/core/TabList';
import { Heading, Text } from '@/components/ui/Text';
import { Icon, selectedIcon, type IconName } from './Icon';
import { InfoTip } from './InfoTip';
import { PageNotice } from './PageNotice';
import { trackScrollEdges } from './scrollFade';
import { listHref } from '@/lib/urlState';
import { PAGE_SIZES } from '@/lib/listState';
import { LIST_AREA, useFillPage } from '@/lib/useFillPage';
import { UI_LOCALE } from '@/lib/utils';
import { useT, useTr } from '@/context/LanguageContext';

/**
 * Shared page pieces. Each one is a thin composition of Astryx components,
 * laid out the way the Astryx page templates do it; there is no custom CSS.
 */

/* ---------- Tabs, segmented control ---------- */

export interface Tab<T extends string> {
  id: T;
  label: string;
  count?: number;
  attention?: boolean;
  icon?: IconName;
  regulatory?: boolean;
  disabledReason?: string;
}

/** Tabs that switch content on the page. A count shows as a Badge after the label. */
export function Tabs<T extends string>({ tabs, value, onChange, 'data-tour': tour }: { tabs: Tab<T>[]; value: T; onChange: (v: T) => void; pill?: boolean; className?: string; 'data-tour'?: string }): ReactElement {
  const t = useT();
  return (
    <TabList value={value} onChange={(v) => onChange(v as T)} role="tablist" hasDivider data-tour={tour}>
      {tabs.map((tab) => (
        <AxTab key={tab.id} value={tab.id} label={t(tab.label)}
          icon={tab.icon ? <Icon name={tab.icon} /> : undefined} selectedIcon={tab.icon ? selectedIcon(tab.icon) : undefined}
          endContent={tab.count !== undefined ? <AxBadge variant={tab.attention ? 'blue' : 'neutral'} label={tab.count} /> : undefined} />
      ))}
    </TabList>
  );
}

/** Segmented control for a view switch. The chosen option shows its icon filled, in the brand blue (14 Dec 2026). */
/** `compact`: icons only, each named for screen readers (a half-width card whose heading row is full, 15 Dec 2026). */
export function Seg<T extends string>({ options, value, onChange, label = 'View', 'data-tour': tour, compact }: { options: { id: T; label: string; icon?: IconName }[]; value: T; onChange: (v: T) => void; className?: string; label?: string; 'data-tour'?: string; compact?: boolean }): ReactElement {
  const t = useT();
  return (
    <SegmentedControl label={t(label)} value={value} onChange={(v) => onChange(v as T)} data-tour={tour} size={compact ? 'sm' : undefined}>
      {options.map((o) => <SegmentedControlItem key={o.id} value={o.id} label={t(o.label)} isLabelHidden={!!compact && !!o.icon} icon={o.icon ? (o.id === value ? selectedIcon(o.icon) : <Icon name={o.icon} />) : undefined} />)}
    </SegmentedControl>
  );
}

/* ---------- Breadcrumbs, pager ---------- */

export function Breadcrumbs({ items, badge }: { items: { label: ReactNode; to?: string; mono?: boolean }[]; badge?: ReactNode; className?: string }): ReactElement {
  const tr = useTr();
  return (
    <HStack gap={2} vAlign="center">
      <AxBreadcrumbs variant="supporting">
        {items.map((it, i) => (
          // A step back to a list returns to it as the person left it (tab and filters), not to its default.
          <BreadcrumbItem key={i} href={i < items.length - 1 && it.to ? listHref(it.to) : undefined} isCurrent={i === items.length - 1}>{tr(it.label)}</BreadcrumbItem>
        ))}
      </AxBreadcrumbs>
      {badge}
    </HStack>
  );
}

/**
 * The foot of every long list: which rows are shown out of how many, the page
 * numbers, and how many rows a page holds. On a phone the page numbers become
 * "Page 2 of 64" so the row fits. Nothing shows for an empty list.
 */
export function ListPager({ page, pageSize, total, shown, hasMore, sizes = PAGE_SIZES, what, onPage, onPageSize }: {
  page: number; pageSize: number;
  /** How many rows match in all. Left out for a list the API pages with a cursor: then `shown` and `hasMore` say where it is. */
  total?: number;
  /** Rows on this page, for a list without a total. */
  shown?: number;
  /** Another page follows, for a list without a total. */
  hasMore?: boolean;
  /** The page sizes to offer. */
  sizes?: readonly number[];
  /** The rows, in the plural: "drafts", "posts". */
  what: string;
  onPage: (page: number) => void; onPageSize: (size: number) => void;
}): ReactElement | null {
  const t = useT();
  const narrow = useMediaQuery('(max-width: 640px)');
  // Astryx reports a new page size and then, in the same click, page 1. Both write the address from
  // the same starting point, so page 1 used to overwrite the new size (it stayed at 20). Every
  // caller's onPageSize already goes back to page 1, so the page 1 that follows a size change is dropped.
  const sizing = useRef(false);
  const changeSize = (n: number) => { sizing.current = true; onPageSize(n); queueMicrotask(() => { sizing.current = false; }); };
  const changePage = (p: number) => { if (!sizing.current) onPage(p); };
  const counted = total !== undefined;
  if (counted ? total === 0 : !shown && page === 1) return null;
  const first = (page - 1) * pageSize + 1;
  const last = counted ? Math.min(page * pageSize, total) : first + (shown ?? 0) - 1;
  const n = (v: number) => v.toLocaleString(UI_LOCALE);
  // With a single page there is nothing to number (client review, 16 Dec 2026).
  const single = counted ? total <= pageSize : page === 1 && !hasMore;
  const rows = t(what);
  return (
    <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap" data-tour="list-pager">
      <Text type="supporting" color="secondary" hasTabularNumbers>
        {counted
        ? t('Showing {from}–{to} of {total} {what}', { from: n(first), to: n(last), total: n(total), what: rows })
        // Next is greyed out on the last page; the words say why (14 Dec 2026).
        : `${t('Showing {from}–{to} {what}', { from: n(first), to: n(last), what: rows })}${single ? '' : ` · ${t('page {page}', { page: n(page) })}${hasMore ? '' : ` · ${t('last page')}`}`}`}
      </Text>
      {counted
        ? <Pagination page={page} onChange={changePage} totalItems={total} pageSize={pageSize}
            pageSizeOptions={[...sizes]} onPageSizeChange={changeSize}
            variant={single ? 'none' : narrow ? 'compact' : 'pages'} label={t('Pages of {what}', { what: rows })} />
        // Without a total the API can only step: back, or on to the next page.
        : <Pagination page={page} onChange={changePage} hasMore={!!hasMore} pageSize={pageSize}
            pageSizeOptions={[...sizes]} onPageSizeChange={changeSize}
            variant="none" label={t('Pages of {what}', { what: rows })} />}
    </HStack>
  );
}

/**
 * A list and its page control. With few rows the area reaches down to the footer, so the control
 * sits just above it; with more rows than fit, the control follows the last row (client review,
 * 16 Dec 2026). Without a page control (an empty list) the area takes only the room it needs; the
 * `EmptyState` in it fills the page by itself.
 */
export function ListArea({ children, pager, minHeight }: {
  children: ReactNode;
  /** The `ListPager`; null when there is nothing to page. */
  pager: ReactNode;
  /** A fixed height instead, for a list inside a dialog or a step of a form. */
  minHeight?: number;
}): ReactElement {
  const ref = useRef<HTMLElement>(null);
  const fill = useFillPage(ref, !!pager && minHeight === undefined);
  return (
    <VStack ref={ref} {...{ [LIST_AREA]: '' }} gap={4} vAlign="between" minHeight={pager ? minHeight ?? fill : undefined}>
      {/* An Astryx table stretches over the card's padding when it is the first or last child, which put it
          under the page control and against the filters. The empty spans keep it in its own place. */}
      <StackItem><span hidden />{children}<span hidden /></StackItem>
      {pager}
    </VStack>
  );
}

/* ---------- Empty state, loading ---------- */

/** The least room an empty state takes, so its card never shrinks to one line. */
const EMPTY_MIN = 200;

/**
 * Says what happened and what to do next, in the middle of its card both ways, with an icon that
 * moves gently (client review, 16 Dec 2026). A list emptied by its filters passes a "Clear filters"
 * action; a list that simply has no data yet has no button.
 */
export function EmptyState({ icon = 'info', title, description, action, kind = 'first', ring, 'data-tour': tour }: {
  icon?: IconName; title: string; description?: ReactNode; action?: ReactNode; kind?: 'first' | 'none' | 'locked'; className?: string; 'data-tour'?: string;
  /** The icon rings once when it shows, like a bell (index.css [data-ring]; still with reduced motion). */
  ring?: boolean;
}): ReactElement {
  // As the last thing on a page it reaches down to the footer, like a list does (useFillPage).
  const ref = useRef<HTMLElement>(null);
  const fill = useFillPage(ref, true);
  const tr = useTr();
  const text = typeof description === 'string';
  const rich = !!description && !text;
  return (
    <StackItem ref={ref} {...{ [LIST_AREA]: '' }} size="fill">
    <Center height="100%" minHeight={Math.max(EMPTY_MIN, fill)}>
    <AxEmptyState
      data-tour={tour}
      title={tr(title)}
      description={text ? tr(description) : undefined}
      icon={ring
        ? <span data-ring=""><Icon name={kind === 'locked' ? 'lock' : icon} size={24} color="secondary" /></span>
        : <span data-empty-icon=""><Icon name={kind === 'locked' ? 'lock' : icon} size={24} color="secondary" /></span>}
      actions={rich || action ? (
        <VStack gap={3} hAlign="center">
          {rich && <Text type="body" color="secondary" justify="center">{description}</Text>}
          {action}
        </VStack>
      ) : undefined}
    />
    </Center>
    </StackItem>
  );
}

export function Spinner({ size = 'md' }: { size?: 'sm' | 'md' | 'lg'; className?: string }): ReactElement {
  return <span data-loading=""><AxSpinner size={size} /></span>;
}

/** Whole-page load. Always says what is loading. */
export function PageLoader({ label = 'Loading' }: { label?: string }): ReactElement {
  const t = useT();
  return <span data-loading=""><Center minHeight={256}><AxSpinner size="lg" label={t(label)} /></Center></span>;
}

export function Skeleton({ style }: { className?: string; style?: React.CSSProperties }): ReactElement {
  return <span aria-hidden data-loading=""><AxSkeleton height={style?.height ?? 14} width={style?.width ?? '100%'} /></span>;
}

/** Skeleton rows standing in for a list while it loads. */
export function SkeletonRows({ rows = 3 }: { rows?: number; className?: string }): ReactElement {
  return (
    <div aria-hidden data-loading="">
      <VStack gap={3}>
        {Array.from({ length: rows }).map((_, i) => <AxSkeleton key={i} index={i} height={14} width={`${[60, 100, 80, 90, 70][i % 5]}%`} />)}
      </VStack>
    </div>
  );
}

/* ---------- Alert ---------- */

export type Tone = 'info' | 'done' | 'waiting' | 'blocked' | 'regulatory';

/**
 * A message about the page: since 14 Dec 2026 a toast (PageNotice), never a box in the page,
 * for every role. The title is the bold line, `children` the line under it, `action` the button.
 * `data-tour` marks the toast itself, so a page guide or a browser test can still find it.
 */
export function Alert({ tone = 'info', title, children, action, 'data-tour': tour }: { tone?: Tone; icon?: IconName; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string; 'data-tour'?: string }): ReactElement | null {
  const t = tone === 'regulatory' ? 'info' : tone;
  return title
    ? <PageNotice tone={t} title={title} text={children} action={action} tour={tour} />
    : <PageNotice tone={t} title={children} action={action} tour={tour} />;
}

/* ---------- Progress ---------- */

export function ProgressBar({ value, max = 100, tone, label, valueLabel, ariaLabel }: {
  value: number; max?: number; tone?: 'brand' | 'done' | 'waiting' | 'blocked' | 'regulatory' | 'neutral'; label?: ReactNode; valueLabel?: ReactNode; lg?: boolean; className?: string;
  ariaLabel?: string;
}): ReactElement {
  const tr = useTr();
  const variant = ({ brand: 'accent', regulatory: 'accent', done: 'success', waiting: 'warning', blocked: 'error', neutral: 'neutral' } as const)[tone ?? 'brand'];
  return (
    <VStack gap={2}>
      {(label || valueLabel) && (
        <HStack hAlign="between" vAlign="center" gap={3}>
          <Text type="supporting">{tr(label)}</Text>
          <Text type="supporting" color="secondary" hasTabularNumbers>{tr(valueLabel)}</Text>
        </HStack>
      )}
      <AxProgressBar label={tr(ariaLabel ?? (typeof label === 'string' ? label : 'Progress'))} isLabelHidden value={value} max={max} variant={variant} />
    </VStack>
  );
}

/* ---------- Avatar ---------- */

export function Avatar({ initials, name, size = 'md', title }: {
  id?: string; initials: string; name?: string; size?: 'sm' | 'md' | 'lg' | 'xl'; square?: boolean; status?: 'online' | 'away'; tone?: 1 | 2 | 3 | 4 | 'muted'; className?: string; title?: string;
}): ReactElement {
  const tr = useTr();
  return <AxAvatar name={name ?? tr(title) ?? initials} size={size} tooltip={tr(title) ?? false} />;
}

/* ---------- List ---------- */

/** A list of rows with dividers (Astryx List). Rows that navigate end in a chevron. */
export function List({ children }: { children: ReactNode; className?: string; label?: string }): ReactElement {
  return <AxList hasDividers>{children}</AxList>;
}

/** A list row. Use `href` for navigation (a real link: new tab, copy link) and `onClick` only for actions. */
export function ListItem({ lead, title, sub, right, onClick, href, chevron, selected }: {
  lead?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode; onClick?: () => void; href?: string; chevron?: boolean; className?: string; selected?: boolean;
}): ReactElement {
  const tr = useTr();
  return (
    <AxListItem
      label={tr(title)}
      description={tr(sub)}
      startContent={lead}
      endContent={right || chevron ? <HStack gap={2} vAlign="center">{right}{chevron && <Icon name="chev-right" color="secondary" />}</HStack> : undefined}
      onClick={onClick}
      href={href}
      isSelected={selected}
    />
  );
}

/* ---------- Page header ---------- */

/** Breadcrumbs above the page title, one sentence under it, actions at the end. */
export function PageHeader({ crumbs, title, description, status, actions, badge, info }: {
  crumbs?: { label: ReactNode; to?: string; mono?: boolean }[]; title: ReactNode; description?: ReactNode; actions?: ReactNode; badge?: ReactNode; className?: string;
  info?: string;
  /** A line of its own under the title, for a result or a running state (an icon, a word, a note). */
  status?: ReactNode;
}): ReactElement {
  const t = useT();
  const tr = useTr();
  return (
    <VStack gap={2}>
      {crumbs && <Breadcrumbs items={crumbs} />}
      <HStack gap={3} vAlign="center" wrap="wrap">
        <StackItem size="fill">
          <VStack gap={1}>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <Heading level={1}>{tr(title)}</Heading>
              {info && <InfoTip text={info} label={typeof title === 'string' ? t('About {title}', { title: t(title) }) : undefined} />}
              {badge}
            </HStack>
            {description && <Text type="body" color="secondary">{tr(description)}</Text>}
            {status}
          </VStack>
        </StackItem>
        {actions && <HStack gap={2} vAlign="center" wrap="wrap">{actions}</HStack>}
      </HStack>
    </VStack>
  );
}

/* ---------- Two-column page body ---------- */

/**
 * Main column (two thirds) and a side column (one third) on wide screens,
 * stacked on narrow ones. The first child is the main column, the second the
 * side column; anything after (dialogs) renders as is.
 */
export function TwoColumn({ children, scrollSeparately = true, mainLabel, sideLabel, mainScrollbar = false }: {
  children: ReactNode;
  /**
   * Wide screens only: the two columns scroll on their own (Astryx Layout with
   * LayoutContent and an end LayoutPanel), sized to the space left on screen.
   * The side column stays put while the main one scrolls, and gets its own
   * scroll only when its content is taller than the screen.
   */
  scrollSeparately?: boolean;
  /** Names of the two scroll regions for screen readers. */
  mainLabel?: string;
  sideLabel?: string;
  /** A thin scrollbar on the main column, in the gap before the side column (Create post). */
  mainScrollbar?: boolean;
}): ReactElement {
  const narrow = useMediaQuery('(max-width: 1100px)');
  const tr = useTr();
  const [main, side, ...rest] = Children.toArray(children);
  const split = scrollSeparately && !narrow;
  const { ref, height } = useFillHeight(split);
  useColumnFades(ref, split);
  // data-plain-scroll: no visible scrollbar boxes; data-thin-scroll: a slim one (both in src/index.css).
  const mainBar = mainScrollbar ? { 'data-thin-scroll': '' } : { 'data-plain-scroll': '' };
  if (split) {
    return (
      <>
        <VStack ref={ref} height={height ?? undefined}>
          <Layout height="fill" padding={0}
            // data-scroll-fade: the column fades at an edge while there is more to scroll that way.
            // tabIndex 0: each column scrolls on its own, so keyboard users can focus it and scroll
            // with the arrow keys even when it holds no button or link (axe scrollable-region-focusable).
            content={<LayoutContent padding={0} label={tr(mainLabel)} {...mainBar} data-scroll-fade="" data-column="main" tabIndex={0}>{main}</LayoutContent>}
            end={<LayoutPanel width={424} padding={0} label={tr(sideLabel)} data-plain-scroll="" data-scroll-fade="" data-column="side" tabIndex={0}><VStack paddingInlineStart={6}>{side}</VStack></LayoutPanel>} />
        </VStack>
        {rest}
      </>
    );
  }
  return (
    <>
      {narrow
        ? <VStack gap={6}>{main}{side}</VStack>
        : (
          <HStack gap={6} vAlign="start">
            <StackItem size="fill">{main}</StackItem>
            {/* A static item keeps the side column at its width; a wide table in the main column cannot squeeze it. */}
            <StackItem><VStack width={400}>{side}</VStack></StackItem>
          </HStack>
        )}
      {rest}
    </>
  );
}

/** The two columns of a split TwoColumn fade at an edge while there is more to scroll that way. */
function useColumnFades(wrapper: RefObject<HTMLElement | null>, on: boolean): void {
  useEffect(() => {
    const box = wrapper.current;
    if (!on || !box) return;
    const stops = Array.from(box.querySelectorAll<HTMLElement>('[data-column]'), trackScrollEdges);
    return () => stops.forEach((stop) => stop());
  }, [wrapper, on]);
}

/** Space under the page content's bottom padding (the page stack's padding step 6). */
const PAGE_BOTTOM_GAP = 24;
/** Never squeeze the two columns below this, even on a very short window. */
const MIN_SPLIT_HEIGHT = 360;

/** The nearest ancestor that scrolls vertically: the app's content area. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const y = getComputedStyle(p).overflowY;
    if (y === 'auto' || y === 'scroll') return p;
  }
  return null;
}

/**
 * The height from the top of the element to the bottom of the app's content
 * area, so a fill Layout placed there ends exactly at the screen's usable
 * bottom. Measured by a ResizeObserver (its first callback runs right after
 * observe), and again whenever the window or the content area changes size.
 */
function useFillHeight(on: boolean): { ref: RefObject<HTMLElement | null>; height: number | null } {
  const ref = useRef<HTMLElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    const area = scrollParent(el);
    const measure = (): void => {
      const bottom = area ? area.getBoundingClientRect().bottom : window.innerHeight;
      // Where the element would start with the content area scrolled to the top.
      const top = el.getBoundingClientRect().top + (area?.scrollTop ?? 0);
      setHeight(Math.max(MIN_SPLIT_HEIGHT, Math.floor(bottom - top - PAGE_BOTTOM_GAP)));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(area ?? document.documentElement);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [on]);
  return { ref, height: on ? height : null };
}
