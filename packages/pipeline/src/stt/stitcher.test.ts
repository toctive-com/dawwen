// SPDX-License-Identifier: AGPL-3.0-only
// Synthetic overlaps: one made-up transcript is cut into chunk transcripts that repeat a few words around each cut,
// the way two STT requests over overlapping audio do, then stitched back.
import { describe, expect, test } from 'vitest';
import { stitchTranscripts, type StitchPart } from './stitcher.js';

const SCRIPT = [
  'عندي meeting مع الـ supplier بتاع التغليف بكرة الساعة 11 الصبح',
  'وبعدين لازم أكلم المحاسب عشان فاتورة الشهر اللي فات',
  'وفكرني أبعت الـ report لأحمد قبل يوم الخميس',
  'ومحتاجين نطلب كراتين جديدة للمطعم عشان المخزن قرب يخلص',
  'والـ website محتاج review قبل الإطلاق الأسبوع الجاي',
  'وأخيرا نحجز ترابيزة للعشا يوم الجمعة الساعة 8',
].join(' ');
const WORDS = SCRIPT.split(' ');

/** A deterministic PRNG so each "random" case is reproducible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1_664_525) + 1_013_904_223) >>> 0;
    return s / 4_294_967_296;
  };
}

/** Spelling the second request may use for the same audio: hamza, alef maqsura, ta marbuta, harakat, punctuation. */
const VARIANTS: Record<string, string> = {
  أكلم: 'اكلم',
  أبعت: 'ابعت',
  لأحمد: 'لاحمد',
  الإطلاق: 'الاطلاق',
  الجاي: 'الجاى،',
  جديدة: 'جديده',
  meeting: 'Meeting',
  الشهر: 'الشَّهر',
  website: 'Website',
};

interface Cut {
  /** Index of the first word after the cut. */
  at: number;
  /** Words both chunks heard around the cut. */
  before: number;
  after: number;
}

/**
 * Chunk transcripts of `WORDS` cut at `cuts`: chunk i hears `after` words past its cut and ends on a truncated
 * fragment; chunk i + 1 starts `before` words ahead of the cut on a fragment and spells the shared words its own way.
 */
function chunksOf(cuts: Cut[], { fragments = true, variants = true } = {}): StitchPart[] {
  return [...cuts, undefined].map((cut, i) => {
    const prev = cuts[i - 1];
    const from = prev ? prev.at - prev.before : 0;
    const to = cut ? cut.at + cut.after : WORDS.length;
    const shared = prev ? prev.before + prev.after : 0;
    const words = WORDS.slice(from, to).map((w, j) =>
      variants && j < shared ? (VARIANTS[w] ?? w) : w,
    );
    if (fragments && prev) words.unshift('رد');
    if (fragments && cut) words.push('الـمو');
    return part(i, words);
  });
}

function part(ix: number, words: string[], overlapMs = 1_500): StitchPart {
  return {
    chunk: {
      ix,
      startMs: ix * 100_000,
      endMs: ix * 100_000 + 101_500,
      overlapMs: ix === 0 ? 0 : overlapMs,
    },
    transcript: { text: words.join(' '), segments: [] },
  };
}

describe('stitchTranscripts', () => {
  test('one chunk is returned as is', () => {
    const result = stitchTranscripts([part(0, WORDS)]);
    expect(result.text).toBe(SCRIPT);
    expect(result.joins).toEqual([]);
  });

  test('an exact overlap is kept once', () => {
    const parts = chunksOf([{ at: 20, before: 2, after: 2 }], {
      fragments: false,
      variants: false,
    });
    const result = stitchTranscripts(parts);
    expect(result.text).toBe(SCRIPT);
    expect(result.joins).toEqual([{ ix: 1, method: 'overlap', droppedTokens: 4 }]);
  });

  test('cut-edge fragments on both sides are dropped', () => {
    const result = stitchTranscripts(
      chunksOf([{ at: 20, before: 2, after: 2 }], { variants: false }),
    );
    expect(result.text).toBe(SCRIPT);
  });

  test('the overlap matches across spelling variants after the Arabic fold, keeping the earlier spelling', () => {
    // Cut inside "وفكرني أبعت الـ report لأحمد": the next chunk writes ابعت / لاحمد.
    const at = WORDS.indexOf('الـ', WORDS.indexOf('أبعت'));
    const result = stitchTranscripts(chunksOf([{ at, before: 2, after: 2 }]));
    expect(result.text).toBe(SCRIPT);
  });

  test('English words match whatever their case', () => {
    const at = WORDS.indexOf('محتاج');
    const result = stitchTranscripts(chunksOf([{ at, before: 2, after: 1 }]));
    expect(result.text).toBe(SCRIPT);
  });

  test('many chunks with random cuts and overlaps reassemble the script (200 seeds)', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const next = rng(seed);
      const cuts: Cut[] = [];
      let at = 4 + Math.floor(next() * 6);
      while (at < WORDS.length - 6) {
        cuts.push({ at, before: 1 + Math.floor(next() * 3), after: 1 + Math.floor(next() * 3) });
        at += 8 + Math.floor(next() * 8);
      }
      const result = stitchTranscripts(
        chunksOf(cuts, { fragments: next() < 0.7, variants: next() < 0.7 }),
      );
      expect(result.text, `seed ${seed}`).toBe(SCRIPT);
      expect(result.joins.every((j) => j.method === 'overlap')).toBe(true);
    }
  });

  test('a 15 s meeting overlap (≈ 40 shared words) is kept once', () => {
    const parts = chunksOf([{ at: 30, before: 20, after: 20 }], { variants: false }).map((p) => ({
      ...p,
      chunk: { ...p.chunk, overlapMs: p.chunk.ix === 0 ? 0 : 15_000 },
    }));
    expect(stitchTranscripts(parts).text).toBe(SCRIPT);
  });

  test('a repeated phrase earlier in the chunk does not pull the join back', () => {
    // "الساعة" appears twice; the overlap is the second "يوم الجمعة الساعة".
    const words = [
      'يوم',
      'الخميس',
      'الساعة',
      '3',
      'وبعدها',
      'يوم',
      'الجمعة',
      'الساعة',
      '8',
      'بالليل',
    ];
    const result = stitchTranscripts([part(0, words.slice(0, 8)), part(1, words.slice(5))]);
    expect(result.text).toBe(words.join(' '));
  });

  test('a single shared word is chance, not an overlap: joined as is and reported', () => {
    const result = stitchTranscripts([
      part(0, ['خلصنا', 'الشغل', 'و']),
      part(1, ['و', 'روحنا', 'البيت']),
    ]);
    expect(result.text).toBe('خلصنا الشغل و و روحنا البيت');
    expect(result.joins).toEqual([{ ix: 1, method: 'concat', droppedTokens: 0 }]);
  });

  test('no overlap audio means no alignment', () => {
    const result = stitchTranscripts([part(0, ['أ', 'ب', 'ج']), part(1, ['ب', 'ج', 'د'], 0)]);
    expect(result.text).toBe('أ ب ج ب ج د');
    expect(result.joins[0]?.method).toBe('concat');
  });

  test('a missing chunk is a gap: the parts around it are not aligned', () => {
    const result = stitchTranscripts([
      part(0, ['أول', 'جزء', 'هنا']),
      part(2, ['جزء', 'هنا', 'تالت']),
    ]);
    expect(result.text).toBe('أول جزء هنا جزء هنا تالت');
    expect(result.joins).toEqual([{ ix: 2, method: 'gap', droppedTokens: 0 }]);
    expect(result.missingChunks).toEqual([1]);
  });

  test('missing first and last chunks are reported; the first part is a leading gap', () => {
    const result = stitchTranscripts([part(1, ['جزء', 'تاني']), part(2, ['جزء', 'تالت'])], {
      chunkCount: 4,
    });
    expect(result.missingChunks).toEqual([0, 3]);
    expect(result.joins[0]).toEqual({ ix: 1, method: 'gap', droppedTokens: 0 });
    // No marker words in the text: a missing chunk must never reach cleanup or extraction as words.
    expect(result.text).toBe('جزء تاني جزء تالت');
  });

  test('nothing is missing when every chunk is there', () => {
    const parts = chunksOf([{ at: 20, before: 2, after: 2 }]);
    expect(stitchTranscripts(parts, { chunkCount: 2 }).missingChunks).toEqual([]);
  });

  test('parts are stitched in chunk order whatever order they arrive in', () => {
    const parts = chunksOf(
      [
        { at: 10, before: 2, after: 2 },
        { at: 25, before: 2, after: 2 },
      ],
      { fragments: false, variants: false },
    );
    expect(stitchTranscripts([...parts].reverse()).text).toBe(SCRIPT);
  });

  test('empty chunk transcripts are harmless', () => {
    const result = stitchTranscripts([part(0, []), part(1, ['كلام']), part(2, [])]);
    expect(result.text).toBe('كلام');
  });

  test('segments move to the recording clock and the overlap keeps each segment once', () => {
    const result = stitchTranscripts([
      {
        chunk: { ix: 0, startMs: 0, endMs: 100_000, overlapMs: 0 },
        transcript: {
          text: 'أ ب ج',
          segments: [
            { start: 0, end: 50_000, text: 'أ' },
            {
              start: 98_000,
              end: 99_500,
              text: 'ب ج',
              words: [{ start: 98_000, end: 99_000, w: 'ب' }],
            },
          ],
        },
      },
      {
        chunk: { ix: 1, startMs: 98_500, endMs: 200_000, overlapMs: 1_500 },
        transcript: {
          text: 'ب ج د',
          segments: [
            { start: 0, end: 1_000, text: 'ب ج' },
            { start: 1_500, end: 40_000, text: 'د', confidence: 0.9 },
          ],
        },
      },
    ]);
    expect(result.text).toBe('أ ب ج د');
    expect(result.segments).toEqual([
      { start: 0, end: 50_000, text: 'أ' },
      { start: 98_000, end: 99_500, text: 'ب ج', words: [{ start: 98_000, end: 99_000, w: 'ب' }] },
      { start: 100_000, end: 138_500, text: 'د', confidence: 0.9 },
    ]);
  });
});
