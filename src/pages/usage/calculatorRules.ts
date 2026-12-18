import type { VideoModel } from '@/api/videoModels';
import { lengthsFor } from '@/pages/create/videoChoiceRules';

/** Every length any of the models makes, shortest first. */
export const videoLengths = (models: readonly VideoModel[]): number[] =>
  [...new Set(models.flatMap(lengthsFor))].sort((a, b) => a - b);

/** The length most models make (the shortest of those), so the first comparison has the fewest gaps. */
export function commonLength(models: readonly VideoModel[]): number {
  const makers = (s: number) => models.filter((m) => lengthsFor(m).includes(s)).length;
  return videoLengths(models).reduce((best, s) => (makers(s) > makers(best) ? s : best), videoLengths(models)[0] ?? 0);
}

/** How many whole ones the money pays for; null when the money or the price is not known. */
export function canMake(usd: string | null, each: number): number | null {
  if (usd == null || !(each > 0)) return null;
  // A hair is added so that 0.6 / 0.06 gives 10 and not 9 (decimal fractions in a computer).
  return Math.floor(Number(usd) / each + 1e-6);
}
