// SPDX-License-Identifier: AGPL-3.0-only
// Playing one brief (E5 F5.2 Behavior 6, T5.2-06): it resumes where any device stopped, follows the audio with the
// chapter and sentence, goes between chapters, changes the speed, and reports what was heard with `brief.markPlayed`
// when it starts, pauses, changes chapter, ends and closes. The rules are `briefTimeline` and the others of core.
import {
  type BriefChapter,
  type BriefPlace,
  type BriefSpeed,
  briefHeard,
  briefListenedMs,
  briefPlaceAt,
  briefResumeAt,
  briefSkipTarget,
  briefTimeline,
} from '@dawwen/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BriefAudio } from './audio';

export interface BriefPlaybackInput {
  /** The script of the row (`scriptOf`), its length, and the furthest moment any device heard. */
  script: unknown;
  durationMs: number | null;
  listenedMs: number;
  audio: BriefAudio;
  /** `?autoplay=1` of the link: the brief notification and car mode start it without a tap (F5.2 Behavior 5, 8). */
  autoplay: boolean;
  /** A text-only brief is read, not heard: opening it marks it played, with nothing heard. */
  isTextOnly: boolean;
  /** Writes `brief.markPlayed` with the furthest moment heard, in whole milliseconds. */
  report: (listenedMs: number) => void;
}

export interface BriefPlayback {
  chapters: BriefChapter[];
  /** What the transcript lights: nothing before the brief has started. */
  place: BriefPlace;
  positionMs: number;
  durationMs: number;
  isPlaying: boolean;
  speed: BriefSpeed;
  playPause: () => void;
  /** Stops the sound, for "رد": the owner speaks next. */
  pause: () => void;
  skip: (towards: 'previous' | 'next') => void;
  goTo: (chapter: number) => void;
  setSpeed: (speed: BriefSpeed) => void;
}

const NOTHING: BriefPlace = { chapter: -1, sentence: -1 };

export function useBriefPlayback({
  script,
  durationMs: rowDuration,
  listenedMs,
  audio,
  autoplay,
  isTextOnly,
  report,
}: BriefPlaybackInput): BriefPlayback {
  // The audio knows its length better than the row, once it has loaded.
  const durationMs = audio.durationMs > 0 ? audio.durationMs : (rowDuration ?? 0);
  const chapters = useMemo(() => briefTimeline(script, durationMs), [script, durationMs]);
  const [speed, setSpeedState] = useState<BriefSpeed>(1);
  const [hasStarted, setStarted] = useState(false);

  // What was heard and what was last written, across renders: neither is shown.
  const heard = useRef(listenedMs);
  const reported = useRef<number | undefined>(undefined);
  const previous = useRef(audio.positionMs);
  const chapter = useRef(-1);
  /** Whether the owner played it in this screen: until then nothing is written, so opening or «رد» is no play. */
  const hasPlayed = useRef(false);
  /** A seek happened: the next position is where it went, which was not heard. */
  const jumped = useRef(false);
  const sendRef = useRef(report);
  useEffect(() => {
    sendRef.current = report;
  });

  /**
   * Writes what was heard, unless the last write said as much already. The first play always writes: it is `played_at`.
   * Nothing before the brief was played, except for a text-only brief, which is read.
   */
  const flush = useCallback(() => {
    if (!hasPlayed.current && !isTextOnly) return;
    const ms = briefListenedMs(heard.current);
    if (reported.current !== undefined && ms <= reported.current) return;
    reported.current = ms;
    sendRef.current(ms);
  }, [isTextOnly]);

  // Once loaded: to where the owner stopped on any device, and playing when the link asked for it.
  const isResumed = useRef(false);
  const { isLoaded, play, seekTo } = audio;
  useEffect(() => {
    if (!isLoaded || isResumed.current) return;
    isResumed.current = true;
    const at = briefResumeAt(listenedMs, durationMs > 0 ? durationMs : null);
    if (at > 0) seekTo(at);
    previous.current = at;
    if (autoplay) {
      hasPlayed.current = true;
      play();
      flush();
    }
  }, [isLoaded, listenedMs, durationMs, autoplay, play, seekTo, flush]);

  // Follows the audio: what was heard grows, and a new chapter while playing is written.
  const { positionMs, isPlaying, didFinish } = audio;
  useEffect(() => {
    const now = briefPlaceAt(chapters, positionMs).chapter;
    if (jumped.current) {
      // Where a skip or a chapter landed: not heard, and no new chapter to write.
      jumped.current = false;
    } else {
      heard.current = briefHeard(heard.current, previous.current, positionMs, isPlaying);
      if (isPlaying && chapter.current !== -1 && now !== chapter.current) flush();
    }
    previous.current = positionMs;
    chapter.current = now;
  }, [positionMs, isPlaying, chapters, flush]);

  useEffect(() => {
    if (!didFinish) return;
    heard.current = Math.max(heard.current, durationMs);
    flush();
  }, [didFinish, durationMs, flush]);

  useEffect(() => {
    if (isTextOnly) flush();
  }, [isTextOnly, flush]);

  // Leaving the screen writes what was heard since the last write.
  useEffect(() => flush, [flush]);

  const { pause: pauseAudio, setSpeed: setAudioSpeed } = audio;
  const pause = useCallback(() => {
    pauseAudio();
    flush();
  }, [pauseAudio, flush]);

  const jump = useCallback(
    (ms: number) => {
      jumped.current = true;
      seekTo(ms);
    },
    [seekTo],
  );

  return {
    chapters,
    place: hasStarted || isPlaying ? briefPlaceAt(chapters, positionMs) : NOTHING,
    positionMs,
    durationMs,
    isPlaying,
    speed,
    playPause: () => {
      if (isPlaying) {
        pause();
        return;
      }
      // A finished brief starts again from the beginning.
      if (durationMs > 0 && positionMs >= durationMs) jump(0);
      hasPlayed.current = true;
      play();
      setStarted(true);
      flush();
    },
    pause,
    skip: (towards) => {
      jump(briefSkipTarget(chapters, positionMs, towards, durationMs));
    },
    goTo: (index) => {
      const target = chapters[index];
      if (!target) return;
      jump(target.startMs);
      setStarted(true);
    },
    setSpeed: (next) => {
      setSpeedState(next);
      setAudioSpeed(next);
    },
  };
}
