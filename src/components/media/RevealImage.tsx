import { createContext, use, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Center } from '@astryxdesign/core/Center';
import { Text } from '@/components/ui/Text';
import { useT } from '@/context/LanguageContext';
import { translateImageAlt } from './imageAlt';
import { createRevealQueue, type RevealQueue } from './revealQueue';

const Queue = createContext<RevealQueue | null>(null);

/** Pictures inside one group appear in their `index` order (revealQueue.ts). A new `resetKey` (another page of the list) starts the order again. */
export function RevealGroup({ resetKey, children }: { resetKey: string; children: ReactNode }): ReactElement {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new key means a new list of pictures, so a new order
  const queue = useMemo(() => createRevealQueue(), [resetKey]);
  useEffect(() => () => queue.dispose(), [queue]);
  return <Queue value={queue}>{children}</Queue>;
}

type State = 'loading' | 'in' | 'done' | 'failed';

/**
 * A picture that is never an empty box (the "Blur + shimmer" loading, agreed 14 Dec 2026): its
 * place shows a soft moving shine until the file has arrived and is decoded, then the picture
 * sharpens in. A picture the browser already has is shown at once. Styles: [data-reveal] in
 * src/index.css. The API sends no tiny preview or main colour yet, so the place is a plain tint.
 */
export function RevealImage({ src, alt, index, eager = false }: { src: string; alt: string; index: number; eager?: boolean }): ReactElement {
  const t = useT();
  const queue = use(Queue);
  const img = useRef<HTMLImageElement>(null);
  const [state, setState] = useState<State>('loading');
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const arrived = (): void => {
    const el = img.current;
    if (!el) return;
    const show = (): void => { if (live.current) setState((s) => (s === 'loading' ? 'in' : s)); };
    const turn = (): void => { if (queue) queue.ready(index, show); else show(); };
    // Decoded first, so the animation never starts on a half-drawn picture.
    if (typeof el.decode === 'function') void el.decode().then(turn, turn); else turn();
  };
  const failed = (): void => { setState('failed'); queue?.skip(index); };

  // A picture the browser already has (cache, or it loaded before React attached): shown with no animation.
  useEffect(() => {
    const el = img.current;
    if (el?.complete && el.naturalWidth > 0) { setState('done'); queue?.skip(index); }
  }, [queue, index]);

  return (
    <span data-reveal={state}>
      <img ref={img} src={src} alt={translateImageAlt(t, alt)} loading={eager ? 'eager' : 'lazy'} decoding="async"
        onLoad={arrived} onError={failed} onAnimationEnd={() => setState((s) => (s === 'in' ? 'done' : s))} />
      {state === 'failed' && (
        <span data-reveal-note="">
          <Center axis="both" height="100%"><Text type="supporting" color="secondary">{t('Could not load')}</Text></Center>
        </span>
      )}
    </span>
  );
}

/**
 * A video's first picture, loaded with the same moving shine as an image (client review, 16 Dec 2026), so
 * a video is never a blank tile. Only the start of the file is read, and only once the tile is near
 * the screen, so a page of videos does not load them all. It never plays here.
 */
export function RevealVideo({ src, index }: { src: string; index: number }): ReactElement {
  const t = useT();
  const queue = use(Queue);
  const place = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  const [state, setState] = useState<State>('loading');
  // A video takes no turn in the order of the pictures: it would hold the ones after it.
  useEffect(() => { queue?.skip(index); }, [queue, index]);
  useEffect(() => {
    const el = place.current;
    if (near || !el) return;
    const watch = new IntersectionObserver((seen) => { if (seen.some((e) => e.isIntersecting)) setNear(true); }, { rootMargin: '300px' });
    watch.observe(el);
    return () => watch.disconnect();
  }, [near]);
  return (
    <span ref={place} data-reveal={state}>
      {/* #t=0.1: the picture a moment after the start, as some browsers draw nothing at 0. */}
      {near && (
        <video src={`${src}#t=0.1`} preload="metadata" muted playsInline tabIndex={-1} aria-hidden="true"
          onLoadedData={() => setState((s) => (s === 'loading' ? 'in' : s))} onError={() => setState('failed')}
          onAnimationEnd={() => setState((s) => (s === 'in' ? 'done' : s))} />
      )}
      {state === 'failed' && (
        <span data-reveal-note="">
          <Center axis="both" height="100%"><Text type="supporting" color="secondary">{t('Could not load')}</Text></Center>
        </span>
      )}
    </span>
  );
}
