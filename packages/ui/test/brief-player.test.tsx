// SPDX-License-Identifier: AGPL-3.0-only
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { BriefPlayer, type BriefPlayerProps } from '../src/brief.js';
import { COLORS } from '../src/index.js';
import { show } from './show.js';

afterEach(cleanup);

const TEXTS = {
  player: 'مشغّل الملخص',
  play: 'تشغيل',
  pause: 'إيقاف مؤقت',
  previous: 'الجزء السابق',
  next: 'الجزء التالي',
  speed: 'السرعة',
  position: '0:40 من 1:58',
  transcript: 'النص',
  reply: 'رد',
};

const CHAPTERS = [
  {
    title: 'صباح الخير',

    startMs: 0,
    sentences: ['صباح الخير.', 'النهارده الحد.'],
  },
  {
    title: 'أهم 3 حاجات',

    startMs: 65_000,
    sentences: ['كلّم المورد.'],
  },
];

function player(props: Partial<BriefPlayerProps> = {}, direction: 'rtl' | 'ltr' = 'rtl') {
  const handlers = {
    onPlayPause: vi.fn(),
    onSkip: vi.fn(),
    onSpeed: vi.fn(),
    onChapter: vi.fn(),
    onReply: vi.fn(),
  };
  const all = {
    chapters: CHAPTERS,
    place: { chapter: 0, sentence: 1 },
    positionMs: 40_000,
    durationMs: 118_000,
    isPlaying: false,
    hasAudio: true,
    speed: 1,
    speeds: [
      { value: 1, label: '1×' },
      { value: 1.25, label: '1.25×' },
      { value: 1.5, label: '1.5×' },
    ],
    transcriptDirection: 'rtl',
    texts: TEXTS,
    ...handlers,
    ...props,
  } satisfies BriefPlayerProps;
  show(<BriefPlayer {...all} />, direction);
  return all;
}

test('[F5.2] play and pause are one button that says what it does', () => {
  const { onPlayPause } = player();
  fireEvent.click(screen.getByRole('button', { name: 'تشغيل' }));
  expect(onPlayPause).toHaveBeenCalledTimes(1);
  cleanup();
  player({ isPlaying: true });
  expect(screen.getByRole('button', { name: 'إيقاف مؤقت' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'تشغيل' })).toBeNull();
});

test('[F5.2] the previous and next part', () => {
  const { onSkip } = player();
  fireEvent.click(screen.getByRole('button', { name: 'الجزء التالي' }));
  fireEvent.click(screen.getByRole('button', { name: 'الجزء السابق' }));
  expect(onSkip).toHaveBeenNthCalledWith(1, 'next');
  expect(onSkip).toHaveBeenNthCalledWith(2, 'previous');
});

test('[F5.2] the speeds are one choice, with the current one checked', () => {
  const { onSpeed } = player({ speed: 1.25 });
  const group = screen.getByRole('radiogroup', { name: 'السرعة' });
  expect(within(group).getByRole('radio', { name: '1.25×' }).getAttribute('aria-checked')).toBe(
    'true',
  );
  fireEvent.click(within(group).getByRole('radio', { name: '1.5×' }));
  expect(onSpeed).toHaveBeenCalledWith(1.5);
});

test('[F5.2] where the audio is: the times in Western digits or the reader’s, and the bar', () => {
  player();
  expect(screen.getByTestId('brief-elapsed').textContent).toBe('0:40');
  expect(screen.getByTestId('brief-duration').textContent).toBe('1:58');
  const bar = screen.getByRole('progressbar', { name: TEXTS.position });
  expect(bar.getAttribute('aria-valuenow')).toBe('40');
  expect(bar.getAttribute('aria-valuemax')).toBe('118');
  cleanup();
  player({ numerals: 'arab' });
  expect(screen.getByTestId('brief-elapsed').textContent).toBe('٠:٤٠');
  expect(screen.getByTestId('brief-chapter-go-1').textContent).toContain('١:٠٥');
});

test('[F5.2] each part is a chapter that goes to its start, and the one being read is current', () => {
  const { onChapter } = player();
  const first = screen.getByTestId('brief-chapter-go-0');
  const second = screen.getByTestId('brief-chapter-go-1');
  expect(first.getAttribute('aria-current')).toBe('true');
  expect(second.getAttribute('aria-current')).not.toBe('true');
  fireEvent.click(second);
  expect(onChapter).toHaveBeenCalledWith(1);
});

test('[F5.2] the sentence being read is lit, in the colours of the accent', () => {
  player();
  const lit = screen.getByTestId('brief-lit');
  expect(lit.textContent?.trim()).toBe('النهارده الحد.');
  expect(getComputedStyle(lit).backgroundColor).toBe(hex(COLORS.light.accent));
  // Only one sentence is lit.
  expect(screen.getAllByTestId('brief-lit')).toHaveLength(1);
});

test('[F5.2] nothing is lit before the brief is played', () => {
  player({ place: { chapter: -1, sentence: -1 } });
  expect(screen.queryByTestId('brief-lit')).toBeNull();
});

test('[F5.2] an Arabic transcript reads from the right also in the English interface, and the reverse', () => {
  player({}, 'ltr');
  expect(getComputedStyle(screen.getByTestId('brief-text-0')).direction).toBe('rtl');
  cleanup();
  player({ transcriptDirection: 'ltr' }, 'rtl');
  expect(getComputedStyle(screen.getByTestId('brief-text-0')).direction).toBe('ltr');
});

test('[F5.2] the buttons of sound and the time keep their places in Arabic', () => {
  player({}, 'rtl');
  expect(getComputedStyle(screen.getByTestId('brief-progress').parentElement!).direction).toBe(
    'ltr',
  );
  expect(getComputedStyle(screen.getByTestId('brief-play').parentElement!).direction).toBe('ltr');
});

test('[F5.2] «رد» replies, and is not shown while replying is not possible', () => {
  const { onReply } = player();
  fireEvent.click(screen.getByRole('button', { name: 'رد' }));
  expect(onReply).toHaveBeenCalledTimes(1);
  cleanup();
  player({ onReply: undefined });
  expect(screen.queryByRole('button', { name: 'رد' })).toBeNull();
});

test('[F5.2] without audio: the transcript, the reason and «رد», but no controls', () => {
  player({ hasAudio: false, notice: 'الصوت لسه مش على الجهاز ده.' });
  expect(screen.queryByRole('button', { name: 'تشغيل' })).toBeNull();
  expect(screen.queryByRole('radiogroup')).toBeNull();
  expect(screen.getByTestId('brief-notice').textContent).toBe('الصوت لسه مش على الجهاز ده.');
  expect(screen.getByRole('button', { name: 'رد' })).toBeTruthy();
  expect(screen.getByTestId('brief-text-1').textContent).toBe('كلّم المورد.');
});

test('the player is a named region', () => {
  player();
  expect(screen.getByRole('region', { name: TEXTS.player })).toBeTruthy();
});

/** `getComputedStyle` gives colours as rgb(). */
function hex(color: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  return `rgb(${String(r)}, ${String(g)}, ${String(b)})`;
}
