import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { DropdownMenu, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@/components/ui/Text';
import type { MarketingContext } from '@/api/session';
import { tourStepsFor, type TourStep } from '@/config/help';
import { titleFor } from '@/config/nav';
import { Button } from '@/components/ui/Button';
import { Icon, iconComponent } from '@/components/ui/Icon';
import { ProgressBar } from '@/components/ui/Misc';
import { useT } from '@/context/LanguageContext';

/** The item a step lights up: the first element with that data-tour name that is on screen. */
const find = (target: string) => [...document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`)].find((el) => el.getClientRects().length > 0);

/** Space around the lit item, between the item and the card, and kept free at the screen edge. */
const PAD = 6;
const GAP = 12;
const EDGE = 16;

interface Box { top: number; bottom: number; left: number; right: number }

/**
 * Where the lit box and the card go, so the card never covers the item.
 * The card tries below the item, then above, then to the right, then to the
 * left. When the item is bigger than the free room on every side (a tall
 * section, or a card on a phone), the lit box is shortened to the part that
 * is on screen and the card sits under it.
 */
export function placeCard(r: Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right'>, cw: number, ch: number, vw: number, vh: number): { spot: Box; at: { x: number; y: number } } {
  const spot: Box = {
    top: Math.max(r.top - PAD, 0),
    bottom: Math.min(r.bottom + PAD, vh),
    left: Math.max(r.left - PAD, 0),
    right: Math.min(r.right + PAD, vw),
  };
  const clamp = (v: number, max: number) => Math.min(Math.max(EDGE, v), max - EDGE);
  const alongX = clamp(spot.left, vw - cw);
  const alongY = clamp(spot.top, vh - ch);

  if (spot.bottom + GAP + ch <= vh - EDGE) return { spot, at: { x: alongX, y: spot.bottom + GAP } };
  if (spot.top - GAP - ch >= EDGE) return { spot, at: { x: alongX, y: spot.top - GAP - ch } };
  if (spot.right + GAP + cw <= vw - EDGE) return { spot, at: { x: spot.right + GAP, y: alongY } };
  if (spot.left - GAP - cw >= EDGE) return { spot, at: { x: spot.left - GAP - cw, y: alongY } };

  // No side has room: light up only the top part of the item and put the card under it.
  const y = vh - EDGE - ch;
  return { spot: { ...spot, bottom: Math.max(spot.top, y - GAP) }, at: { x: alongX, y } };
}

/** Where the help center lives: static pages shipped with the web build (public/help, built from docs/help-center). */
export const HELP_CENTER_PATH = '/help/index.html';

const HELP_MENU_WIDTH = 300;

/**
 * The Help menu in the top bar (15 Dec 2026; it was the Guide button). Two choices:
 * "Page guide" walks the person through the page they are on, one item at a time, with
 * the steps for their roles (config/help); it never starts by itself and remembers
 * nothing, and a page without a tour does not offer it. "Help center" opens the how-to
 * articles in a new tab, so the page they are working on stays as it is.
 */
export function HelpMenu({ roles }: { roles: MarketingContext['roles'] }): ReactElement {
  const t = useT();
  const { pathname } = useLocation();
  // The page the tour was opened on: moving to another page ends it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const steps = tourStepsFor(pathname, roles);
  // Back to the Help button when the tour ends, so the keyboard carries on from there.
  const close = () => { setOpenOn(null); find('guide')?.focus(); };
  // A full address, so the link leaves the app's router and the browser opens the static page.
  const helpCenter = new URL(HELP_CENTER_PATH, window.location.origin).href;

  return (
    <>
      <DropdownMenu menuWidth={HELP_MENU_WIDTH} alignment="end"
        button={{ label: t('Help'), children: t('Help'), variant: 'ghost', size: 'sm', icon: <Icon name="help" />, 'data-tour': 'guide' }}>
        {steps.length > 0 && (
          <DropdownMenuItem icon={iconComponent('cursor')} label={t('Page guide')} description={t('Walk through this page, one item at a time')}
            onClick={() => setOpenOn(pathname)} />
        )}
        <DropdownMenuItem icon={iconComponent('book')} label={t('Help center')} description={t('How-to articles and answers. Opens in a new tab')}
          href={helpCenter} target="_blank" />
      </DropdownMenu>
      {openOn === pathname && <PageTour steps={steps} page={t(titleFor(pathname) || 'Home')} onClose={close} />}
    </>
  );
}

/**
 * Dims the page, lights up the current step's item and shows a card next to
 * it with Back, Next and Done. The dimming and the card's place are the page
 * tour exception in src/index.css; everything inside the card is Astryx.
 */
function PageTour({ steps: all, page, onClose }: { steps: TourStep[]; page: string; onClose: () => void }) {
  const t = useT();
  // Only the steps whose item is on the page now: a list with nothing to fix has no "Fix an account" step.
  const [steps] = useState(() => all.filter((s) => find(s.target)));
  const [index, setIndex] = useState(0);
  const layer = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const step = steps[index];
  const last = index === steps.length - 1;

  useLayoutEffect(() => {
    const el = step && find(step.target);
    const c = card.current;
    if (!el || !c) return undefined;
    // An item too tall to show with the card is brought to the top of the screen, so its start is seen.
    const tall = el.getBoundingClientRect().height + PAD * 2 + GAP + c.offsetHeight + EDGE * 2 > window.innerHeight;
    el.scrollIntoView({ block: tall ? 'start' : 'center' });
    const place = () => {
      const box = layer.current;
      if (!box) return;
      const { spot, at } = placeCard(el.getBoundingClientRect(), c.offsetWidth, c.offsetHeight, window.innerWidth, window.innerHeight);
      box.style.setProperty('--tour-x', `${spot.left}px`);
      box.style.setProperty('--tour-y', `${spot.top}px`);
      box.style.setProperty('--tour-w', `${spot.right - spot.left}px`);
      box.style.setProperty('--tour-h', `${spot.bottom - spot.top}px`);
      box.style.setProperty('--tour-card-x', `${at.x}px`);
      box.style.setProperty('--tour-card-y', `${at.y}px`);
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [step]);

  // Keyboard and screen-reader users land on the main button of each step.
  useEffect(() => { main.current?.focus(); }, [index]);

  // Esc ends the tour.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  if (!step) return null;

  return createPortal(
    <div ref={layer} data-tour-layer="">
      <div data-tour-spotlight="" />
      <div ref={card} data-tour-card="" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <AxCard padding={5}>
          <VStack gap={3}>
            <HStack gap={2} hAlign="between" vAlign="start">
              <VStack gap={1}>
                <Text type="label" color="accent">{page}</Text>
                <Heading level={2} id={titleId}>{t(step.title)}</Heading>
              </VStack>
              <Button variant="ghost" size="sm" icon="x" iconOnly aria-label="Close the tour" onClick={onClose} />
            </HStack>
            <Text>{t(step.text)}</Text>
            <ProgressBar value={index + 1} max={steps.length} ariaLabel={t('Step {n} of {total}', { n: index + 1, total: steps.length })} />
            <HStack gap={2} hAlign="between" vAlign="center">
              <Text type="supporting" color="secondary" hasTabularNumbers>{t('{n} of {total}', { n: index + 1, total: steps.length })}</Text>
              <HStack gap={2}>
                {index > 0 && <Button variant="ghost" size="sm" icon="chev-left" onClick={() => setIndex(index - 1)}>Back</Button>}
                {last
                  ? <Button ref={main} variant="primary" size="sm" icon="check" onClick={onClose}>Done</Button>
                  : <Button ref={main} variant="primary" size="sm" endIcon="chev-right" onClick={() => setIndex(index + 1)}>Next</Button>}
              </HStack>
            </HStack>
          </VStack>
        </AxCard>
      </div>
    </div>,
    document.body,
  );
}
