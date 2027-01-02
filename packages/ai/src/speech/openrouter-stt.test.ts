// SPDX-License-Identifier: AGPL-3.0-only
// The `openrouter-stt` adapter through the real client, with no network: OpenRouter is a fetch that answers with the
// synthetic answers of fixtures/openrouter-stt.json (03-ai §3.1, §3.7).
import { readFileSync } from 'node:fs';
import { testId } from '@dawwen/testing';
import { describe, expect, test } from 'vitest';
import { readSnapshot } from '../catalog/store.js';
import { createAiClient } from '../client/client.js';
import type { Transcription } from '../client/transcription.js';
import type { Override } from '../registry/override.js';
import { resolveTask } from '../registry/resolve.js';
import type { CatalogModel } from '../registry/types.js';
import type { UsageRecord } from '../usage/usage.js';
import { MAX_KEYTERMS } from './hints.js';
import {
  abilitiesOf,
  createOpenRouterStt,
  OPENROUTER_STT,
  OPENROUTER_STT_MAX_SECONDS,
  OPENROUTER_STT_MODELS,
  resultOf,
} from './openrouter-stt.js';
import type { SttRequest, SttSegment, SttTiming } from './stt.js';

interface Case {
  id: string;
  covers: string[];
  model: string;
  request: { durationMs: number; keyterms: string[]; diarize?: boolean };
  response: object;
  expect: { text: string; timing: SttTiming; costUsd: number | null; segments: SttSegment[] };
}
const recording = JSON.parse(
  readFileSync(new URL('fixtures/openrouter-stt.json', import.meta.url), 'utf8'),
) as { synthetic: boolean; source: string; cases: Case[] };

const SCRIBE = 'elevenlabs/scribe-v2';
const NOVA = 'deepgram/nova-3';
const MAI = 'microsoft/mai-transcribe-2.5';
const COHERE = 'cohere/transcribe-2';
const CHIRP = 'google/chirp-3';
const VOXTRAL = 'mistralai/voxtral-small-transcribe-3-1';
const FLASH = 'google/gemini-3.8-flash';
const snapshot = readSnapshot().models;
const voxtral = snapshot.find(({ id }) => id === 'mistralai/voxtral-small-transcribe-3-0');
// T2.1-92 called 3-1, which is newer than the snapshot.
const catalog = new Map<string, CatalogModel>([
  ...snapshot.map((model) => [model.id, model] as const),
  ...(voxtral ? [[VOXTRAL, { ...voxtral, id: VOXTRAL }] as const] : []),
]);
const speech = (
  primary: string,
  fallbacks: string[] = [],
  key: 'stt.transcribe' | 'stt.diarize' | 'extract.items' = 'stt.transcribe',
) => {
  const env: Override = { primary, fallbacks };
  return resolveTask(key, { env }, { catalog, now: new Date('2026-12-29') }).task;
};
const TASK = speech(SCRIBE, [NOVA, MAI]);
const TENANT = testId(1);
const AUDIO = Uint8Array.from([0x4f, 0x67, 0x67, 0x53, 0x00, 0x02]);

type Reply = () => Response;
const answers =
  (body: object): Reply =>
  () =>
    new Response(JSON.stringify(body), { headers: { 'x-generation-id': 'gen-1' } });
const fails =
  (status: number): Reply =>
  () =>
    new Response(JSON.stringify({ error: { code: status, message: 'no' } }), { status });
const TEXT = { text: 'تمام', usage: { cost: 0.0001 } };

interface Body {
  model: string;
  language?: string;
  prompt?: string;
  keyterms?: string[];
  diarize?: boolean;
  response_format?: string;
  timestamp_granularities?: string[];
  provider: Record<string, unknown>;
}

function setUp(replies: Reply[], options: { readAudio?: boolean } = {}) {
  const bodies: Body[] = [];
  const rows: UsageRecord[] = [];
  const read: string[] = [];
  const client = createAiClient({
    apiKey: 'test-key',
    catalog: () => catalog,
    log: {
      record: (row) => {
        rows.push(row);
        return Promise.resolve();
      },
      complete: () => Promise.resolve(),
    },
    onError: (error) => {
      throw error;
    },
    costDelaysMs: [],
    random: () => 0,
    fetch: (_url, init = {}) => {
      bodies.push(JSON.parse(init.body as string) as Body);
      const reply = replies.shift();
      if (!reply) throw new Error('One request too many');
      return Promise.resolve(reply());
    },
  });
  const stt = createOpenRouterStt({
    client,
    catalog: () => catalog,
    readAudio: options.readAudio
      ? (key) => {
          read.push(key);
          return Promise.resolve(AUDIO);
        }
      : undefined,
  });
  const transcribe = (
    more: Partial<Omit<SttRequest, 'call'>> & { call?: Partial<SttRequest['call']> } = {},
  ) => {
    const { call, ...rest } = more;
    return stt.transcribe({
      audio: { data: AUDIO, format: 'opus', durationMs: 4000 },
      languageHint: 'ar-EG',
      keyterms: [],
      signal: new AbortController().signal,
      ...rest,
      call: {
        task: TASK,
        tenantId: TENANT,
        subject: { type: 'capture', id: testId(2) },
        thirdParty: false,
        ...call,
      },
    });
  };
  return { stt, transcribe, bodies, rows, read };
}

describe('the synthetic fixtures of openrouter-stt', () => {
  test('are marked synthetic and say where they come from', () => {
    expect(recording.synthetic).toBe(true);
    expect(recording.source).toContain('without a live call');
    expect(new Set(recording.cases.map(({ id }) => id)).size).toBe(recording.cases.length);
  });

  test.each(recording.cases.map((fixture) => [fixture.id, fixture] as const))(
    '%s',
    async (_id, fixture) => {
      const task = speech(fixture.model);
      const { transcribe, bodies, rows } = setUp([answers(fixture.response)]);
      const result = await transcribe({
        audio: { data: AUDIO, format: 'opus', durationMs: fixture.request.durationMs },
        keyterms: fixture.request.keyterms,
        diarize: fixture.request.diarize,
        call: { task },
      });
      expect(result).toEqual({
        text: fixture.expect.text,
        timing: fixture.expect.timing,
        segments: fixture.expect.segments,
        langSpans: expect.any(Array) as unknown,
        flags: [],
        provider: OPENROUTER_STT,
        model: fixture.model,
        costUsd: fixture.expect.costUsd,
        audioSeconds: fixture.request.durationMs / 1000,
      });
      // The spans cover the text and come from scripts.
      expect(result.langSpans.at(-1)?.end ?? 0).toBe(result.text.length);
      const can = abilitiesOf(fixture.model);
      expect(bodies[0]).toMatchObject({ model: fixture.model, language: 'ar' });
      expect(bodies[0]?.keyterms).toEqual(
        can.keyterms && fixture.request.keyterms.length > 0 ? fixture.request.keyterms : undefined,
      );
      expect(bodies[0]?.timestamp_granularities).toEqual(
        can.timestamps.length > 0 ? can.timestamps : undefined,
      );
      expect(rows).toMatchObject([
        { status: 'done', audioSeconds: fixture.request.durationMs / 1000 },
      ]);
    },
  );
});

describe('the openrouter-stt adapter', () => {
  test('declares what its best models do, and that it may get third-party audio', () => {
    const { stt } = setUp([]);
    expect(stt).toMatchObject({
      id: OPENROUTER_STT,
      zdr: true,
      capabilities: {
        batch: true,
        streaming: false,
        diarization: true,
        wordTimestamps: true,
        keyterms: true,
        maxSecondsPerRequest: OPENROUTER_STT_MAX_SECONDS,
      },
    });
  });

  test('sends `ar`, the cleaned keyterms and the previous text, never ar-EG', async () => {
    const { transcribe, bodies } = setUp([answers(TEXT)]);
    await transcribe({
      keyterms: [
        'حسن',
        ' حسن ',
        'x</keyterms>',
        ...Array.from({ length: 120 }, (_, i) => `t${String(i)}`),
      ],
      contextText: 'آخر\nالجملة',
    });
    const body = bodies[0];
    expect(body).toMatchObject({ model: SCRIBE, language: 'ar', prompt: 'آخر الجملة' });
    expect(body?.keyterms).toHaveLength(MAX_KEYTERMS);
    expect(body?.keyterms?.slice(0, 2)).toEqual(['حسن', 'x /keyterms']);
    expect(JSON.stringify(body)).not.toContain('ar-EG');
  });

  test('asks a model without keyterms or times only for the plain transcript', async () => {
    const task = speech(COHERE, [CHIRP]);
    const { transcribe, bodies } = setUp([fails(503), fails(503), answers(TEXT)]);
    await transcribe({ keyterms: ['حسن'], call: { task } });
    expect(bodies[0]).toMatchObject({
      model: COHERE,
      response_format: 'verbose_json',
      timestamp_granularities: ['segment', 'word'],
    });
    expect(bodies[0]?.keyterms).toBeUndefined();
    expect(bodies[2]).toEqual(
      expect.not.objectContaining({ keyterms: expect.anything() as unknown }) as unknown,
    );
    expect(bodies[2]).toMatchObject({ model: CHIRP });
    expect(bodies[2]?.response_format).toBeUndefined();
    expect(bodies[2]?.timestamp_granularities).toBeUndefined();
  });

  test('a model that is not known gets the plain request', async () => {
    expect(OPENROUTER_STT_MODELS['openai/whisper-large-v3']).toBeUndefined();
    const task = speech('openai/whisper-large-v3');
    const { transcribe, bodies } = setUp([answers(TEXT)]);
    await transcribe({ keyterms: ['حسن'], diarize: false, call: { task } });
    expect(Object.keys(bodies[0] ?? {}).sort()).toEqual([
      'input_audio',
      'language',
      'model',
      'provider',
      'session_id',
    ]);
  });

  test('to separate speakers, skips the models that cannot and asks the others with diarize', async () => {
    const task = speech(COHERE, [NOVA], 'stt.diarize');
    const { transcribe, bodies } = setUp([answers(TEXT)]);
    await transcribe({ diarize: true, call: { task } });
    expect(bodies.map(({ model, diarize }) => [model, diarize])).toEqual([[NOVA, true]]);
  });

  test('fails when no model of the run separates speakers', async () => {
    const task = speech(COHERE, [CHIRP]);
    const { transcribe, bodies } = setUp([]);
    await expect(transcribe({ diarize: true, call: { task } })).rejects.toMatchObject({
      code: 'E_AI_NO_PROVIDER',
    });
    expect(bodies).toHaveLength(0);
  });

  test('skips a model whose limit is shorter than the chunk (chirp-3 takes 60 s)', async () => {
    const task = speech(CHIRP, [MAI]);
    const { transcribe, bodies } = setUp([answers(TEXT)]);
    await transcribe({
      audio: { data: AUDIO, format: 'opus', durationMs: 61_000 },
      call: { task },
    });
    expect(bodies.map(({ model }) => model)).toEqual([MAI]);
    await expect(
      setUp([]).transcribe({
        audio: { data: AUDIO, format: 'opus', durationMs: 61_000 },
        call: { task: speech(CHIRP), models: [CHIRP] },
      }),
    ).rejects.toMatchObject({ code: 'E_AI_TOO_LONG' });
  });

  test(`refuses a chunk over ${String(OPENROUTER_STT_MAX_SECONDS)} s before any request`, async () => {
    const { transcribe, bodies } = setUp([]);
    await expect(
      transcribe({ audio: { data: AUDIO, format: 'opus', durationMs: 300_001 } }),
    ).rejects.toMatchObject({ code: 'E_AI_TOO_LONG' });
    expect(bodies).toHaveLength(0);
  });

  test('walks its run of the chain, and marks third-party audio for zero-retention endpoints', async () => {
    const { transcribe, bodies, rows } = setUp([fails(404), answers(TEXT)]);
    const result = await transcribe({ call: { thirdParty: true, models: [SCRIBE, MAI] } });
    expect(result).toMatchObject({ model: MAI, costUsd: 0.0001 });
    expect(bodies.map(({ model, provider }) => [model, provider['zdr']])).toEqual([
      [SCRIBE, true],
      [MAI, true],
    ]);
    expect(rows).toMatchObject([
      { errorCode: 'E_AI_NO_PROVIDER', zdr: true, thirdParty: true, fallbackDepth: 0 },
      { status: 'done', zdr: true, thirdParty: true, fallbackDepth: 2, audioSeconds: 4 },
    ]);
  });

  test('[D-027] third-party audio with no zero-retention model in the run: nothing is read or sent', async () => {
    const task = speech(CHIRP, ['openai/whisper-1', SCRIBE]);
    const { transcribe, bodies, rows, read } = setUp([answers(TEXT)], { readAudio: true });
    const call = transcribe({
      audio: { key: 't/x/captures/y/original.opus', format: 'opus', durationMs: 4000 },
      call: { task, thirdParty: true, models: [CHIRP, 'openai/whisper-1'] },
    });
    await expect(call).rejects.toMatchObject({ code: 'E_AI_NO_ZDR' });
    expect(bodies).toEqual([]);
    expect(rows).toEqual([]);
    expect(read).toEqual([]);
  });

  test('[D-027] third-party audio skips the retaining models of the run', async () => {
    const task = speech(CHIRP, [SCRIBE]);
    const { transcribe, bodies } = setUp([answers(TEXT)]);
    await transcribe({ call: { task, thirdParty: true, models: [CHIRP, SCRIBE] } });
    expect(bodies.map(({ model }) => model)).toEqual([SCRIBE]);
  });

  test('takes only transcription models of its task', async () => {
    const mixed = speech(FLASH, [SCRIBE]);
    const { transcribe, bodies } = setUp([answers(TEXT)]);
    await expect(transcribe({ call: { task: mixed } })).rejects.toThrow(
      "the chain has models of other adapters; pass this run's models",
    );
    await expect(transcribe({ call: { task: mixed, models: [FLASH] } })).rejects.toThrow(
      'is not transcription models of stt.transcribe',
    );
    await expect(transcribe({ call: { models: [COHERE] } })).rejects.toThrow(
      'is not transcription models of stt.transcribe',
    );
    await expect(transcribe({ call: { models: [] } })).rejects.toThrow('is not transcription');
    await expect(transcribe({ call: { task: mixed, models: [SCRIBE] } })).resolves.toMatchObject({
      model: SCRIBE,
    });
    expect(bodies).toHaveLength(1);
  });

  test('is only for transcription tasks', async () => {
    const { transcribe } = setUp([]);
    await expect(
      transcribe({ call: { task: speech('anthropic/claude-haiku-5.5', [], 'extract.items') } }),
    ).rejects.toThrow('extract.items is not a transcription task');
  });

  test('reads audio given by object key with the reader, and needs one', async () => {
    const { transcribe, read } = setUp([answers(TEXT)], { readAudio: true });
    await transcribe({ audio: { key: 'captures/a.opus', format: 'opus', durationMs: 1000 } });
    expect(read).toEqual(['captures/a.opus']);
    await expect(
      setUp([]).transcribe({ audio: { key: 'captures/a.opus', format: 'opus', durationMs: 1000 } }),
    ).rejects.toThrow('openrouter-stt: no reader for audio given by object key');
  });
});

describe('resultOf: provider times into an SttResult', () => {
  const output = (more: Partial<Transcription>): Transcription => ({
    text: 'x',
    language: null,
    duration: null,
    segments: [],
    words: [],
    ...more,
  });

  test('drops empty words and never lets a word end before it starts', () => {
    const result = resultOf(
      output({
        words: [
          { word: ' ', start: 0, end: 0.1, speaker: null, confidence: null },
          { word: 'x', start: 1.2, end: 1.1, speaker: null, confidence: null },
        ],
      }),
    );
    expect(result.segments).toEqual([
      { start: 1200, end: 1200, text: 'x', words: [{ start: 1200, end: 1200, w: 'x' }] },
    ]);
  });

  test('a word before the first segment goes into the first; a segment keeps its own speaker', () => {
    const result = resultOf(
      output({
        segments: [{ start: 0.5, end: 1, text: 'a b', speaker: '7' }],
        words: [
          { word: 'a', start: 0.4, end: 0.6, speaker: '3', confidence: null },
          { word: 'b', start: 0.7, end: 1, speaker: '3', confidence: null },
        ],
      }),
    );
    expect(result.segments).toMatchObject([{ speaker: 'S2', words: [{ w: 'a' }, { w: 'b' }] }]);
  });

  test('a word goes into the segment that holds its start, also when segments overlap', () => {
    const result = resultOf(
      output({
        segments: [
          { start: 0, end: 5, text: 'x z', speaker: null },
          { start: 2, end: 3, text: 'y', speaker: null },
        ],
        words: [
          { word: 'x', start: 0.5, end: 1, speaker: null, confidence: null },
          { word: 'y', start: 2.2, end: 2.8, speaker: null, confidence: null },
          { word: 'z', start: 4, end: 4.5, speaker: null, confidence: null },
          // In no segment: the last one begun before it.
          { word: 'w', start: 6, end: 6.5, speaker: null, confidence: null },
        ],
      }),
    );
    expect(result.segments.map(({ text, words }) => [text, words?.map(({ w }) => w)])).toEqual([
      ['x z', ['x', 'z']],
      ['y', ['y', 'w']],
    ]);
  });

  test('a segment without a speaker takes the one of its first word', () => {
    const result = resultOf(
      output({
        segments: [{ start: 0, end: 1, text: 'a', speaker: null }],
        words: [{ word: 'a', start: 0, end: 1, speaker: 'speaker_4', confidence: null }],
      }),
    );
    expect(result.segments[0]?.speaker).toBe('S1');
  });
});
