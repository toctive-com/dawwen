// SPDX-License-Identifier: AGPL-3.0-only
// The sound of the brief player (E5 F5.2 Behavior 6, T5.2-06), as the screen needs it: milliseconds, and four actions.
// `expo-audio` plays it on iOS, Android and in browsers (an <audio> element), so the desktop app, a webview, plays it
// too. Background playback and the lock-screen controls are T5.2-07.
import { type AudioSource, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useMemo } from 'react';

export interface BriefAudio {
  isLoaded: boolean;
  isPlaying: boolean;
  positionMs: number;
  /** 0 until the audio knows. */
  durationMs: number;
  didFinish: boolean;
  /** Why it cannot play, such as a file the device cannot read. */
  error: string | null;
  play: () => void;
  pause: () => void;
  seekTo: (ms: number) => void;
  setSpeed: (speed: number) => void;
}

/** How often the position is reported: often enough for the highlight to follow a sentence. */
const UPDATE_MS = 250;

export function useBriefAudio(source: AudioSource): BriefAudio {
  const player = useAudioPlayer(source, { updateInterval: UPDATE_MS });
  const status = useAudioPlayerStatus(player);
  return useMemo(
    () => ({
      isLoaded: status.isLoaded,
      isPlaying: status.playing,
      positionMs: Math.round(status.currentTime * 1000),
      durationMs: Math.round(status.duration * 1000),
      didFinish: status.didJustFinish,
      error: status.error,
      play: () => {
        player.play();
      },
      pause: () => {
        player.pause();
      },
      seekTo: (ms: number) => {
        void player.seekTo(ms / 1000);
      },
      // With the pitch kept (`shouldCorrectPitch`, on by default): a faster voice must not sound higher.
      setSpeed: (speed: number) => {
        player.setPlaybackRate(speed, 'high');
      },
    }),
    [player, status],
  );
}
