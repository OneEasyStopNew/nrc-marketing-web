// A relative path, so the e2e tests (no @/ alias) can import the tours too.
import type { Role as ApiRole } from '../../api/schemas.gen';

export type Role = ApiRole;

/** A word used on a page and what it means there, shown behind the page's info icons. */
export interface Term { term: string; meaning: string }

/** One step of a page tour: the item it lights up (its data-tour name) and what the card says. */
export interface TourStep {
  target: string;
  title: string;
  text: string;
  /** Only people with one of these roles see the step. Left out: everyone who can open the page. */
  for?: readonly Role[];
  /** The item is there only in some states (a list with something to fix, a filled form). The tour skips the step when it is not on screen. */
  optional?: boolean;
}
