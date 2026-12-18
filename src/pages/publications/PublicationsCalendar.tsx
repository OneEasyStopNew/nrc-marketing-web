import { postTitle } from '@/lib/postTitle';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactElement } from 'react';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Popover } from '@astryxdesign/core/Popover';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Heading, Text } from '@/components/ui/Text';
import { TextInput } from '@/components/ui/fields';
import { isApiError } from '@/api/errors';
import { isStaleChange, pinMatchesRow, POST_CHANGED, SocialChannel, workspaceApi, type PinnedPublication, type Publication } from '@/api/workspace';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { ListArea, ListPager } from '@/components/ui/Misc';
import { PLATFORM_NAME, PlatformLogo } from '@/components/ui/PlatformLogo';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/context/LanguageContext';
import { useNow } from '@/lib/useNow';
import { useCalendarPublications, usePublicationSearch, useRefreshPublications, useWorkspaceMutation } from '@/pages/shared/queries';
import { PublicationBadge, QueryState, publicationWord } from '@/pages/shared/ui';
import {
  dayChips, FIRST_HOUR, fmtTime, HOUR_PX, LAST_HOUR, longDay, minutesOf, monthCells, movedAt, periodTitle, sameMonth, shortTime,
  slotMinute, stepCursor, TONE_WORD, toneOf, VISIBLE_STATES, weekdayShort, weekColumns, weekDays, zoneLabel, type CalendarMode, type Tone,
} from './calendarGrid';

/**
 * The Calendar tab of Publications (3 Dec 2026, "Publications calendar · day panel" prototype):
 * a month or a week with the posts inside the days, and the chosen day's posts on the right.
 * A scheduled post can be dragged to another day (or time, in the week). The grid is styled by the
 * tenth exception in index.css (pc-*), since Astryx has no calendar that holds content in its days;
 * buttons, pop-ups, badges and inputs are Astryx. Times are each post's own wall time and zone.
 */

const DAY_PAGE = 20;

/** The browser's local day and minute, for "today", the past and the line that shows the time now. */
const localDay = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const localMinute = (ms: number) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const titleOf = (p: Publication) => p.study_title;
const postOf = (p: Publication) => `${postTitle({ caption: p.caption }, 40)} v${p.creative_version}`;

/** The networks a post goes to, each once, in the order of its accounts. */
const netsOf = (p: Publication): SocialChannel[] => [...new Set(p.channels.map((c) => c.channel))];
const netWords = (p: Publication): string => netsOf(p).map((c) => PLATFORM_NAME[c]).join(', ');

/**
 * The logos of the networks a post goes to, leading its chip or block, so a day shows at a glance
 * where its posts go (Praneeth, 15 Dec 2026). At most three, then "+n"; the names are in the
 * post's own label for screen readers.
 */
function NetLogos({ pub }: { pub: Publication }): ReactElement {
  const nets = netsOf(pub);
  return (
    <span className="pc-logos" aria-hidden="true">
      {nets.slice(0, 3).map((c) => <span key={c} className="pc-logo"><PlatformLogo platform={c} size={16} decorative /></span>)}
      {nets.length > 3 && <span className="pc-logo-more">+{nets.length - 3}</span>}
    </span>
  );
}

export interface PublicationsCalendarProps {
  search: string;
  setSearch: (v: string) => void;
  /** The search after typing settles. */
  settled: string;
  canManage: boolean;
  onOpen: (p: Publication) => void;
  onReschedule: (p: Publication) => void;
  onCancel: (p: Publication) => void;
  /** Opens Schedule a post with this wall time ("2026-12-08T09:30") filled in. */
  onSchedule: (at: string) => void;
}

export function PublicationsCalendar({ search, setSearch, settled, canManage, onOpen, onReschedule, onCancel, onSchedule }: PublicationsCalendarProps): ReactElement {
  const t = useT();
  const now = useNow();
  const today = localDay(now);
  const nowMin = localMinute(now);
  const { toast } = useToast();
  const [mode, setMode] = useState<CalendarMode>('month');
  const [cursor, setCursor] = useState(today);
  const [selected, setSelected] = useState(today);
  const [dayPage, setDayPage] = useState(1);
  const [off, setOff] = useState<SocialChannel[]>([]);
  const [detail, setDetail] = useState<Publication | null>(null);
  const anchor = useRef<HTMLElement>(null as unknown as HTMLElement);
  const [dragId, setDragIdState] = useState<string | null>(null);
  // Read by the drop handlers, which can run before React shows the drag start.
  const dragging = useRef<string | null>(null);
  const setDragId = (id: string | null) => { dragging.current = id; setDragIdState(id); };
  // The version of the dragged post, read when the drag starts: the drop moves that version, never a newer one.
  const pinned = useRef<{ id: string; read: Promise<PinnedPublication> } | null>(null);
  const refresh = useRefreshPublications();
  const [dropDay, setDropDay] = useState<string | null>(null);

  const days = mode === 'month' ? monthCells(cursor) : mode === 'day' ? [cursor] : weekDays(cursor);
  const on = SocialChannel.options.filter((c) => !off.includes(c));
  const q = settled.trim();
  const common = { ...(q ? { q } : {}), ...(off.length ? { channel: on } : {}), state: VISIBLE_STATES, sort: 'publish_at' as const, direction: 'asc' as const };
  const range = useCalendarPublications({ ...common, publish_from: days[0], publish_to: days[days.length - 1] });
  const dayQuery = usePublicationSearch({ ...common, publish_from: selected, publish_to: selected, page: dayPage, page_size: DAY_PAGE }, on.length > 0);
  const move = useWorkspaceMutation((id: string, version: number, at: string, tz: string) => workspaceApi.reschedule(id, version, at, tz), ['publications']);

  const none = on.length === 0;
  const counts = none ? {} : range.data?.by_day ?? {};
  const byDay = useMemo(() => {
    const m = new Map<string, Publication[]>();
    if (none) return m;
    for (const p of range.data?.items ?? []) {
      if (!p.publish_at || !toneOf(p.state)) continue;
      const d = p.publish_at.slice(0, 10);
      m.set(d, [...(m.get(d) ?? []), p]);
    }
    return m;
  }, [range.data, none]);
  const all = useMemo(() => [...byDay.values()].flat(), [byDay]);

  /** A network mark: from All it shows that one alone; after that each click adds or takes out one. None left means All again. */
  const pickNetwork = (c: SocialChannel) => {
    const shown = off.length === 0 ? [] : SocialChannel.options.filter((x) => !off.includes(x));
    const next = shown.includes(c) ? shown.filter((x) => x !== c) : [...shown, c];
    setOff(next.length === 0 || next.length === SocialChannel.options.length ? [] : SocialChannel.options.filter((x) => !next.includes(x)));
  };
  const select = (d: string) => { setSelected(d); setDayPage(1); };
  const goTo = (d: string) => { setCursor(d); select(d); };
  const past = (d: string) => d < today;
  const canAdd = (d: string) => canManage && !past(d);
  const add = (d: string, min?: number) => {
    if (!canAdd(d)) return;
    const at = min ?? (d === today ? Math.max(17 * 60, Math.ceil((nowMin + 60) / 30) * 30) : 9 * 60 + 30);
    onSchedule(`${d}T${hhmm(Math.min(at, 23 * 60 + 30))}`);
  };
  const openDetail = (p: Publication, el: HTMLElement) => { anchor.current = el; setDetail(p); };

  /** Moves a dragged post to a day (and a time, in the week), with an Undo in the toast. */
  const drop = async (day: string, min?: number) => {
    const pub = all.find((p) => p.publication_id === dragging.current);
    setDragId(null);
    setDropDay(null);
    if (!pub?.publish_at || past(day)) return;
    const from = pub.publish_at.slice(0, 16);
    const at = movedAt(pub.publish_at, day, min);
    if (at === from) return;
    if (day === today && minutesOf(at) <= nowMin) { toast('Choose a time in the future', 'waiting'); return; }
    // Someone moved it after this person saw it here: say so and reload, and send nothing.
    const stale = () => { refresh(); toast(POST_CHANGED, 'blocked'); };
    try {
      const pin = pinned.current?.id === pub.publication_id ? await pinned.current.read : await workspaceApi.pinPublication(pub.publication_id);
      if (!pinMatchesRow(pub, pin)) { stale(); return; }
      const moved = await move.mutateAsync([pub.publication_id, pin.version, at, pub.timezone]);
      select(day);
      // Undo moves the version this move made, so a change by someone else since is refused too.
      toast(t('Moved to {day}, {time}', { day: longDay(day, t), time: fmtTime(minutesOf(at), t) }), 'done', (
        <Button size="sm" variant="ghost" onClick={() => void move.mutateAsync([pub.publication_id, moved.version, from, pub.timezone])
          .then(() => toast('Move undone', 'done'), (e) => { if (isStaleChange(e)) refresh(); toast(isApiError(e) ? e.message : 'The move could not be undone', 'blocked'); })}>Undo</Button>
      ));
    } catch (e) {
      if (isStaleChange(e)) { stale(); return; }
      toast(isApiError(e) ? e.message : 'The post could not be moved', 'blocked');
    }
  };
  const dropTarget = (day: string, timeOf?: (e: DragEvent<HTMLElement>) => number) => ({
    onDragOver: (e: DragEvent<HTMLElement>) => { if (!dragging.current || past(day)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDropDay(day); },
    onDragLeave: () => setDropDay((d) => (d === day ? null : d)),
    onDrop: (e: DragEvent<HTMLElement>) => { e.preventDefault(); void drop(day, timeOf?.(e)); },
  });
  const dragSource = (p: Publication) => (canManage && p.state === 'SCHEDULED'
    ? {
        draggable: true,
        onDragStart: (e: DragEvent<HTMLElement>) => {
          setDetail(null);
          setDragId(p.publication_id);
          const read = workspaceApi.pinPublication(p.publication_id);
          void read.catch(() => undefined); // a failed read is reported at the drop
          pinned.current = { id: p.publication_id, read };
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', p.publication_id);
        },
        onDragEnd: () => { setDragId(null); setDropDay(null); },
      }
    : {});

  const chip = (p: Publication) => {
    const min = minutesOf(p.publish_at!);
    return (
      <button key={p.publication_id} type="button" className="pc-chip" data-tone={toneOf(p.state)} data-dragging={dragId === p.publication_id || undefined}
        title={`${netWords(p)} · ${fmtTime(min, t)} · ${titleOf(p)} · ${t(publicationWord(p.state))}`}
        aria-label={`${netWords(p)}, ${fmtTime(min, t)} ${zoneLabel(p.timezone, p.publish_at!.slice(0, 10))}, ${titleOf(p)}, ${postOf(p)}, ${t(publicationWord(p.state))}`}
        onClick={(e) => { e.stopPropagation(); openDetail(p, e.currentTarget); }} {...dragSource(p)}>
        {/* The network's logo leads each post, so a day shows at a glance where its posts go (Praneeth, 15 Dec 2026). */}
        <NetLogos pub={p} />
        <span className="pc-chip-time">{shortTime(min)}</span>
        <span className="pc-chip-name">{titleOf(p)}</span>
      </button>
    );
  };

  return (
    <VStack gap={4}>
      <HStack gap={2} vAlign="end" wrap="wrap" data-tour="calendar-toolbar">
        <Button variant="secondary" onClick={() => goTo(today)}>Today</Button>
        <Button variant="ghost" iconOnly icon="chev-left" aria-label={t(mode === 'month' ? 'Previous month' : mode === 'week' ? 'Previous week' : 'Previous day')} onClick={() => setCursor(stepCursor(mode, cursor, -1))} />
        <Button variant="ghost" iconOnly icon="chev-right" aria-label={t(mode === 'month' ? 'Next month' : mode === 'week' ? 'Next week' : 'Next day')} onClick={() => setCursor(stepCursor(mode, cursor, 1))} />
        <span className="pc-period"><Heading level={2}>{periodTitle(mode, cursor, t)}</Heading></span>
        {/* The networks as round marks, "All" first (Praneeth, 15 Dec 2026): All shows every network; a mark shows that one, and more can be added. */}
        <div className="pc-nets" role="group" aria-label={t('Networks')} data-all={off.length === 0 || undefined}>
          <button type="button" className="pc-net" aria-pressed={off.length === 0} title={t('Show every network')} onClick={() => setOff([])}>{t('All')}</button>
          {SocialChannel.options.map((c) => (
            <button key={c} type="button" className="pc-net" aria-pressed={off.length > 0 && !off.includes(c)} aria-label={PLATFORM_NAME[c]} title={PLATFORM_NAME[c]}
              onClick={() => pickNetwork(c)}>
              <PlatformLogo platform={c} size={16} decorative />
            </button>
          ))}
        </div>
        <span className="pc-grow" />
        <VStack width={220} maxWidth="100%">
          <TextInput label="Search posts" labelTooltip="Type a post id, part of the caption, a study or an account to narrow the calendar." type="search" placeholder="Post, caption, study or account" value={search} onChange={setSearch} hasClear startIcon={<Icon name="search" />} />
        </VStack>
        <SegmentedControl label={t('View')} value={mode}
          onChange={(v) => { const m: CalendarMode = v === 'day' ? 'day' : v === 'week' ? 'week' : 'month'; setMode(m); if (m !== 'month') setCursor(selected); }}>
          <SegmentedControlItem value="day" label={t('Day')} />
          <SegmentedControlItem value="week" label={t('Week')} />
          <SegmentedControlItem value="month" label={t('Month')} />
        </SegmentedControl>
      </HStack>

      <div className="pc-root">
      <div className="pc-wrap">
        <section className="pc-cal" aria-label={periodTitle(mode, cursor, t)} aria-busy={range.isFetching || undefined}>
          {mode === 'month' ? (
            <>
              <div className="pc-dow" aria-hidden="true">{weekdayShort(t).map((d, i) => <div key={i}>{d}</div>)}</div>
              <div className="pc-month" role="list" aria-label={t('Days of {period}', { period: periodTitle('month', cursor, t) })}>
                {days.map((d, i) => {
                  const count = counts[d] ?? 0;
                  const { shown, more } = dayChips(count, byDay.get(d) ?? []);
                  return (
                    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- a mouse shortcut; the day's own buttons do the same by keyboard
                    <div key={d} role="listitem" className="pc-day" data-out={!sameMonth(d, cursor) || undefined} data-today={d === today || undefined}
                      data-selected={d === selected || undefined} data-past={past(d) || undefined} data-drop={dropDay === d || undefined}
                      data-last-row={i >= days.length - 7 || undefined}
                      onClick={() => { setDetail(null); select(d); }} onDoubleClick={() => add(d)} {...dropTarget(d)}>
                      <button type="button" className="pc-num" aria-pressed={d === selected} aria-label={t(count === 1 ? '{day}, {n} post' : '{day}, {n} posts', { day: longDay(d, t), n: count })}
                        onClick={(e) => { e.stopPropagation(); setDetail(null); select(d); }}>{Number(d.slice(8))}</button>
                      {canAdd(d) && (
                        <button type="button" className="pc-add" aria-label={t('Schedule a post on {day}', { day: longDay(d, t) })} onClick={(e) => { e.stopPropagation(); add(d); }}>
                          <Icon name="plus" size={16} />
                        </button>
                      )}
                      {shown.map(chip)}
                      {/* Phones: the posts as coloured marks; tapping the day shows them on the right. */}
                      {shown.length > 0 && (
                        <span className="pc-dots" aria-hidden="true">
                          {shown.map((p) => <i key={p.publication_id} data-tone={toneOf(p.state)} />)}
                          {more > 0 && <b>+{more}</b>}
                        </span>
                      )}
                      {more > 0 && (
                        <button type="button" className="pc-more" onClick={(e) => { e.stopPropagation(); select(d); }}
                          aria-label={t('{n} more on {day}, shown on the right', { n: more, day: longDay(d, t) })}>{t('+{n} more', { n: more })}</button>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <WeekGrid days={days} today={today} nowMin={nowMin} selected={selected} byDay={byDay} dropDay={dropDay}
              dragSource={dragSource} dropTarget={dropTarget} past={past}
              onBlock={(p, el) => openDetail(p, el)}
              onSlot={(d, min) => { setDetail(null); select(d); if (past(d)) toast('Past days cannot get new posts', 'info'); else if (d === today && min <= nowMin) toast('Choose a time in the future', 'info'); else add(d, min); }} />
          )}
        </section>

        <aside className="pc-side" aria-label={t('Chosen day')}>
          <AxCard padding={4}>
            <VStack gap={3}>
              <HStack gap={2} vAlign="center" hAlign="between">
                <Heading level={3}>{longDay(selected, t)}</Heading>
                {selected === today && <Badge variant="brand">Today</Badge>}
              </HStack>
              <div role="status" aria-live="polite">
                <QueryState query={dayQuery} what="the posts of this day">
                  {(page) => (
                    <VStack gap={3}>
                      <Text type="supporting" color="secondary">
                        <span className="pc-mono">{none ? 0 : page.total}</span> {t(page.total === 1 && !none ? 'post' : 'posts')} · {t("times in each post's own zone")}
                      </Text>
                      {!none && page.items.length ? (
                        <ListArea pager={page.total > DAY_PAGE ? (
                          <ListPager page={page.page} pageSize={page.page_size} total={page.total} sizes={[DAY_PAGE]} what="posts"
                            onPage={setDayPage} onPageSize={() => setDayPage(1)} />
                        ) : null}>
                          <List hasDividers aria-label={t('Posts on {day}', { day: selected })}>
                            {page.items.map((p) => (
                              <ListItem key={p.publication_id} align="start"
                                onClick={(e) => openDetail(p, e.currentTarget as HTMLElement)}
                                startContent={<span className="pc-item-time">{p.publish_at ? `${fmtTime(minutesOf(p.publish_at), t)} ${zoneLabel(p.timezone, selected)}` : ''}</span>}
                                label={titleOf(p)}
                                description={(
                                  <VStack gap={1}>
                                    <span className="pc-mono">{postOf(p)}</span>
                                    <HStack gap={1} vAlign="center" wrap="wrap">
                                      {p.channels.map((c) => <PlatformLogo key={c.account_id} platform={c.channel} size={16} />)}
                                      <PublicationBadge value={p.state} />
                                    </HStack>
                                  </VStack>
                                )} />
                            ))}
                          </List>
                        </ListArea>
                      ) : (
                        <Text type="body" color="secondary">{t(past(selected) ? 'Nothing was published on this day.' : 'Nothing scheduled on this day.')}</Text>
                      )}
                    </VStack>
                  )}
                </QueryState>
              </div>
              {canAdd(selected) && <Button variant="secondary" block onClick={() => add(selected)}>Schedule a post on this day</Button>}
            </VStack>
          </AxCard>
          <div className="pc-keys" aria-label={t('Status colours')}>
            {(Object.keys(TONE_WORD) as Tone[]).map((tone) => <span key={tone} className="pc-key" data-tone={tone}><i aria-hidden="true" />{t(TONE_WORD[tone])}</span>)}
          </div>
        </aside>
      </div>
      </div>

      <Popover isOpen={!!detail} anchorRef={anchor} width={360} placement="end" label={detail ? `${titleOf(detail)}, ${postOf(detail)}` : t('Post')}
        onOpenChange={(o) => { if (!o) setDetail(null); }}
        content={detail ? (
          <PostDetails pub={detail} canManage={canManage}
            onOpen={() => { setDetail(null); onOpen(detail); }}
            onReschedule={() => { setDetail(null); onReschedule(detail); }}
            onCancel={() => { setDetail(null); onCancel(detail); }} />
        ) : null} />
    </VStack>
  );
}

/* ---------- Week ---------- */

interface WeekGridProps {
  days: string[];
  today: string;
  nowMin: number;
  selected: string;
  byDay: Map<string, Publication[]>;
  dropDay: string | null;
  past: (d: string) => boolean;
  dragSource: (p: Publication) => object;
  dropTarget: (day: string, timeOf?: (e: DragEvent<HTMLElement>) => number) => object;
  onBlock: (p: Publication, el: HTMLElement) => void;
  onSlot: (day: string, min: number) => void;
}

/** The week: 6 AM to 10 PM, 48px an hour; posts at their time, the same time side by side; a line at the time now. */
function WeekGrid({ days, today, nowMin, selected, byDay, dropDay, past, dragSource, dropTarget, onBlock, onSlot }: WeekGridProps): ReactElement {
  const t = useT();
  const weekdays = weekdayShort(t);
  const body = useRef<HTMLDivElement>(null);
  // Opens at about 8 AM, like the prototype.
  useEffect(() => { if (body.current) body.current.scrollTop = 86; }, []);
  const yIn = (e: { clientY: number; currentTarget: HTMLElement }) => e.clientY - e.currentTarget.getBoundingClientRect().top;
  const top = (min: number) => ((Math.min(Math.max(min, FIRST_HOUR * 60), LAST_HOUR * 60 - 30) - FIRST_HOUR * 60) / 60) * HOUR_PX;

  return (
    <div className="pc-week" style={{ '--pc-cols': days.length } as CSSProperties}>
      <div className="pc-whead">
        <div className="pc-tz">{t('Own zone')}</div>
        {days.map((d, i) => (
          <div key={d} className="pc-wd" data-today={d === today || undefined} data-selected={d === selected || undefined}>
            <span>{weekdays[days.length === 7 ? i : weekDays(d).indexOf(d)]}</span><b>{Number(d.slice(8))}</b>
          </div>
        ))}
      </div>
      <div className="pc-wbody" ref={body}>
        <div className="pc-hours" aria-hidden="true">
          {Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, i) => FIRST_HOUR + i).map((h) => (
            <div key={h}>{h === FIRST_HOUR ? '' : `${((h + 11) % 12) + 1} ${t(h < 12 ? 'AM' : 'PM')}`}</div>
          ))}
        </div>
        {days.map((d) => {
          const posts = byDay.get(d) ?? [];
          const cols = weekColumns(posts.map((p) => ({ id: p.publication_id, publish_at: p.publish_at! })));
          return (
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- a mouse shortcut; "Schedule a post" does the same by keyboard
            <div key={d} className="pc-wcol" role="group" aria-label={longDay(d, t)} data-past={past(d) || undefined} data-drop={dropDay === d || undefined}
              style={{ height: (LAST_HOUR - FIRST_HOUR) * HOUR_PX }}
              onClick={(e) => onSlot(d, slotMinute(yIn(e)))}
              {...dropTarget(d, (e) => slotMinute(yIn(e) - 20))}>
              {posts.map((p) => {
                const min = minutesOf(p.publish_at!);
                const c = cols.get(p.publication_id) ?? { index: 0, of: 1 };
                return (
                  <button key={p.publication_id} type="button" className="pc-block" data-tone={toneOf(p.state)}
                    title={`${netWords(p)} · ${fmtTime(min, t)} · ${titleOf(p)}`}
                    aria-label={`${netWords(p)}, ${fmtTime(min, t)} ${zoneLabel(p.timezone, d)}, ${titleOf(p)}, ${postOf(p)}, ${t(publicationWord(p.state))}`}
                    style={{ top: top(min) + 1, height: 44, left: `calc(${(c.index / c.of) * 100}% + 2px)`, width: `calc(${100 / c.of}% - 4px)` }}
                    onClick={(e) => { e.stopPropagation(); onBlock(p, e.currentTarget); }} {...dragSource(p)}>
                    <b><NetLogos pub={p} />{titleOf(p)}</b><span>{fmtTime(min, t)}</span>
                  </button>
                );
              })}
              {/* The hours of today that have already gone are dimmed: nothing can be scheduled there. */}
              {d === today && nowMin > FIRST_HOUR * 60 && <div className="pc-gone" style={{ height: top(Math.min(nowMin, LAST_HOUR * 60 - 30)) }} aria-hidden="true" />}
              {d === today && nowMin >= FIRST_HOUR * 60 && nowMin < LAST_HOUR * 60 && (
                <div className="pc-now" style={{ top: top(nowMin) }} aria-hidden="true" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Details pop-up ---------- */

function PostDetails({ pub, canManage, onOpen, onReschedule, onCancel }: { pub: Publication; canManage: boolean; onOpen: () => void; onReschedule: () => void; onCancel: () => void }): ReactElement {
  const t = useT();
  const day = pub.publish_at?.slice(0, 10) ?? '';
  const tone = toneOf(pub.state);
  return (
    <VStack gap={3}>
      <VStack gap={1} hAlign="start">
        <Heading level={3}>{titleOf(pub)}</Heading>
        <PublicationBadge value={pub.state} />
      </VStack>
      <HStack gap={2} vAlign="start">
        <Icon name="clock" color="secondary" />
        <Text type="body">
          {pub.publish_at ? <><strong>{longDay(day, t)} · {fmtTime(minutesOf(pub.publish_at), t)}</strong> {zoneLabel(pub.timezone, day)} ({pub.timezone})</> : t('As soon as possible')}
        </Text>
      </HStack>
      <HStack gap={2} vAlign="start">
        <Icon name="doc" color="secondary" />
        <span className="pc-mono">{postOf(pub)}</span>
      </HStack>
      <HStack gap={2} vAlign="start">
        <Icon name="globe" color="secondary" />
        <HStack gap={3} wrap="wrap">
          {pub.channels.map((c) => (
            <HStack key={c.account_id} gap={1} vAlign="center"><PlatformLogo platform={c.channel} size={16} decorative /><Text type="body">{c.account_name}</Text></HStack>
          ))}
        </HStack>
      </HStack>
      {pub.state_reason && (tone === 'failed' || tone === 'attention') && (
        <HStack gap={2} vAlign="start">
          <Icon name="alert-circle" color={tone === 'failed' ? 'error' : 'warning'} />
          <Text type="supporting">{pub.state_reason}</Text>
        </HStack>
      )}
      <span className="pc-acts">
        <HStack gap={2} wrap="wrap">
          <Button variant="secondary" size="sm" onClick={onOpen}>Open post</Button>
          {canManage && pub.state === 'SCHEDULED' && (
            <>
              <Button variant="secondary" size="sm" onClick={onReschedule}>Reschedule</Button>
              <Button variant="danger" size="sm" onClick={onCancel}>Cancel schedule</Button>
            </>
          )}
        </HStack>
      </span>
    </VStack>
  );
}
