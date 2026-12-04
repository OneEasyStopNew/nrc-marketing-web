import { useSession } from '@/auth/AuthProvider';
import { latestValidation, type Creative } from '@/api/creatives';
import { isInProgress, type Finding, type ValidationRun } from '@/api/validations';
import { knownRuns } from '@/pages/validation/knownRuns';
import { useValidationRun } from '@/pages/validation/useValidation';
import type { UseQueryResult } from '@tanstack/react-query';

/**
 * The words the last brief and caption checks flagged, followed into the text the
 * person is editing now (NRC-22). A finding names its words by position in the
 * checked text; once the person edits, those positions move, so each finding is
 * found again by its words, at the place nearest to where it was. That lets the
 * fixes be used one at a time and the marks in the box follow the typing.
 */

/** Where a fix goes: the brief, the caption, or the words on the image. */
export type FixField = 'prompt' | 'caption' | 'imageText';

/** The field's name in sentences ("the brief"). */
export const FIELD_NAME: Record<FixField, string> = { prompt: 'brief', caption: 'caption', imageText: 'text on the image' };

export interface Flag {
  /** Stable within one run: the field and the finding's place in the run. */
  key: string;
  field: FixField;
  finding: Finding;
  /** The flagged words, as they were in the checked text. */
  phrase: string;
  /** Where they were in the checked text, in UTF-16 units (for finding the nearest copy). */
  near: number;
}

export interface FieldFindings {
  field: FixField;
  /** The newest finished check of this field, if one is known. */
  run: ValidationRun | undefined;
  query: UseQueryResult<ValidationRun>;
  /** The findings that point at words. */
  flags: Flag[];
}

const codePointsToUnits = (text: string, codePoints: number): number => [...text].slice(0, codePoints).join('').length;

/**
 * The flagged words of each finding. Positions are Unicode code points (the API's
 * convention). With the checked text at hand the words are read from it; for an
 * older version only the finding's own excerpt is known.
 */
export function flagsOf(field: FixField, run: ValidationRun, checkedText: string | null): Flag[] {
  return run.findings.flatMap((f, i) => {
    const span = f.text_span;
    const fromText = span && checkedText != null ? [...checkedText].slice(span.start, span.end).join('') : '';
    const phrase = fromText || f.offending_excerpt || '';
    if (!phrase) return [];
    const near = span && checkedText != null ? codePointsToUnits(checkedText, span.start) : 0;
    return [{ key: `${field}:${run.validation_run_id}:${i}`, field, finding: f, phrase, near }];
  });
}

/** Where the flagged words are in `text` now: the copy nearest to where they were. Null when they are gone. */
export function locate(text: string, flag: Pick<Flag, 'phrase' | 'near'>): { start: number; end: number } | null {
  let best = -1;
  for (let at = text.indexOf(flag.phrase); at !== -1; at = text.indexOf(flag.phrase, at + 1)) {
    if (best === -1 || Math.abs(at - flag.near) < Math.abs(best - flag.near)) best = at;
  }
  return best === -1 ? null : { start: best, end: best + flag.phrase.length };
}

/** The text with only this finding's words replaced by its exact replacement words, or null when it cannot be used. */
export function applyFix(text: string, flag: Flag): string | null {
  const words = flag.finding.replacement_text;
  if (words == null) return null;
  const at = locate(text, flag);
  return at ? text.slice(0, at.start) + words + text.slice(at.end) : null;
}

/** The flagged places in `text` now, in order and not overlapping, for marking them. */
export function rangesIn(text: string, flags: Flag[]): { start: number; end: number; flag: Flag }[] {
  const found = flags.flatMap((flag) => {
    const at = locate(text, flag);
    return at ? [{ ...at, flag }] : [];
  }).sort((a, b) => a.start - b.start);
  return found.filter((r, i) => i === 0 || r.start >= found[i - 1].end);
}

/** The flagged place a click (caret position, UTF-16 units) landed in; both edges count. */
export function rangeAt<R extends { start: number; end: number }>(ranges: R[], caret: number): R | undefined {
  return ranges.find((r) => caret >= r.start && caret <= r.end);
}

/**
 * "Use all suggestions": every fix with exact replacement words, one after another, so each
 * finds its words in the text the previous one left. Advice without exact words and words
 * already changed by hand are skipped. `used` lists the keys of the fixes that went in.
 */
export function applyAll(text: string, flags: Flag[]): { text: string; used: string[] } {
  const used: string[] = [];
  let next = text;
  for (const flag of flags) {
    const fixed = applyFix(next, flag);
    if (fixed == null) continue;
    next = fixed;
    used.push(flag.key);
  }
  return { text: next, used };
}

/** The run to use for one field: the draft's own newest one, else the newest started in this tab. */
function useFieldRun(creative: Creative | undefined, kind: 'brief' | 'text' | 'image_text') {
  const { context } = useSession();
  const fromApi = creative ? latestValidation(creative, kind) : undefined;
  const known = creative && !fromApi ? knownRuns(context.tenant.tenant_id, creative.id).find((r) => r.kind === kind) : undefined;
  return useValidationRun(fromApi?.validation_run_id ?? known?.id);
}

/**
 * The newest finished brief, caption and image-text checks of a draft and their
 * flagged words. One click checks them all (NRC-7), so all are read; a check still
 * running or one that could not finish has nothing to fix yet.
 */
export function useTextFindings(creative: Creative | undefined): Record<FixField, FieldFindings> {
  const brief = useFieldRun(creative, 'brief');
  const caption = useFieldRun(creative, 'text');
  const imageText = useFieldRun(creative, 'image_text');
  const of = (field: FixField, query: UseQueryResult<ValidationRun>): FieldFindings => {
    const run = query.data && !isInProgress(query.data.state) && query.data.state !== 'FAILED' && query.data.state !== 'CANCELLED' ? query.data : undefined;
    // The saved text of the version that was checked is known only for the current version.
    const checked = creative && run?.creative_version === creative.version
      ? (field === 'prompt' ? creative.current_prompt : field === 'caption' ? creative.caption ?? '' : creative.image_text ?? '')
      : null;
    return { field, run, query, flags: run ? flagsOf(field, run, checked) : [] };
  };
  return { prompt: of('prompt', brief), caption: of('caption', caption), imageText: of('imageText', imageText) };
}
