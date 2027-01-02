// SPDX-License-Identifier: AGPL-3.0-only
// What the brief player shows and where it goes (E5 F5.2 Behavior 6, T5.2-06): the chapters of a brief, the sentence
// that the audio is reading, the speeds, skipping a chapter and where to resume. Pure, so the phone, the browser and the
// desktop app play a brief the same way, and the rules are tested without audio.
import { z } from 'zod';
import { BRIEF_LISTENED_MAX } from './row.js';

/**
 * The parts of a brief in the order of F5.2 Behavior 2. `brief.morning.script` (T5.2-03) writes one section per part it
 * has something to say about; a kind this build does not know is still played, as an unnamed chapter.
 */
export const BRIEF_SECTION_KINDS = [
  'greeting',
  'weather',
  'top3',
  'fixed_points',
  'deadlines',
  'waiting_for',
  'risk',
  'question',
] as const;
export type BriefSectionKind = (typeof BRIEF_SECTION_KINDS)[number];

const sectionSchema = z.object({
  kind: z.string().min(1),
  text: z.string(),
  refs: z.array(z.string()).default([]),
  /**
   * Where the section starts in the audio. The TTS step (T5.2-04) synthesizes each section alone and concatenates them,
   * so it knows; a script without them is timed by the length of its text.
   */
  start_ms: z.int().min(0).optional(),
});
export type BriefSection = z.infer<typeof sectionSchema>;

/**
 * The sections of `briefs.script`, or none. The row comes from the server but the player must never fall over on it:
 * a section it cannot read is left out, and `retention.apply` empties the script at 90 days.
 */
export function briefSections(script: unknown): BriefSection[] {
  if (typeof script !== 'object' || script === null) return [];
  const sections: unknown = (script as { sections?: unknown }).sections;
  if (!Array.isArray(sections)) return [];
  return sections.flatMap((section) => {
    const parsed = sectionSchema.safeParse(section);
    return parsed.success && parsed.data.text.trim() !== '' ? [parsed.data] : [];
  });
}

export interface BriefSentence {
  text: string;
  startMs: number;
  endMs: number;
}

export interface BriefChapter {
  index: number;
  /** A kind of `BRIEF_SECTION_KINDS`, or `null` for one this build does not know. */
  kind: BriefSectionKind | null;
  startMs: number;
  endMs: number;
  sentences: BriefSentence[];
}

const ENDS = new Set(['.', '!', '?', '؟', '…', '۔']);

/**
 * The sentences of a section: they end at `.` `!` `?` `؟` or `…` before a space or the end, so "3.5" and "1.500" stay
 * whole. A text without any end is one sentence.
 */
export function briefSentencesOf(text: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    const next = text.charAt(index + 1);
    if (ENDS.has(char) && !ENDS.has(next) && (next === '' || /\s/.test(next))) {
      sentences.push(text.slice(start, index + 1));
      start = index + 1;
    }
  }
  sentences.push(text.slice(start));
  return sentences.map((sentence) => sentence.trim()).filter((sentence) => sentence !== '');
}

/** Splits `[startMs, endMs)` between the parts by the length of their text: speech takes about as long as its letters. */
function share<T extends { text: string }>(
  parts: readonly T[],
  startMs: number,
  endMs: number,
): { part: T; startMs: number; endMs: number }[] {
  const weights = parts.map((part) => Math.max(part.text.length, 1));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let before = 0;
  return parts.map((part, index) => {
    const from = startMs + Math.round(((endMs - startMs) * before) / total);
    before += weights[index] ?? 0;
    const to = startMs + Math.round(((endMs - startMs) * before) / total);
    return { part, startMs: from, endMs: to };
  });
}

const kindOf = (kind: string): BriefSectionKind | null =>
  (BRIEF_SECTION_KINDS as readonly string[]).includes(kind) ? (kind as BriefSectionKind) : null;

/** Whether the script's own times can be used: every section has one, they grow, and they are inside the audio. */
function hasTimes(sections: readonly BriefSection[], durationMs: number): boolean {
  return sections.every((section, index) => {
    const start = section.start_ms;
    if (start === undefined || start >= durationMs) return false;
    const before = index === 0 ? undefined : sections[index - 1]?.start_ms;
    return index === 0 || (before !== undefined && start > before);
  });
}

/**
 * The chapters of a brief of `durationMs`: one per section, at the script's own times when it has them and else by
 * the length of the text; each chapter's sentences share its time by their length. Without a duration (the audio has
 * not loaded and the row has none) every chapter is at 0.
 */
export function briefTimeline(script: unknown, durationMs: number | null): BriefChapter[] {
  const sections = briefSections(script);
  const duration = durationMs !== null && durationMs > 0 ? Math.round(durationMs) : 0;
  const spans =
    duration > 0 && hasTimes(sections, duration)
      ? sections.map((section, index) => ({
          part: section,
          // Anything before the first section, such as a breath of silence, belongs to it.
          startMs: index === 0 ? 0 : (section.start_ms ?? 0),
          endMs: sections[index + 1]?.start_ms ?? duration,
        }))
      : share(sections, 0, duration);
  return spans.map(({ part, startMs, endMs }, index) => ({
    index,
    kind: kindOf(part.kind),
    startMs,
    endMs,
    sentences: share(
      briefSentencesOf(part.text).map((text) => ({ text })),
      startMs,
      endMs,
    ).map((sentence) => ({
      text: sentence.part.text,
      startMs: sentence.startMs,
      endMs: sentence.endMs,
    })),
  }));
}

export interface BriefPlace {
  /** The chapter being read, or -1 for a brief without chapters. */
  chapter: number;
  /** The sentence of that chapter being read, or -1. */
  sentence: number;
}

/**
 * The last one whose start is at or before `ms`, so a moment between two parts belongs to the one that started. Of
 * parts that start together (every chapter is at 0 without a duration), the first.
 */
function lastStarted<T extends { startMs: number }>(parts: readonly T[], ms: number): number {
  let found = parts.length > 0 ? 0 : -1;
  parts.forEach((part, index) => {
    const start = parts[found]?.startMs ?? 0;
    if (part.startMs <= ms && part.startMs > start) found = index;
  });
  return found;
}

/** The chapter and sentence at `ms` of the audio: what the transcript highlights. */
export function briefPlaceAt(chapters: readonly BriefChapter[], ms: number): BriefPlace {
  const chapter = lastStarted(chapters, ms);
  const sentences = chapters[chapter]?.sentences ?? [];
  return { chapter, sentence: lastStarted(sentences, ms) };
}

/** The speeds of F5.2 Behavior 6, in the order the speed button goes through them. */
export const BRIEF_SPEEDS = [1, 1.25, 1.5] as const;
export type BriefSpeed = (typeof BRIEF_SPEEDS)[number];

export const isBriefSpeed = (value: unknown): value is BriefSpeed =>
  (BRIEF_SPEEDS as readonly unknown[]).includes(value);

/** Within this much of a chapter's start, "previous" goes to the chapter before, as on every player. */
export const BRIEF_RESTART_WINDOW_MS = 3_000;

/**
 * Where a skip goes from `ms`: `next` to the start of the next chapter, or the end after the last; `previous` to the
 * start of this chapter, or of the one before when it has only just started.
 */
export function briefSkipTarget(
  chapters: readonly BriefChapter[],
  ms: number,
  towards: 'next' | 'previous',
  durationMs: number,
): number {
  const { chapter } = briefPlaceAt(chapters, ms);
  if (chapter < 0) return towards === 'next' ? durationMs : 0;
  if (towards === 'next') return chapters[chapter + 1]?.startMs ?? durationMs;
  const start = chapters[chapter]?.startMs ?? 0;
  if (ms - start >= BRIEF_RESTART_WINDOW_MS || chapter === 0) return start;
  return chapters[chapter - 1]?.startMs ?? 0;
}

/** Resume a little before where the owner stopped, so the sentence that was cut is heard again from its start. */
export const BRIEF_RESUME_BACK_MS = 2_000;
/** A brief heard to within this much of its end was finished: it starts again from the beginning. */
export const BRIEF_FINISHED_WITHIN_MS = 1_500;

/**
 * Where the player starts a brief: from `listened_ms` of the row (the furthest any device heard, `brief.markPlayed`),
 * less `BRIEF_RESUME_BACK_MS`, or from the start for a new or finished brief.
 */
export function briefResumeAt(listenedMs: number, durationMs: number | null): number {
  if (listenedMs <= 0) return 0;
  if (durationMs !== null && durationMs > 0 && listenedMs >= durationMs - BRIEF_FINISHED_WITHIN_MS)
    return 0;
  const at = Math.max(listenedMs - BRIEF_RESUME_BACK_MS, 0);
  return durationMs !== null && durationMs > 0 ? Math.min(at, durationMs) : at;
}

/** The position that `brief.markPlayed` accepts: whole milliseconds between 0 and `BRIEF_LISTENED_MAX`. */
export const briefListenedMs = (ms: number): number =>
  Number.isFinite(ms) ? Math.min(Math.max(Math.floor(ms), 0), BRIEF_LISTENED_MAX) : 0;

/** A step of the audio larger than this between two reports is a jump (a skip or a chapter), not listening. */
export const BRIEF_JUMP_MS = 5_000;

/**
 * The furthest moment heard, after the audio went from `fromMs` to `toMs`: it grows while the audio plays on, but not
 * with a jump forward, so skipping a part does not count as hearing it. It never goes back (`brief.markPlayed`).
 */
export function briefHeard(
  heardMs: number,
  fromMs: number,
  toMs: number,
  isPlaying: boolean,
): number {
  const step = toMs - fromMs;
  return isPlaying && step >= 0 && step <= BRIEF_JUMP_MS ? Math.max(heardMs, toMs) : heardMs;
}
