// SPDX-License-Identifier: AGPL-3.0-only
// `expo-audio` in Jest (test/setup.ts): its native module is not there. A player that never loads, so a screen that
// plays, such as the brief, renders; test/brief.test.tsx moves a fake sound of its own.
const player = {
  play: () => undefined,
  pause: () => undefined,
  seekTo: () => Promise.resolve(),
  setPlaybackRate: () => undefined,
};

const status = {
  isLoaded: false,
  playing: false,
  currentTime: 0,
  duration: 0,
  didJustFinish: false,
  error: null,
};

export const useAudioPlayer = () => player;
export const useAudioPlayerStatus = () => status;
