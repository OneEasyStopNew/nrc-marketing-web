/**
 * The Simulation tools cards (make the next save fail, expire the image link,
 * and so on) are hidden so the simulation looks like the real product. Opening
 * the app with ?simtools=1 turns them on for this browser tab only; the e2e
 * tests set the same flag. Only the word "1" is kept, nothing about the person.
 */
export const SIM_TOOLS_KEY = 'nrc.simTools';

/** At start: remember ?simtools=1 for this tab, since the address changes as soon as the app moves on. */
export function rememberSimTools(search: string, storage: Storage | null): void {
  if (new URLSearchParams(search).get('simtools') === '1') storage?.setItem(SIM_TOOLS_KEY, '1');
}

export function simToolsOn(storage: Storage | null): boolean {
  return storage?.getItem(SIM_TOOLS_KEY) === '1';
}
