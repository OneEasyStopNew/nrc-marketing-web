import { plainTx, type Tx } from '@/pages/create/tx';
import type { MediaItem } from '@/api/assets';
import type { Finding, TimeSpan, VideoCheckOutcome, VideoCoverage, VideoEvidence } from '@/api/validations';

/**
 * Words for a video check (NRC-9, Firoz's API branch feature/NRC-9-video-validation). Times are
 * milliseconds from the start of the file: the player seeks to them, nothing turns them into frames.
 */

/** A moment as m:ss ("1:05"), rounded down so a finding at 4.9 s reads 0:04 where it starts. */
export const clock = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** A stretch as "0:04–0:06", or one moment when it starts and ends in the same second. */
export const spanText = (s: Pick<TimeSpan, 'start_ms' | 'end_ms'>): string => {
  const a = clock(s.start_ms);
  const b = clock(s.end_ms);
  return a === b ? a : `${a}–${b}`;
};

export const SOURCE_WORD: Record<VideoEvidence['source'], string> = { OVERLAY: 'On-screen text', AUDIO: 'Speech', VISUAL: 'Scene' };

export const AUDIO_WORD: Record<VideoCoverage['audio']['status'], string> = {
  PROCESSED: 'Checked',
  NO_AUDIO: 'No sound in the video',
  LANGUAGE_NOT_SUPPORTED: 'Not checked: the language is not supported',
  TRANSCRIPT_FAILED: 'Not checked: the speech could not be written out',
  AUDIO_UNDECODABLE: 'Not checked: the sound could not be read',
};

export const CHECK_WORD: Record<VideoCheckOutcome, string> = {
  MET: 'Met', BELOW_VALUE: 'Below the value', UNDETERMINED: 'Could not tell', MISSING: 'Missing', NOT_CHECKED: 'Not checked',
};

export interface TimedFinding { finding: Finding; video: VideoEvidence; index: number }

/**
 * Findings with a time, earliest first, and those without one. A finding with no `video` has no
 * known time: it is listed apart, never placed at 0:00.
 */
export function splitByTime(findings: Finding[]): { timed: TimedFinding[]; untimed: Finding[] } {
  const timed: TimedFinding[] = [];
  const untimed: Finding[] = [];
  findings.forEach((f, index) => (f.video ? timed.push({ finding: f, video: f.video, index }) : untimed.push(f)));
  timed.sort((a, b) => a.video.start_ms - b.video.start_ms || a.index - b.index);
  return { timed, untimed };
}

/** How the frames were sampled, in one line: "31 frames, one every 1 s · text read on 30". */
export function framesText(f: VideoCoverage['frames'], t: Tx = plainTx): string {
  const every = f.interval_ms % 1000 === 0 ? `${f.interval_ms / 1000} s` : `${(f.interval_ms / 1000).toFixed(1)} s`;
  const parts = [t(f.sampled === 1 ? '{n} frame, one every {every}' : '{n} frames, one every {every}', { n: f.sampled, every }), t('text read on {n}', { n: f.ocr_read })];
  if (f.ocr_failed) parts.push(t('unreadable on {n}', { n: f.ocr_failed }));
  if (f.skipped) parts.push(t('{n} left out by the frame limit', { n: f.skipped }));
  return parts.join(' · ');
}

/** Stretches nobody looked at: not examined first, then unreadable, each as a time span. */
export function gapsOf(c: VideoCoverage, t: Tx = plainTx): { label: string; span: TimeSpan }[] {
  return [
    ...c.unexamined_spans.map((span) => ({ label: t('Not examined'), span })),
    ...c.unreadable_spans.map((span) => ({ label: t('Text could not be read'), span })),
  ];
}

/** Videos of the draft's study that can be checked: uploaded for that study and still in the library. */
export const checkableVideos = (items: MediaItem[], studyId: string): MediaItem[] =>
  items.filter((m) => m.kind === 'video' && m.study_id === studyId && !m.archived);
