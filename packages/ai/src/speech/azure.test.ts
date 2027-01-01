// SPDX-License-Identifier: AGPL-3.0-only
// The `azure` adapter (T2.1-93) with no network: Azure is a fetch that answers with the synthetic answers of
// fixtures/azure-stt.json, and the key comes from a fake of `tenant_secrets`. Nothing here calls Azure.
import { readFileSync } from 'node:fs';
import { testId } from '@dawwen/testing';
import { describe, expect, test } from 'vitest';
import { readSnapshot } from '../catalog/store.js';
import type { AiErrorCode } from '../client/errors.js';
import type { Override } from '../registry/override.js';
import { resolveTask } from '../registry/resolve.js';
import type { UsageRecord } from '../usage/usage.js';
import {
  AZURE,
  AZURE_API_VERSION,
  AZURE_MAX_SECONDS,
  AZURE_USD_PER_HOUR,
  AZURE_ZDR,
  azureErrorCode,
  createAzureStt,
} from './azure.js';
import { estimatedCost } from './direct.js';
import { MAX_KEYTERMS } from './hints.js';
import type { SpeechKey } from './setup.js';
import type { SttRequest, SttSegment, SttTiming } from './stt.js';

interface Case {
  id: string;
  request: { durationMs: number; diarize?: boolean };
  response: object;
  expect: { text: string; timing: SttTiming; audioSeconds: number; segments: SttSegment[] };
}
const recording = JSON.parse(
  readFileSync(new URL('fixtures/azure-stt.json', import.meta.url), 'utf8'),
) as { synthetic: boolean; source: string; cases: Case[] };

const catalog = new Map(readSnapshot().models.map((model) => [model.id, model] as const));
const speech = (primary: string, fallbacks: string[] = []) => {
  const env: Override = { primary, fallbacks };
  return resolveTask(
    'stt.transcribe',
    { env },
    { catalog, now: new Date('2027-01-01'), hasDirect: () => true },
  ).task;
};
const EGYPT = 'azure:ar-EG';
const TASK = speech(EGYPT);
const TENANT = testId(1);
const AUDIO = Uint8Array.from([0x4f, 0x67, 0x67, 0x53, 0x00, 0x02]);
/** Made up, and long enough that any piece of it in a result would be noticed. */
const KEY = ['fake', 'azure', 'speech', 'key', 'for', 'tests'].join('-');

interface Sent {
  url: string;
  headers: Headers;
  form: FormData;
  redirect: RequestInit['redirect'];
}
type Reply = () => Response;
const answers =
  (body: object): Reply =>
  () =>
    Response.json(body);
const fails =
  (status: number, body: object = {}, headers: Record<string, string> = {}): Reply =>
  () =>
    Response.json(body, { status, headers });
const PLAIN = { durationMilliseconds: 1000, combinedPhrases: [{ text: 'تمام' }], phrases: [] };

function setUp(replies: Reply[], key: SpeechKey | null = { key: KEY, region: 'westeurope' }) {
  const sent: Sent[] = [];
  const rows: UsageRecord[] = [];
  const stt = createAzureStt({
    keys: (tenantId, provider) => {
      expect([tenantId, provider]).toEqual([TENANT, AZURE]);
      return Promise.resolve(key ?? undefined);
    },
    log: {
      record: (row) => {
        rows.push(row);
        return Promise.resolve();
      },
    },
    random: () => 0,
    fetch: (input, init = {}) => {
      sent.push({
        url: input instanceof Request ? input.url : input.toString(),
        headers: new Headers(init.headers),
        form: init.body as FormData,
        redirect: init.redirect,
      });
      const reply = replies.shift();
      if (!reply) throw new Error('One request too many');
      return Promise.resolve(reply());
    },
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
  const definition = (index = 0) =>
    JSON.parse(sent[index]?.form.get('definition') as string) as Record<string, unknown>;
  return { stt, transcribe, sent, rows, definition };
}

const rejected = async (work: Promise<unknown>, code: AiErrorCode) => {
  const error = await work.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(error).toMatchObject({ code });
  expect(String(error)).not.toContain(KEY);
};

describe('the recorded answers', () => {
  test('are synthetic, and say so', () => {
    expect(recording.synthetic).toBe(true);
    expect(recording.source).toMatch(/without a live call/);
  });

  test.each(recording.cases.map((one) => [one.id, one] as const))(
    '%s becomes the transcript, its times and S1…Sn',
    async (_id, one) => {
      const { transcribe, rows } = setUp([answers(one.response)]);
      const result = await transcribe({
        audio: { data: AUDIO, format: 'opus', durationMs: one.request.durationMs },
        diarize: one.request.diarize,
      });
      expect(result).toMatchObject({
        text: one.expect.text,
        timing: one.expect.timing,
        segments: one.expect.segments,
        provider: AZURE,
        model: EGYPT,
        audioSeconds: one.expect.audioSeconds,
        costUsd: estimatedCost(one.expect.audioSeconds, AZURE_USD_PER_HOUR),
      });
      expect(result.langSpans.length).toBeGreaterThan(0);
      expect(rows).toHaveLength(1);
    },
  );
});

describe('the request', () => {
  test('goes to the region of the key, with the key in a header and the locale of the model', async () => {
    const { transcribe, sent, definition } = setUp([answers(PLAIN)]);
    await transcribe();
    const [request] = sent as [Sent];
    expect(request.url).toBe(
      `https://westeurope.api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe?api-version=${AZURE_API_VERSION}`,
    );
    expect(request.headers.get('ocp-apim-subscription-key')).toBe(KEY);
    expect(request.url).not.toContain(KEY);
    expect(request.redirect).toBe('error');
    expect(definition()).toEqual({ locales: ['ar-EG'] });
    const audio = request.form.get('audio') as Blob;
    expect(audio.size).toBe(AUDIO.length);
    expect(audio.type).toBe('audio/ogg');
  });

  test('keyterms become the phrase list, cleaned and at most 100', async () => {
    const { transcribe, definition } = setUp([answers(PLAIN)]);
    const many = Array.from({ length: 120 }, (_, index) => `عميل ${String(index)}`);
    await transcribe({ keyterms: ['حسن', ' حسن ', 'supplier <b>', ...many] });
    const { phraseList } = definition() as { phraseList: { phrases: string[] } };
    expect(phraseList.phrases).toHaveLength(MAX_KEYTERMS);
    expect(phraseList.phrases.slice(0, 2)).toEqual(['حسن', 'supplier b']);
  });

  test('speakers are separated only when asked, up to the number given', async () => {
    const { transcribe, definition } = setUp([answers(PLAIN), answers(PLAIN)]);
    await transcribe({ diarize: true, maxSpeakers: 3 });
    await transcribe();
    expect(definition(0)).toMatchObject({ diarization: { enabled: true, maxSpeakers: 3 } });
    expect(definition(1)).not.toHaveProperty('diarization');
  });

  test('an object key is read with the reader', async () => {
    const stt = createAzureStt({
      keys: () => Promise.resolve({ key: KEY, region: 'westeurope' }),
      log: { record: () => Promise.resolve() },
      readAudio: (key) => {
        expect(key).toBe('captures/1/normalized.opus');
        return Promise.resolve(AUDIO);
      },
      fetch: () => Promise.resolve(Response.json(PLAIN)),
    });
    const result = await stt.transcribe({
      audio: { key: 'captures/1/normalized.opus', format: 'opus', durationMs: 1000 },
      languageHint: 'ar-EG',
      keyterms: [],
      signal: new AbortController().signal,
      call: { task: TASK, tenantId: TENANT, thirdParty: false },
    });
    expect(result.text).toBe('تمام');
  });
});

describe('the usage row', () => {
  test('carries the estimated cost, the audio, the provider and the model, never the key', async () => {
    const { transcribe, rows } = setUp([answers(PLAIN)]);
    await transcribe();
    expect(rows).toEqual([
      expect.objectContaining({
        tenantId: TENANT,
        task: TASK,
        status: 'done',
        servedModel: EGYPT,
        servedProvider: AZURE,
        audioSeconds: 1,
        costUsd: estimatedCost(1, AZURE_USD_PER_HOUR),
        costSource: 'estimated',
        zdr: AZURE_ZDR,
        thirdParty: false,
        errorCode: null,
      }),
    ]);
    expect(JSON.stringify(rows)).not.toContain(KEY);
  });

  test('a failed request costs nothing and says why', async () => {
    const { transcribe, rows } = setUp([fails(401)]);
    await rejected(transcribe(), 'E_AI_AUTH');
    expect(rows).toEqual([
      expect.objectContaining({
        status: 'failed',
        costUsd: null,
        costSource: null,
        servedModel: null,
        errorCode: 'E_AI_AUTH',
      }),
    ]);
  });
});

describe('failures', () => {
  test.each([
    [401, {}, 'E_AI_AUTH'],
    [403, {}, 'E_AI_AUTH'],
    [429, {}, 'E_AI_RATE_LIMITED'],
    [
      400,
      { error: { code: 'InvalidArgument', innerError: { code: 'InvalidAudioFormat' } } },
      'E_AI_BAD_REQUEST',
    ],
    [
      400,
      { error: { code: 'InvalidArgument', innerError: { code: 'AudioLengthLimitExceeded' } } },
      'E_AI_TOO_LONG',
    ],
    [422, {}, 'E_AI_BAD_REQUEST'],
  ] as const)('%i %j is %s, with no second try', async (status, body, code) => {
    const { transcribe, sent } = setUp([fails(status, body)]);
    await rejected(transcribe(), code);
    expect(sent).toHaveLength(1);
  });

  test('a provider error is tried once more at once', async () => {
    const { transcribe, sent, rows } = setUp([fails(503), answers(PLAIN)]);
    expect((await transcribe()).text).toBe('تمام');
    expect(sent).toHaveLength(2);
    expect(rows.map(({ status }) => status)).toEqual(['failed', 'done']);
  });

  test('twice is the end of the run', async () => {
    const { transcribe, sent } = setUp([fails(503), fails(500)]);
    await rejected(transcribe(), 'E_AI_UNAVAILABLE');
    expect(sent).toHaveLength(2);
  });

  test('the wait that 429 asks for is passed on', async () => {
    const { transcribe } = setUp([fails(429, {}, { 'retry-after': '7' })]);
    const error = await transcribe().catch((thrown: unknown) => thrown);
    expect(error).toMatchObject({ code: 'E_AI_RATE_LIMITED', retryAfterMs: 7000 });
  });

  test('a body of another form is a bad answer', async () => {
    const { transcribe } = setUp([answers({ nothing: true }), answers({ phrases: 'no' })]);
    await rejected(transcribe(), 'E_AI_BAD_ANSWER');
  });

  test('the next locale of the run is tried after a request it refused', async () => {
    const task = speech(EGYPT, ['azure:ar-SA']);
    const { transcribe, definition } = setUp([fails(400, {}), answers(PLAIN)]);
    const result = await transcribe({ call: { task } });
    expect(result.model).toBe('azure:ar-SA');
    expect(definition(1)).toEqual({ locales: ['ar-SA'] });
  });

  test('the error body is read with or without its wrapping', () => {
    expect(azureErrorCode({ code: 'TooManyRequests' })).toBe('E_AI_RATE_LIMITED');
    expect(azureErrorCode({ error: { innerError: { code: 'EmptyAudioFile' } } })).toBe(
      'E_AI_BAD_REQUEST',
    );
    expect(azureErrorCode('not json')).toBeUndefined();
  });
});

describe('what is never sent', () => {
  test('[D-027] third-party audio: the route is not confirmed as zero retention without training', async () => {
    const { transcribe, sent, rows } = setUp([]);
    await rejected(transcribe({ call: { thirdParty: true } }), 'E_AI_NO_PROVIDER');
    await rejected(transcribe({ call: { strictPrivacy: true } }), 'E_AI_NO_PROVIDER');
    expect(sent).toHaveLength(0);
    expect(rows).toHaveLength(0);
  });

  test('a tenant without the provider set up', async () => {
    const { transcribe, sent } = setUp([], null);
    await rejected(transcribe(), 'E_AI_NO_PROVIDER');
    expect(sent).toHaveLength(0);
  });

  test('a chunk over the cap, or a container Azure does not take', async () => {
    const { transcribe, sent } = setUp([]);
    await rejected(
      transcribe({
        audio: { data: AUDIO, format: 'opus', durationMs: AZURE_MAX_SECONDS * 1000 + 1 },
      }),
      'E_AI_TOO_LONG',
    );
    await rejected(
      transcribe({ audio: { data: AUDIO, format: 'm4a', durationMs: 1000 } }),
      'E_AI_BAD_REQUEST',
    );
    expect(sent).toHaveLength(0);
  });

  test('a model that is not a locale', async () => {
    const task = speech('azure:whisper');
    const { transcribe, sent } = setUp([]);
    await rejected(transcribe({ call: { task } }), 'E_AI_NO_PROVIDER');
    expect(sent).toHaveLength(0);
  });

  test('a chain that mixes adapters needs the run of this one', async () => {
    const task = speech(EGYPT, ['elevenlabs/scribe-v2']);
    const { transcribe } = setUp([answers(PLAIN)]);
    await expect(transcribe({ call: { task } })).rejects.toThrow(/pass this run's models/);
    expect((await transcribe({ call: { task, models: [EGYPT] } })).model).toBe(EGYPT);
    await expect(transcribe({ call: { task, models: ['elevenlabs/scribe-v2'] } })).rejects.toThrow(
      /is not azure models/,
    );
  });

  test('a stop by the caller is a cancel, recorded as such', async () => {
    const stop = new AbortController();
    const stt = createAzureStt({
      keys: () => Promise.resolve({ key: KEY, region: 'westeurope' }),
      log: {
        record: (row) => {
          expect(row.status).toBe('cancelled');
          return Promise.resolve();
        },
      },
      fetch: (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
          stop.abort();
        }),
    });
    const work = stt.transcribe({
      audio: { data: AUDIO, format: 'opus', durationMs: 1000 },
      languageHint: 'ar-EG',
      keyterms: [],
      signal: stop.signal,
      call: { task: TASK, tenantId: TENANT, thirdParty: false },
    });
    await rejected(work, 'E_AI_CANCELLED');
  });
});
