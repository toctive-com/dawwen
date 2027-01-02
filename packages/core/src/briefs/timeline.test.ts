// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { BRIEF_LISTENED_MAX } from './row.js';
import {
  BRIEF_JUMP_MS,
  BRIEF_RESTART_WINDOW_MS,
  BRIEF_RESUME_BACK_MS,
  BRIEF_SPEEDS,
  briefHeard,
  briefListenedMs,
  briefPlaceAt,
  briefResumeAt,
  briefSections,
  briefSentencesOf,
  briefSkipTarget,
  briefTimeline,
  isBriefSpeed,
} from './timeline.js';

/** Made-up sections, with the Arabic and the English of a brief. */
const SCRIPT = {
  sections: [
    { kind: 'greeting', text: 'صباح الخير يا سامي. النهارده الحد.', refs: [] },
    { kind: 'top3', text: 'أهم حاجة: كلّم المورد.', refs: ['01900000-0000-7000-8000-000000000001'] },
    { kind: 'question', text: 'تحب نبدأ بإيه؟', refs: [] },
  ],
};

describe('[F5.2] the sections of a brief', () => {
  test('reads the sections of the script', () => {
    expect(briefSections(SCRIPT).map((section) => section.kind)).toEqual([
      'greeting',
      'top3',
      'question',
    ]);
  });

  test.each([null, undefined, 'text', 3, {}, { sections: 'x' }, { sections: null }])(
    'a script it cannot read has no sections: %j',
    (script) => {
      expect(briefSections(script)).toEqual([]);
    },
  );

  test('leaves out a section it cannot read or that says nothing, and keeps the others', () => {
    const script = {
      sections: [
        { kind: 'greeting', text: 'Good morning.' },
        { kind: 'risk' },
        { text: 'no kind' },
        { kind: 'weather', text: '   ' },
        'text',
        { kind: 'question', text: 'Where do we start?', refs: [], start_ms: -5 },
        { kind: 'question', text: 'Where do we start?' },
      ],
    };
    expect(briefSections(script)).toEqual([
      { kind: 'greeting', text: 'Good morning.', refs: [] },
      { kind: 'question', text: 'Where do we start?', refs: [] },
    ]);
  });
});

describe('[F5.2] sentences', () => {
  test('ends a sentence at . ! ? ؟ and … before a space', () => {
    expect(briefSentencesOf('صباح الخير! النهارده الحد. عندك إيه؟ يلا… Go on')).toEqual([
      'صباح الخير!',
      'النهارده الحد.',
      'عندك إيه؟',
      'يلا…',
      'Go on',
    ]);
  });

  test('keeps numbers and amounts whole', () => {
    expect(briefSentencesOf('Revenue is 3.5k. Pay EGP 1.500 today.')).toEqual([
      'Revenue is 3.5k.',
      'Pay EGP 1.500 today.',
    ]);
  });

  test('keeps a run of marks with its sentence', () => {
    expect(briefSentencesOf('بجد؟! أيوه')).toEqual(['بجد؟!', 'أيوه']);
  });
});

describe('[F5.2] chapters', () => {
  test('without times, shares the audio by the length of the text', () => {
    const chapters = briefTimeline(SCRIPT, 60_000);
    expect(chapters.map((chapter) => chapter.kind)).toEqual(['greeting', 'top3', 'question']);
    expect(chapters[0]?.startMs).toBe(0);
    expect(chapters.at(-1)?.endMs).toBe(60_000);
    // Each chapter starts where the one before ended, and a longer text takes longer.
    for (let index = 1; index < chapters.length; index += 1) {
      expect(chapters[index]?.startMs).toBe(chapters[index - 1]?.endMs);
    }
    const length = (index: number) =>
      (chapters[index]?.endMs ?? 0) - (chapters[index]?.startMs ?? 0);
    expect(length(0)).toBeGreaterThan(length(2));
  });

  test("uses the script's own times when every section has one", () => {
    const timed = {
      sections: SCRIPT.sections.map((section, index) => ({
        ...section,
        start_ms: [200, 9_000, 50_000][index],
      })),
    };
    const chapters = briefTimeline(timed, 60_000);
    expect(chapters.map(({ startMs, endMs }) => [startMs, endMs])).toEqual([
      [0, 9_000],
      [9_000, 50_000],
      [50_000, 60_000],
    ]);
  });

  test.each([
    ['one missing', [0, undefined, 50_000]],
    ['going back', [0, 50_000, 9_000]],
    ['past the end', [0, 9_000, 70_000]],
  ])('falls back to the length of the text with times %s', (_, starts) => {
    const timed = {
      sections: SCRIPT.sections.map((section, index) => ({
        ...section,
        ...(starts[index] !== undefined && { start_ms: starts[index] }),
      })),
    };
    expect(briefTimeline(timed, 60_000)).toEqual(briefTimeline(SCRIPT, 60_000));
  });

  test("a chapter's sentences share its time", () => {
    const [greeting] = briefTimeline(SCRIPT, 60_000);
    expect(greeting?.sentences.map((sentence) => sentence.text)).toEqual([
      'صباح الخير يا سامي.',
      'النهارده الحد.',
    ]);
    expect(greeting?.sentences[0]?.startMs).toBe(greeting?.startMs);
    expect(greeting?.sentences.at(-1)?.endMs).toBe(greeting?.endMs);
  });

  test('a kind this build does not know is an unnamed chapter', () => {
    const chapters = briefTimeline({ sections: [{ kind: 'horoscope', text: 'Hi.' }] }, 1_000);
    expect(chapters[0]?.kind).toBeNull();
  });

  test('without a duration, every chapter is at 0', () => {
    for (const duration of [null, 0, -1]) {
      const chapters = briefTimeline(SCRIPT, duration);
      expect(chapters).toHaveLength(3);
      expect(chapters.every(({ startMs, endMs }) => startMs === 0 && endMs === 0)).toBe(true);
    }
  });
});

describe('[F5.2] the highlight follows the audio', () => {
  const chapters = briefTimeline(
    {
      sections: [
        { kind: 'greeting', text: 'One. Two.', start_ms: 0 },
        { kind: 'risk', text: 'Three.', start_ms: 10_000 },
      ],
    },
    20_000,
  );

  test.each([
    [0, 0, 0],
    [4_999, 0, 0],
    [5_000, 0, 1],
    [9_999, 0, 1],
    [10_000, 1, 0],
    [19_999, 1, 0],
    // After the end the last sentence stays lit.
    [25_000, 1, 0],
    // A position before the start, which a seek can report, lights the first.
    [-10, 0, 0],
  ])('at %i ms it is chapter %i, sentence %i', (ms, chapter, sentence) => {
    expect(briefPlaceAt(chapters, ms)).toEqual({ chapter, sentence });
  });

  test('without a duration every chapter starts at 0, and the first is the one being read', () => {
    const untimed = briefTimeline(SCRIPT, null);
    expect(briefPlaceAt(untimed, 0)).toEqual({ chapter: 0, sentence: 0 });
    expect(briefPlaceAt(untimed, 5_000)).toEqual({ chapter: 0, sentence: 0 });
  });

  test('a brief without chapters lights nothing', () => {
    expect(briefPlaceAt([], 1_000)).toEqual({ chapter: -1, sentence: -1 });
  });
});

describe('[F5.2] skipping a chapter', () => {
  const chapters = briefTimeline(
    {
      sections: [
        { kind: 'greeting', text: 'A.', start_ms: 0 },
        { kind: 'top3', text: 'B.', start_ms: 10_000 },
        { kind: 'risk', text: 'C.', start_ms: 20_000 },
      ],
    },
    30_000,
  );

  test('next goes to the start of the next chapter, and after the last to the end', () => {
    expect(briefSkipTarget(chapters, 2_000, 'next', 30_000)).toBe(10_000);
    expect(briefSkipTarget(chapters, 10_000, 'next', 30_000)).toBe(20_000);
    expect(briefSkipTarget(chapters, 25_000, 'next', 30_000)).toBe(30_000);
  });

  test('previous goes to the start of this chapter, or of the one before when it has only just started', () => {
    expect(briefSkipTarget(chapters, 10_000 + BRIEF_RESTART_WINDOW_MS, 'previous', 30_000)).toBe(
      10_000,
    );
    expect(briefSkipTarget(chapters, 11_000, 'previous', 30_000)).toBe(0);
    // The first chapter has none before it.
    expect(briefSkipTarget(chapters, 1_000, 'previous', 30_000)).toBe(0);
  });

  test('a brief without chapters skips to its ends', () => {
    expect(briefSkipTarget([], 5_000, 'next', 30_000)).toBe(30_000);
    expect(briefSkipTarget([], 5_000, 'previous', 30_000)).toBe(0);
  });
});

describe('[F5.2] speed', () => {
  test('1×, 1.25× and 1.5×', () => {
    expect(BRIEF_SPEEDS).toEqual([1, 1.25, 1.5]);
    expect(isBriefSpeed(1.25)).toBe(true);
    expect(isBriefSpeed(2)).toBe(false);
    expect(isBriefSpeed('1')).toBe(false);
  });
});

describe('[F5.2] resume', () => {
  test('a new brief starts at the beginning', () => {
    expect(briefResumeAt(0, 120_000)).toBe(0);
  });

  test('starts a little before where the owner stopped', () => {
    expect(briefResumeAt(40_000, 120_000)).toBe(40_000 - BRIEF_RESUME_BACK_MS);
    expect(briefResumeAt(1_000, 120_000)).toBe(0);
  });

  test('a finished brief starts again from the beginning', () => {
    expect(briefResumeAt(120_000, 120_000)).toBe(0);
    expect(briefResumeAt(119_000, 120_000)).toBe(0);
    // More than the audio, as a slower replay on another device can report.
    expect(briefResumeAt(500_000, 120_000)).toBe(0);
  });

  test('without a duration it trusts the position', () => {
    expect(briefResumeAt(40_000, null)).toBe(40_000 - BRIEF_RESUME_BACK_MS);
  });

  test('reports whole milliseconds that brief.markPlayed accepts', () => {
    expect(briefListenedMs(1_234.9)).toBe(1_234);
    expect(briefListenedMs(-5)).toBe(0);
    expect(briefListenedMs(Number.NaN)).toBe(0);
    expect(briefListenedMs(BRIEF_LISTENED_MAX + 10)).toBe(BRIEF_LISTENED_MAX);
  });
});

describe('[F5.2] what was heard', () => {
  test('grows while the audio plays on', () => {
    expect(briefHeard(10_000, 10_000, 10_250, true)).toBe(10_250);
    // At 1.5× a report a second apart moves 1.5 s.
    expect(briefHeard(10_000, 10_000, 11_500, true)).toBe(11_500);
  });

  test('not while paused, nor with a jump forward, nor going back', () => {
    expect(briefHeard(10_000, 10_000, 10_250, false)).toBe(10_000);
    expect(briefHeard(10_000, 10_000, 10_000 + BRIEF_JUMP_MS + 1, true)).toBe(10_000);
    expect(briefHeard(10_000, 10_000, 2_000, true)).toBe(10_000);
  });

  test('listening again before the furthest moment keeps the furthest', () => {
    expect(briefHeard(60_000, 2_000, 2_250, true)).toBe(60_000);
  });
});
