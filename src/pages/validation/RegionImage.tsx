import type { ReactElement } from 'react';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import type { Finding } from '@/api/validations';
import { regionWords } from './parts';
import { useT } from '@/context/LanguageContext';

type Region = NonNullable<Finding['image_region']>;

/** One finding's area on the picture, numbered as in the list under the image. */
export interface RegionMark { n: number; ruleId: string; region: Region; estimated: boolean }

/** The findings that point to an area of the image, numbered 1, 2, 3 in their order. */
export function regionMarks(findings: Finding[]): RegionMark[] {
  return findings
    .filter((f) => f.image_region)
    .map((f, i) => ({ n: i + 1, ruleId: f.rule_id, region: f.image_region!, estimated: f.region_source === 'model_estimate' }));
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Two decimals at most, so attributes read cleanly (0.08 × 1080 = 86.4, not 86.40000000000001). */
const round = (v: number) => Math.round(v * 100) / 100;

/**
 * The checked image with a box over each area a finding points to (9 Dec 2026, Firoz's spec).
 * Astryx has no component that places a box at a spot on a picture, so the image and its boxes
 * are drawn together in one SVG, sized in the image's own pixels: the browser scales the whole
 * drawing to the frame, and the boxes stay on their spots at every width. No custom CSS: the box
 * takes the theme accent through Astryx Text (currentColor, as RingLoader does), with a halo and
 * number in the page background colour (Canvas, which follows the theme's light or dark scheme).
 * An OCR area has a solid line; a vision model's estimate a dashed one, since it is approximate.
 * The box is only drawn on screen; the stored image is never changed.
 */
export function RegionImage({ src, alt, widthPx, heightPx, marks }: {
  src: string;
  alt: string;
  widthPx: number;
  heightPx: number;
  marks: RegionMark[];
}): ReactElement {
  const t = useT();
  const w = widthPx, h = heightPx;
  // Line and tag sizes follow the picture's size, so they look the same once it is scaled down.
  const unit = Math.max(w, h) / 1000;
  const line = Math.max(2, round(6 * unit));
  const tag = round(48 * unit);
  const label = marks.length
    ? t(marks.length === 1 ? '{alt}, with {n} marked area listed below' : '{alt}, with {n} marked areas listed below', { alt, n: marks.length })
    : alt;
  return (
    <Text color="accent" display="block">
      <svg role="img" aria-label={label} viewBox={`0 0 ${w} ${h}`} width="100%" height="100%" preserveAspectRatio="xMidYMid meet">
        <image href={src} x={0} y={0} width={w} height={h} preserveAspectRatio="none" />
        {marks.map((m) => {
          const x = clamp01(m.region.x), y = clamp01(m.region.y);
          const bx = round(x * w), by = round(y * h);
          const bw = round(Math.min(m.region.width, 1 - x) * w), bh = round(Math.min(m.region.height, 1 - y) * h);
          const dash = m.estimated ? `${round(line * 3)} ${round(line * 2)}` : undefined;
          // The number tag sits on the box's top-left corner, inside the picture.
          const tx = Math.min(bx, w - tag), ty = Math.min(by, h - tag);
          return (
            <g key={m.n} data-region={m.n} aria-hidden="true">
              <rect data-part="halo" x={bx} y={by} width={bw} height={bh} fill="none" stroke="Canvas" strokeWidth={line * 2.5} strokeOpacity={0.7} strokeDasharray={dash} />
              <rect data-part="box" x={bx} y={by} width={bw} height={bh} fill="none" stroke="currentColor" strokeWidth={line} strokeDasharray={dash} />
              <rect data-part="tag" x={tx} y={ty} width={tag} height={tag} fill="currentColor" />
              <text x={tx + tag / 2} y={ty + tag / 2} fill="Canvas" fontSize={round(tag * 0.62)} fontWeight={700}
                textAnchor="middle" dominantBaseline="central">{m.n}</text>
            </g>
          );
        })}
      </svg>
    </Text>
  );
}

/** The boxes in words, under the image: each line starts with its box number, so a box and its finding match. */
export function RegionList({ marks }: { marks: RegionMark[] }): ReactElement | null {
  const t = useT();
  if (!marks.length) return null;
  return (
    <List density="compact" aria-label={t('Marked areas')}>
      {marks.map((m) => (
        <ListItem key={m.n} label={(
          <Text type="body" wordBreak="break-word">
            <Text type="body" weight="semibold">{t('Box {n} · {rule}', { n: m.n, rule: m.ruleId })}</Text>{' '}
            {t('points to this {kind}: {words}', { kind: t(m.estimated ? 'approximate area (estimated by the model)' : 'area'), words: regionWords(m.region, t) })}
          </Text>
        )} />
      ))}
    </List>
  );
}
