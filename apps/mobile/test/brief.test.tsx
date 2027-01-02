// SPDX-License-Identifier: AGPL-3.0-only
// The brief player (E5 F5.2 Behavior 6, T5.2-06) as a phone shows it: the synced `briefs` row of a day, its chapters and
// transcript, the highlight that follows the audio, the speeds, skipping, resume and «رد»; what was heard goes back with
// `brief.markPlayed`. The audio is a fake here: the browser plays the real one in e2e/brief.spec.ts.
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import type * as ReactModule from 'react';
import { replyToBrief } from '../src/brief/reply';
import { startSync } from '../src/sync/start';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));
jest.mock('../src/brief/reply', () => ({ replyToBrief: jest.fn() }));
// The bundled tone of a test build, for every brief with audio.
jest.mock('../src/brief/audio-source', () => ({
  briefAudioSource: (brief: { audio_object_key: string | null }) =>
    brief.audio_object_key === null ? null : 1,
}));

/** The mockSound, as `useBriefAudio` gives it: the test moves it. */
const mockSound = {
  state: {
    isLoaded: false,
    isPlaying: false,
    positionMs: 0,
    durationMs: 0,
    didFinish: false,
    error: null as string | null,
  },
  listeners: new Set<() => void>(),
  play: jest.fn(() => {
    mockMove({ isPlaying: true });
  }),
  pause: jest.fn(() => {
    mockMove({ isPlaying: false });
  }),
  seekTo: jest.fn((ms: number) => {
    mockMove({ positionMs: ms });
  }),
  setSpeed: jest.fn(),
};
function mockMove(next: Partial<typeof mockSound.state>) {
  mockSound.state = { ...mockSound.state, ...next };
  for (const listener of mockSound.listeners) listener();
}
jest.mock('../src/brief/audio', () => ({
  useBriefAudio: () => {
    const { useSyncExternalStore } = jest.requireActual<typeof ReactModule>('react');
    const state = useSyncExternalStore(
      (listener: () => void) => {
        mockSound.listeners.add(listener);
        return () => mockSound.listeners.delete(listener);
      },
      () => mockSound.state,
    );
    return {
      ...state,
      play: mockSound.play,
      pause: mockSound.pause,
      seekTo: mockSound.seekTo,
      setSpeed: mockSound.setSpeed,
    };
  },
}));

const BRIEF_ID = '01900000-0000-7000-8000-00000000b101';

/** Made-up briefs, timed as the TTS step writes them: three parts in 24 s. */
const SCRIPTS = {
  ar: {
    sections: [
      { kind: 'greeting', text: 'صباح الخير يا سامي. النهارده الحد.', refs: [], start_ms: 0 },
      { kind: 'top3', text: 'أهم حاجة تكلّم المورد.', refs: [], start_ms: 8_000 },
      { kind: 'question', text: 'تحب نبدأ بإيه؟', refs: [], start_ms: 16_000 },
    ],
  },
  en: {
    sections: [
      { kind: 'greeting', text: 'Good morning, Sami. Today is Sunday.', refs: [], start_ms: 0 },
      { kind: 'top3', text: 'First, call the supplier.', refs: [], start_ms: 8_000 },
      { kind: 'question', text: 'Where do you want to start?', refs: [], start_ms: 16_000 },
    ],
  },
};

function briefRow(locale: 'ar' | 'en', row: Record<string, unknown> = {}) {
  return {
    id: BRIEF_ID,
    date: '2027-01-03',
    locale,
    script: JSON.stringify(SCRIPTS[locale]),
    duration_ms: 24_000,
    status: 'ready',
    audio_object_key: `tts/${BRIEF_ID}.mp3`,
    listened_ms: 0,
    ...row,
  };
}

beforeEach(() => {
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  mockSound.state = {
    isLoaded: false,
    isPlaying: false,
    positionMs: 0,
    durationMs: 0,
    didFinish: false,
    error: null,
  };
  jest.clearAllMocks();
});

async function open(
  language: 'ar-EG' | 'en-US',
  briefs: Record<string, unknown>[],
  url = '/brief/2027-01-03',
) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  const fake = createFakeClient({
    tables: { briefs, user_settings: [{ timezone: 'Africa/Cairo', numerals: 'latn' }] },
  });
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  const shown = await renderRouter('./app', { initialUrl: url });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
  return { ...fake, shown };
}

/** The sound moved on, as `expo-audio` reports it. */
const sounds = async (next: Partial<typeof mockSound.state>) => {
  // Asynchronous, so the effects that follow the sound run before the test goes on.
  await act(() => {
    mockMove(next);
    return Promise.resolve();
  });
};

/** The audio finished loading: 24 s long. */
const load = () => sounds({ isLoaded: true, durationMs: 24_000 });

const reports = (fake: Awaited<ReturnType<typeof open>>) =>
  jest
    .mocked(fake.client.write)
    .mock.calls.filter(([command]) => command.name === 'brief.markPlayed')
    .map(([, args]) => args);

test('[F5.2] the brief of the day: its parts as chapters and its transcript, from the right', async () => {
  await open('ar-EG', [briefRow('ar')]);
  await screen.findByTestId('brief-player');
  expect(screen.getByRole('button', { name: 'صباح الخير 0:00' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'أهم 3 حاجات 0:08' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'سؤال 0:16' })).toBeTruthy();
  const text = screen.getByTestId('brief-text-0');
  expect(text).toHaveTextContent('صباح الخير يا سامي. النهارده الحد.');
  expect(text).toHaveStyle({ writingDirection: 'rtl' });
  // Nothing is lit before it plays.
  expect(screen.queryByTestId('brief-lit')).toBeNull();
});

test('[F5.2] play marks the brief played, and the highlight follows the audio', async () => {
  const fake = await open('ar-EG', [briefRow('ar')]);
  await screen.findByTestId('brief-player');
  await load();
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'تشغيل' })));
  expect(mockSound.play).toHaveBeenCalledTimes(1);
  // The first play is `played_at`, even with nothing heard yet.
  expect(reports(fake)).toEqual([{ id: BRIEF_ID, listened_ms: 0 }]);
  expect(screen.getByRole('button', { name: 'إيقاف مؤقت' })).toBeTruthy();
  expect(screen.getByTestId('brief-lit')).toHaveTextContent('صباح الخير يا سامي.');

  // The first sentence has 19 of the part's 33 letters, so it is read until about 4.6 s of its 8.
  await sounds({ positionMs: 4_250 });
  expect(screen.getByTestId('brief-lit')).toHaveTextContent('صباح الخير يا سامي.');
  await sounds({ positionMs: 5_000 });
  expect(screen.getByTestId('brief-lit')).toHaveTextContent('النهارده الحد.');
  // The times are for the eye; screen readers hear the bar's "0:05 من 0:24".
  expect(screen.getByTestId('brief-elapsed', { includeHiddenElements: true })).toHaveTextContent(
    '0:05',
  );
  expect(screen.getByRole('progressbar')).toHaveProp('aria-valuetext', '0:05 من 0:24');

  // Played on into the next part: that is written, with what was heard.
  for (const ms of [6_000, 8_000, 9_000]) {
    await sounds({ positionMs: ms });
  }
  expect(screen.getByTestId('brief-lit')).toHaveTextContent('أهم حاجة تكلّم المورد.');
  expect(
    within(screen.getByTestId('brief-chapter-1')).getByRole('button', {
      name: 'أهم 3 حاجات 0:08',
    }),
  ).toHaveProp('aria-current', true);
  expect(reports(fake).at(-1)).toEqual({ id: BRIEF_ID, listened_ms: 8_000 });

  await act(() => fireEvent.press(screen.getByRole('button', { name: 'إيقاف مؤقت' })));
  expect(mockSound.pause).toHaveBeenCalledTimes(1);
  expect(reports(fake).at(-1)).toEqual({ id: BRIEF_ID, listened_ms: 9_000 });
});

test('[F5.2] resumes a little before where any device stopped', async () => {
  await open('ar-EG', [
    briefRow('ar', { listened_ms: 12_000, played_at: '2027-01-03T06:00:00.000Z' }),
  ]);
  await screen.findByTestId('brief-player');
  expect(mockSound.seekTo).not.toHaveBeenCalled();
  await load();
  expect(mockSound.seekTo).toHaveBeenCalledWith(10_000);
  expect(mockSound.play).not.toHaveBeenCalled();
  // Nothing is lit before it plays, also where it resumes.
  expect(screen.queryByTestId('brief-lit')).toBeNull();
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'تشغيل' })));
  expect(screen.getByTestId('brief-lit')).toHaveTextContent('أهم حاجة تكلّم المورد.');
});

test('[F5.2] opening a brief and leaving it without playing writes nothing', async () => {
  const fake = await open('ar-EG', [briefRow('ar')]);
  await screen.findByTestId('brief-player');
  await load();
  await fake.shown.unmount();
  expect(reports(fake)).toEqual([]);
});

test('[F5.2] «رد» on a brief that was not played does not mark it played', async () => {
  const fake = await open('ar-EG', [briefRow('ar')]);
  await screen.findByTestId('brief-player');
  await load();
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'رد' })));
  expect(replyToBrief).toHaveBeenCalledTimes(1);
  expect(reports(fake)).toEqual([]);
});

test('[F5.2] a skip while playing is not heard, and writes no chapter it jumped over', async () => {
  const fake = await open('ar-EG', [briefRow('ar')]);
  await screen.findByTestId('brief-player');
  await load();
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'تشغيل' })));
  await sounds({ positionMs: 1_000 });
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'الجزء التالي' })));
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'الجزء التالي' })));
  // Where the skips landed was not heard: pausing there writes what was played before them.
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'إيقاف مؤقت' })));
  expect(reports(fake)).toEqual([
    { id: BRIEF_ID, listened_ms: 0 },
    { id: BRIEF_ID, listened_ms: 1_000 },
  ]);
  // Playing on from there is heard.
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'تشغيل' })));
  await sounds({ positionMs: 16_250 });
  await sounds({ positionMs: 16_500 });
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'إيقاف مؤقت' })));
  expect(reports(fake).at(-1)).toEqual({ id: BRIEF_ID, listened_ms: 16_500 });
});

test('[F5.2] a finished brief starts again from the beginning', async () => {
  await open('ar-EG', [
    briefRow('ar', { listened_ms: 24_000, played_at: '2027-01-03T06:00:00.000Z' }),
  ]);
  await screen.findByTestId('brief-player');
  await load();
  expect(mockSound.seekTo).not.toHaveBeenCalled();
});

test('[F5.2] a skip goes to the next or previous part, and a chapter to its start', async () => {
  const fake = await open('ar-EG', [briefRow('ar')]);
  await screen.findByTestId('brief-player');
  await load();
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'الجزء التالي' })));
  expect(mockSound.seekTo).toHaveBeenLastCalledWith(8_000);
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'الجزء التالي' })));
  expect(mockSound.seekTo).toHaveBeenLastCalledWith(16_000);
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'الجزء السابق' })));
  expect(mockSound.seekTo).toHaveBeenLastCalledWith(8_000);
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'صباح الخير 0:00' })));
  expect(mockSound.seekTo).toHaveBeenLastCalledWith(0);
  // Skipping is not hearing: nothing was played, so nothing is written.
  expect(reports(fake)).toEqual([]);
});

test('[F5.2] the speed: 1×, 1.25× and 1.5×', async () => {
  await open('ar-EG', [briefRow('ar')]);
  await screen.findByTestId('brief-player');
  const speeds = within(screen.getByTestId('brief-speed'));
  expect(speeds.getByRole('radio', { name: '1×' })).toBeChecked();
  await act(() => fireEvent.press(speeds.getByRole('radio', { name: '1.5×' })));
  expect(mockSound.setSpeed).toHaveBeenCalledWith(1.5);
  expect(speeds.getByRole('radio', { name: '1.5×' })).toBeChecked();
  await act(() => fireEvent.press(speeds.getByRole('radio', { name: '1.25×' })));
  expect(mockSound.setSpeed).toHaveBeenLastCalledWith(1.25);
});

test('[F5.2] autoplay=1 of the notification starts it without a tap', async () => {
  const fake = await open('ar-EG', [briefRow('ar')], '/brief/today?autoplay=1');
  await screen.findByTestId('brief-player');
  expect(mockSound.play).not.toHaveBeenCalled();
  await load();
  expect(mockSound.play).toHaveBeenCalledTimes(1);
  expect(reports(fake)).toEqual([{ id: BRIEF_ID, listened_ms: 0 }]);
});

test('[F5.2] the end of the brief is written as heard to its end', async () => {
  const fake = await open('ar-EG', [briefRow('ar')]);
  await screen.findByTestId('brief-player');
  await load();
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'تشغيل' })));
  await sounds({ positionMs: 24_000, isPlaying: false, didFinish: true });
  expect(reports(fake).at(-1)).toEqual({ id: BRIEF_ID, listened_ms: 24_000 });
});

test('[F5.2] «رد» pauses the brief and hands over to capture', async () => {
  await open('ar-EG', [briefRow('ar')]);
  await screen.findByTestId('brief-player');
  await load();
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'تشغيل' })));
  await act(() => fireEvent.press(screen.getByRole('button', { name: 'رد' })));
  expect(mockSound.pause).toHaveBeenCalled();
  expect(replyToBrief).toHaveBeenCalledTimes(1);
});

test('[F5.2] a text-only brief: the transcript and why, no controls, and it counts as read', async () => {
  const fake = await open('ar-EG', [
    briefRow('ar', { status: 'text_only', audio_object_key: null, duration_ms: null }),
  ]);
  await screen.findByTestId('brief-player');
  expect(screen.getByTestId('brief-notice')).toHaveTextContent(
    'الملخص مكتوب النهارده، من غير صوت.',
  );
  expect(screen.queryByRole('button', { name: 'تشغيل' })).toBeNull();
  expect(screen.getByTestId('brief-text-2')).toHaveTextContent('تحب نبدأ بإيه؟');
  expect(screen.getByRole('button', { name: 'رد' })).toBeTruthy();
  expect(reports(fake)).toEqual([{ id: BRIEF_ID, listened_ms: 0 }]);
});

test('[F5.2] audio that will not play leaves the transcript', async () => {
  await open('ar-EG', [briefRow('ar')]);
  await screen.findByTestId('brief-player');
  await sounds({ error: 'Playback error (code 4)' });
  expect(screen.getByTestId('brief-notice')).toHaveTextContent('الصوت مش شغّال. النص موجود تحت.');
  expect(screen.queryByRole('button', { name: 'تشغيل' })).toBeNull();
});

test.each([
  ['scheduled', 'ملخص النهارده لسه بيتجهز.'],
  ['synthesizing', 'ملخص النهارده لسه بيتجهز.'],
  ['failed', 'معرفناش نجهّز ملخص اليوم ده.'],
])('[F5.2] a %s brief says why there is nothing to play', async (status, words) => {
  await open('ar-EG', [briefRow('ar', { status, audio_object_key: null, script: null })]);
  expect(await screen.findByTestId('brief-waiting')).toHaveTextContent(words);
  expect(screen.queryByTestId('brief-player')).toBeNull();
});

test('[F5.2] a day without a brief shows the empty state, which leads to Today', async () => {
  await open('ar-EG', []);
  const empty = await screen.findByTestId('empty-brief');
  expect(within(empty).getByText('مفيش ملخص لليوم ده.')).toBeTruthy();
  expect(within(empty).getByRole('button', { name: 'النهارده' })).toBeTruthy();
});

test('[F5.2] a link with no day is the empty state too', async () => {
  await open('ar-EG', [briefRow('ar')], '/brief/yesterday');
  expect(await screen.findByTestId('empty-brief')).toBeTruthy();
});

test('[F5.2] in English: English words, the transcript from the left', async () => {
  await open('en-US', [briefRow('en')]);
  await screen.findByTestId('brief-player');
  expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Top 3 0:08' })).toBeTruthy();
  expect(screen.getByTestId('brief-text-0')).toHaveStyle({ writingDirection: 'ltr' });
});

test('[F5.2] an Arabic brief in the English interface still reads from the right', async () => {
  await open('en-US', [briefRow('ar')]);
  await screen.findByTestId('brief-player');
  expect(screen.getByRole('button', { name: 'Top 3 0:08' })).toBeTruthy();
  expect(screen.getByTestId('brief-text-0')).toHaveStyle({ writingDirection: 'rtl' });
});
