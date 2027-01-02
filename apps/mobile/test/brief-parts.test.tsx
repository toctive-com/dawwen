// SPDX-License-Identifier: AGPL-3.0-only
// The parts of the brief screen without a screen (E5 F5.2, T5.2-06): the day of a link, the script of the row, and the
// `expo-audio` player in the milliseconds the screen uses.
import { renderHook } from '@testing-library/react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useBriefAudio } from '../src/brief/audio';
import { briefDayOf, scriptOf } from '../src/brief/brief-row';

jest.mock('expo-audio', () => ({ useAudioPlayer: jest.fn(), useAudioPlayerStatus: jest.fn() }));

describe('[F5.2] the day of dawwen://brief/:date', () => {
  // 23:30 in Cairo on 2 January is already 3 January there, and still 2 January in UTC.
  const late = new Date('2027-01-02T21:30:00.000Z');

  test('today is the day of the owner’s time zone', () => {
    expect(briefDayOf('today', late, 'Africa/Cairo')).toBe('2027-01-02');
    expect(briefDayOf('today', new Date('2027-01-02T22:30:00.000Z'), 'Africa/Cairo')).toBe(
      '2027-01-03',
    );
    expect(briefDayOf('today', late, 'America/New_York')).toBe('2027-01-02');
  });

  test('a day is taken as it is', () => {
    expect(briefDayOf('2026-12-31', late, 'Africa/Cairo')).toBe('2026-12-31');
  });

  test.each([undefined, '', 'yesterday', '2026-13-01', '2026-12-32', '26-12-31', '2026-12-31x'])(
    'anything else is no day: %j',
    (param) => {
      expect(briefDayOf(param, late, 'Africa/Cairo')).toBeUndefined();
    },
  );
});

describe('[F5.2] the script of the row', () => {
  test('is JSON text on the device', () => {
    expect(scriptOf({ script: '{"sections":[]}' })).toEqual({ sections: [] });
  });

  test('a script that was emptied or cannot be read is none', () => {
    expect(scriptOf({ script: null })).toBeNull();
    expect(scriptOf({ script: '{sections' })).toBeNull();
  });
});

describe('[F5.2] the sound of the player', () => {
  const player = {
    play: jest.fn(),
    pause: jest.fn(),
    seekTo: jest.fn(() => Promise.resolve()),
    setPlaybackRate: jest.fn(),
  };

  test('gives the position and length in milliseconds, and seeks in seconds', async () => {
    jest.mocked(useAudioPlayer).mockReturnValue(player as never);
    jest.mocked(useAudioPlayerStatus).mockReturnValue({
      isLoaded: true,
      playing: true,
      currentTime: 12.3456,
      duration: 118.2,
      didJustFinish: false,
      error: null,
    } as never);
    const { result } = await renderHook(() => useBriefAudio(1));
    expect(useAudioPlayer).toHaveBeenCalledWith(1, { updateInterval: 250 });
    expect(result.current).toMatchObject({
      isLoaded: true,
      isPlaying: true,
      positionMs: 12_346,
      durationMs: 118_200,
      didFinish: false,
      error: null,
    });
    result.current.seekTo(8_000);
    expect(player.seekTo).toHaveBeenCalledWith(8);
    result.current.play();
    result.current.pause();
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(player.pause).toHaveBeenCalledTimes(1);
  });

  test('a faster speed keeps the pitch of the voice', async () => {
    jest.mocked(useAudioPlayer).mockReturnValue(player as never);
    jest.mocked(useAudioPlayerStatus).mockReturnValue({ currentTime: 0, duration: 0 } as never);
    const { result } = await renderHook(() => useBriefAudio(null));
    result.current.setSpeed(1.5);
    expect(player.setPlaybackRate).toHaveBeenCalledWith(1.5, 'high');
  });
});
