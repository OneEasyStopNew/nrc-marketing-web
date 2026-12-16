import { useId, type ReactElement, type ReactNode } from 'react';

/**
 * The coloured picture at the right of a number card (client review, 16 Dec 2026: option 2H, a white
 * card where only the picture has colour). One picture and one colour per kind of number, the same on
 * every page. It is decoration: the label and the number say everything. Placed by `data-stat-art` in
 * src/index.css.
 */
export type StatArtName = 'people' | 'draft' | 'review' | 'calendar' | 'failed' | 'check' | 'clock' | 'money' | 'book' | 'picture';

const COLOR: Record<StatArtName, string> = {
  people: '#6f95f5', draft: '#e79a63', review: '#52bdb2', calendar: '#8b86f0', failed: '#ea7d90',
  check: '#5fb98a', clock: '#e3b04b', money: '#52bdb2', book: '#8b86f0', picture: '#6f95f5',
};
const MARK = { stroke: '#fff', strokeOpacity: 0.85, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const DRAW: Record<StatArtName, (fill: string) => ReactNode> = {
  people: (f) => (
    <>
      <circle cx="86" cy="36" r="15" fill="currentColor" opacity=".35" /><path d="M60 92c0-20 10-32 26-32s27 12 27 32z" fill="currentColor" opacity=".3" />
      <circle cx="50" cy="40" r="20" fill={f} /><path d="M14 100c0-24 15-36 36-36s36 12 36 36z" fill={f} />
    </>
  ),
  draft: (f) => (
    <>
      <rect x="42" y="10" width="62" height="80" rx="9" fill="currentColor" opacity=".3" transform="rotate(8 73 50)" /><rect x="24" y="16" width="62" height="80" rx="9" fill={f} />
      <path d="M36 36h38M36 50h38M36 64h22" strokeWidth="5" {...MARK} /><path d="M66 88l5-17 28-28 12 12-28 28z" fill="currentColor" /><path d="M66 88l5-17 12 12z" fill="#fff" fillOpacity=".7" />
    </>
  ),
  review: (f) => (
    <>
      <rect x="22" y="16" width="66" height="82" rx="10" fill={f} /><rect x="40" y="8" width="30" height="17" rx="7" fill="currentColor" />
      <path d="M36 44l5 5 9-10M36 66l5 5 9-10M60 46h16M60 68h9" strokeWidth="4.5" {...MARK} /><circle cx="88" cy="78" r="22" fill="currentColor" /><path d="M88 66v13l8 5" strokeWidth="4.5" {...MARK} />
    </>
  ),
  calendar: (f) => (
    <>
      <rect x="38" y="14" width="72" height="72" rx="11" fill="currentColor" opacity=".28" transform="rotate(7 74 50)" /><rect x="18" y="22" width="76" height="74" rx="11" fill={f} />
      <path d="M18 33a11 11 0 0 1 11-11h54a11 11 0 0 1 11 11v9H18z" fill="currentColor" /><path d="M36 14v14M76 14v14" stroke="currentColor" strokeWidth="7" strokeLinecap="round" />
      <path d="M35 58h1M55 58h1M75 58h1M35 78h1M55 78h1" strokeWidth="11" {...MARK} />
    </>
  ),
  failed: (f) => (
    <>
      <rect x="18" y="12" width="64" height="84" rx="10" fill={f} /><path d="M31 34h36M31 48h36M31 62h18" strokeWidth="5" {...MARK} />
      <path d="M80 46c3-5 8-5 11 0l22 39c3 5 0 10-6 10H64c-6 0-9-5-6-10z" fill="currentColor" /><path d="M85.500 61v14M85.500 84v.2" strokeWidth="6" {...MARK} />
    </>
  ),
  check: (f) => (
    <>
      <rect x="18" y="12" width="64" height="84" rx="10" fill={f} /><path d="M31 34h36M31 48h36M31 62h16" strokeWidth="5" {...MARK} />
      <circle cx="86" cy="74" r="25" fill="currentColor" /><path d="M75 75l8 8 15-17" strokeWidth="5.500" {...MARK} />
    </>
  ),
  clock: (f) => (
    <>
      <circle cx="84" cy="40" r="26" fill="currentColor" opacity=".28" /><circle cx="56" cy="58" r="40" fill={f} />
      <circle cx="56" cy="58" r="29" strokeWidth="4" {...MARK} /><path d="M56 41v18l12 8" strokeWidth="5.500" {...MARK} />
    </>
  ),
  money: (f) => (
    <>
      <rect x="28" y="16" width="82" height="50" rx="9" fill="currentColor" opacity=".3" transform="rotate(7 69 41)" /><rect x="12" y="30" width="88" height="54" rx="9" fill={f} />
      <circle cx="56" cy="57" r="14" strokeWidth="4.5" {...MARK} /><path d="M25 57h4M83 57h4" strokeWidth="5" {...MARK} />
      <ellipse cx="92" cy="90" rx="21" ry="8" fill="currentColor" /><ellipse cx="92" cy="80" rx="21" ry="8" fill="currentColor" stroke="#fff" strokeOpacity=".7" strokeWidth="2.5" />
    </>
  ),
  book: (f) => (
    <>
      <rect x="40" y="12" width="64" height="80" rx="8" fill="currentColor" opacity=".3" transform="rotate(7 72 52)" /><path d="M20 24a11 11 0 0 1 11-11h55v84H31a11 11 0 0 1-11-11z" fill={f} />
      <path d="M20 86a11 11 0 0 1 11-11h55v22H31a11 11 0 0 1-11-11z" fill="currentColor" /><path d="M38 32h32M38 46h22M36 86h42" strokeWidth="5" {...MARK} />
    </>
  ),
  picture: (f) => (
    <>
      <rect x="36" y="12" width="74" height="62" rx="9" fill="currentColor" opacity=".3" transform="rotate(7 73 43)" /><rect x="14" y="24" width="84" height="70" rx="10" fill={f} />
      <circle cx="74" cy="44" r="8" fill="#fff" fillOpacity=".85" /><path d="M14 84l24-26 18 18 14-12 28 24a10 10 0 0 1-10 6H24a10 10 0 0 1-10-10z" fill="currentColor" />
    </>
  ),
};

export function StatArt({ name }: { name: StatArtName }): ReactElement {
  const id = useId();
  return (
    <svg data-stat-art viewBox="0 0 120 104" color={COLOR[name]} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity=".95" /><stop offset="1" stopColor="currentColor" stopOpacity=".25" />
        </linearGradient>
      </defs>
      {DRAW[name](`url(#${id})`)}
    </svg>
  );
}
