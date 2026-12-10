import type { VideoChoice } from '@/api/jobs';
import type { VideoModel, VideoModelList } from '@/api/videoModels';
import { VIDEO_SHAPES } from '@/api/videoModels';

/**
 * The video inputs of Create post step 4 (NRC-10, Firoz's API PR #108): model, length, sound and
 * shape. Every list comes from GET /video-models; nothing is hard-coded but the three shapes the
 * job request takes. The backend checks the same rules again and stays authoritative.
 */
export interface VideoChoiceValue {
  /** Empty until the creator picks one: the list's default is used. */
  model: string;
  /** Whole seconds; 0 until chosen, then the model's first allowed length. */
  seconds: number;
  sound: boolean;
  /** '' until chosen, then the first shape the model offers. */
  shape: string;
}

export const EMPTY_VIDEO_CHOICE: VideoChoiceValue = { model: '', seconds: 0, sound: false, shape: '' };

/** The model the choice stands for: the one picked, else the default, else the first. */
export function chosenVideoModel(v: VideoChoiceValue, models: readonly VideoModel[]): VideoModel | undefined {
  return models.find((m) => m.model === v.model) ?? models.find((m) => m.is_default) ?? models[0];
}

/** Every length the model makes: its fixed list, or each whole second from the first to the last. */
export function lengthsFor(m: VideoModel): number[] {
  const s = m.duration.allowed_seconds;
  if (m.duration.is_fixed_list || s.length < 2) return [...s];
  const first = s[0] ?? 0;
  const last = s[s.length - 1] ?? first;
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/** The shapes the model offers, in the order the creator reads them (tall, square, wide). */
export function shapesFor(m: VideoModel): string[] {
  return VIDEO_SHAPES.filter((s) => m.aspect_ratios.includes(s));
}

/**
 * The resolutions the listed models make, lowest first ("720p" before "1080p"). The job request
 * has no resolution: each model makes one, so a resolution is chosen by choosing a model.
 */
export function resolutionsOf(models: readonly VideoModel[]): string[] {
  const px = (r: string) => Number.parseInt(r, 10) || 0;
  return [...new Set(models.map((m) => m.resolution))].sort((a, b) => px(a) - px(b) || a.localeCompare(b));
}

/** The model for a chosen resolution: the current one when it already makes it, else that resolution's default, else its first. */
export function modelForResolution(resolution: string, current: VideoModel | undefined, models: readonly VideoModel[]): VideoModel | undefined {
  if (current?.resolution === resolution) return current;
  const same = models.filter((m) => m.resolution === resolution);
  return same.find((m) => m.is_default) ?? same[0];
}

/** Sound is a switch only on models whose audio is `optional`. */
export const offersSound = (m: VideoModel): boolean => m.audio === 'optional' && m.usd_per_second_with_audio != null;

/**
 * The choice made whole for one model: a length, shape or sound the model does not offer falls
 * back to its first one (or off), so a model change never leaves an input the model refuses.
 */
export function settle(v: VideoChoiceValue, m: VideoModel): VideoChoiceValue {
  const lengths = lengthsFor(m);
  const shapes = shapesFor(m);
  return {
    model: m.model,
    seconds: lengths.includes(v.seconds) ? v.seconds : (lengths[0] ?? 0),
    sound: v.sound && offersSound(m),
    shape: shapes.includes(v.shape) ? v.shape : (shapes[0] ?? ''),
  };
}

/** Estimated cost of one clip in US dollars, from the model's price per second (an estimate, not the bill). */
export function estimateUsd(m: VideoModel, seconds: number, sound: boolean): number {
  const per = Number(sound && m.usd_per_second_with_audio != null ? m.usd_per_second_with_audio : m.usd_per_second);
  return Number.isFinite(per) ? per * seconds : 0;
}

/** Dollars as the app shows money: two decimals, with "about" because the price is an estimate. */
export const usd = (n: number): string => `$${n.toFixed(2)}`;

/** The clip costs more than the per-clip cap, so the backend would refuse it (COST_ABOVE_LIMIT). */
export function overCap(list: Pick<VideoModelList, 'max_cost_usd_per_clip'>, m: VideoModel, seconds: number, sound: boolean): boolean {
  const cap = Number(list.max_cost_usd_per_clip);
  return Number.isFinite(cap) && estimateUsd(m, seconds, sound) > cap;
}

/** The longest clip under the cap for this sound choice, as the backend works it out; null when none fits. */
export const maxUnderCap = (m: VideoModel, sound: boolean): number | null =>
  (sound ? m.max_seconds_under_cap_with_audio : m.max_seconds_under_cap);

/** "16:9" → "Wide 16:9": the shape in words first, the ratio after. */
export function shapeLabel(shape: string): string {
  switch (shape) {
    case '9:16': return 'Tall 9:16';
    case '1:1': return 'Square 1:1';
    case '16:9': return 'Wide 16:9';
    default: return shape;
  }
}

/** The job request for a complete choice under the cap, or null while something is missing or refused. */
export function videoChoiceToRequest(v: VideoChoiceValue, list: VideoModelList | undefined): VideoChoice | null {
  if (!list) return null;
  const m = chosenVideoModel(v, list.items);
  if (!m) return null;
  const s = settle(v, m);
  if (!s.seconds || !s.shape || overCap(list, m, s.seconds, s.sound)) return null;
  return { model: m.model, duration_seconds: s.seconds, aspect_ratio: s.shape, audio: s.sound };
}
