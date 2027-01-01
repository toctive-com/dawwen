// SPDX-License-Identifier: AGPL-3.0-only
// The `soniox` adapter (T2.1-93) with no network: the REST API is a fetch and the real-time API a fake WebSocket, both
// answering with the synthetic answers of fixtures/soniox-stt.json; the key comes from a fake of `tenant_secrets`.
// Nothing here calls Soniox.
import { readFileSync } from 'node:fs';
import { testId } from '@dawwen/testing';
import { describe, expect, test } from 'vitest';
import { readSnapshot } from '../catalog/store.js';
import type { AiErrorCode } from '../client/errors.js';
import type { Override } from '../registry/override.js';
import { resolveTask } from '../registry/resolve.js';
import type { UsageRecord } from '../usage/usage.js';
import { estimatedCost } from './direct.js';
import {
  createSonioxStt,
  SONIOX,
  SONIOX_API,
  SONIOX_LIVE_ZDR,
  SONIOX_USD_PER_HOUR,
  SONIOX_WS,
  SONIOX_ZDR,
  type SocketLike,
  sonioxContext,
} from './soniox.js';
import type {
  SttPartial,
  SttRequest,
  SttSegment,
  SttStreamEvent,
  SttStreamRequest,
} from './stt.js';

const recording = JSON.parse(
  readFileSync(new URL('fixtures/soniox-stt.json', import.meta.url), 'utf8'),
) as {
  synthetic: boolean;
  async: Record<'file' | 'created' | 'processing' | 'completed' | 'transcript', object> & {
    expect: { text: string; timing: string; audioSeconds: number; segments: SttSegment[] };
  };
  live: {
    messages: object[];
    expect: { partials: SttPartial[]; text: string; audioSeconds: number };
  };
};

const catalog = new Map(readSnapshot().models.map((model) => [model.id, model] as const));
const resolved = (
  key: 'stt.transcribe' | 'stt.utterance',
  primary: string,
  fallbacks: string[] = [],
) => {
  const env: Override = { primary, fallbacks };
  return resolveTask(key, { env }, { catalog, now: new Date('2027-01-01'), hasDirect: () => true })
    .task;
};
const BATCH = 'soniox:stt-async-v6';
const LIVE = 'soniox:stt-rt-v6';
const TASK = resolved('stt.transcribe', BATCH);
const UTTERANCE = resolved('stt.utterance', LIVE);
const TENANT = testId(1);
const AUDIO = Uint8Array.from([0x4f, 0x67, 0x67, 0x53, 0x00, 0x02]);
/** Made up, and long enough that any piece of it in a result would be noticed. */
const KEY = ['fake', 'soniox', 'speech', 'key', 'for', 'tests'].join('-');

interface Sent {
  method: string;
  url: string;
  headers: Headers;
  body: RequestInit['body'];
}
type Reply = () => Response;
const answers =
  (body: object): Reply =>
  () =>
    Response.json(body);
const gone: Reply = () => new Response(null, { status: 204 });
const fails =
  (status: number, body: object = {}): Reply =>
  () =>
    Response.json(body, { status });
const { file, created, processing, completed, transcript } = recording.async;
/** The whole job, polled once while it runs. */
const JOB: Reply[] = [
  answers(file),
  answers(created),
  answers(processing),
  answers(completed),
  answers(transcript),
  gone,
  gone,
];

/** A WebSocket that answers the end of the audio with `script`, one message per turn of the event loop. */
class FakeSocket implements SocketLike {
  binaryType = 'blob';
  readonly sent: (string | Uint8Array)[] = [];
  closed: number | undefined;
  private readonly listeners = new Map<
    string,
    ((event: { data?: unknown; code?: number }) => void)[]
  >();

  constructor(
    readonly url: string,
    readonly protocols: string[],
    private readonly script: (socket: FakeSocket) => void,
    opens = true,
  ) {
    if (opens) {
      setTimeout(() => {
        this.emit('open', {});
      }, 0);
    }
  }

  addEventListener(type: string, listener: (event: { data?: unknown; code?: number }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  send(data: string | Uint8Array) {
    this.sent.push(data);
    if (data === '') this.script(this);
  }

  close(code?: number) {
    this.closed = code ?? 1000;
  }

  emit(type: string, event: { data?: unknown; code?: number }) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  /** Sends each message in its own turn, as a network would. */
  reply(messages: object[]) {
    messages.forEach((message, index) => {
      setTimeout(() => {
        this.emit('message', { data: JSON.stringify(message) });
      }, index + 1);
    });
  }
}

function setUp(
  replies: Reply[] = [],
  script: (socket: FakeSocket) => void = () => undefined,
  { opens = true, failFirstRecord = false } = {},
) {
  const sent: Sent[] = [];
  const rows: UsageRecord[] = [];
  const sockets: FakeSocket[] = [];
  const waits: number[] = [];
  const stt = createSonioxStt({
    keys: (tenantId, provider) => {
      expect([tenantId, provider]).toEqual([TENANT, SONIOX]);
      return Promise.resolve({ key: KEY, region: null });
    },
    log: {
      record: (row) => {
        if (failFirstRecord) {
          failFirstRecord = false;
          return Promise.reject(new Error('the database blinked'));
        }
        rows.push(row);
        return Promise.resolve();
      },
    },
    random: () => 0,
    sleep: (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
    fetch: (input, init = {}) => {
      sent.push({
        method: init.method ?? 'GET',
        url: input instanceof Request ? input.url : input.toString(),
        headers: new Headers(init.headers),
        body: init.body,
      });
      const reply = replies.shift();
      if (!reply) throw new Error('One request too many');
      return Promise.resolve(reply());
    },
    connect: (url, protocols) => {
      const socket = new FakeSocket(url, protocols, script, opens);
      sockets.push(socket);
      return socket;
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
      call: { task: TASK, tenantId: TENANT, thirdParty: false, ...call },
    });
  };
  async function* chunks() {
    await Promise.resolve();
    yield Uint8Array.from([1, 2]);
    yield Uint8Array.from([3, 4]);
  }
  const stream = (
    more: Partial<Omit<SttStreamRequest, 'call'>> & {
      call?: Partial<SttStreamRequest['call']>;
    } = {},
  ) => {
    const { call, ...rest } = more;
    if (!stt.stream) throw new Error('soniox streams');
    return stt.stream({
      audio: chunks(),
      format: { encoding: 'pcm_s16le', sampleRate: 16_000, channels: 1 },
      languageHint: 'ar-EG',
      keyterms: [],
      signal: new AbortController().signal,
      ...rest,
      call: { task: UTTERANCE, tenantId: TENANT, thirdParty: false, ...call },
    });
  };
  return { stt, transcribe, stream, sent, rows, sockets, waits };
}

const rejected = async (work: Promise<unknown>, code: AiErrorCode) => {
  const error = await work.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(error).toMatchObject({ code });
  expect(String(error)).not.toContain(KEY);
};

async function collect(events: AsyncIterable<SttStreamEvent>) {
  const seen: SttStreamEvent[] = [];
  for await (const event of events) seen.push(event);
  return seen;
}

test('the recorded answers are synthetic', () => {
  expect(recording.synthetic).toBe(true);
});

describe('batch: the async API', () => {
  test('uploads, creates, waits, reads, then deletes the job and the file', async () => {
    const { transcribe, sent, waits } = setUp([...JOB]);
    await transcribe();
    expect(sent.map(({ method, url }) => `${method} ${url.replace(SONIOX_API, '')}`)).toEqual([
      'POST /v1/files',
      'POST /v1/transcriptions',
      'GET /v1/transcriptions/job-1',
      'GET /v1/transcriptions/job-1',
      'GET /v1/transcriptions/job-1/transcript',
      'DELETE /v1/transcriptions/job-1',
      'DELETE /v1/files/file-1',
    ]);
    expect(waits).toEqual([500, 500]);
    for (const { headers, url } of sent) {
      expect(headers.get('authorization')).toBe(`Bearer ${KEY}`);
      expect(url).not.toContain(KEY);
    }
    expect(((sent[0]?.body as FormData).get('file') as Blob).size).toBe(AUDIO.length);
  });

  test('asks for Arabic and English, with the keyterms and the text before as context', async () => {
    const { transcribe, sent } = setUp([...JOB]);
    await transcribe({ keyterms: ['حسن', 'supplier'], contextText: 'قبل كده', diarize: true });
    expect(JSON.parse(sent[1]?.body as string)).toEqual({
      model: 'stt-async-v6',
      file_id: 'file-1',
      language_hints: ['ar', 'en'],
      enable_speaker_diarization: true,
      context: { terms: ['حسن', 'supplier'], text: 'قبل كده' },
    });
  });

  test('tokens become words, S1…Sn and the times of the words', async () => {
    const { transcribe, rows } = setUp([...JOB]);
    const result = await transcribe();
    const { expect: want } = recording.async;
    expect(result).toMatchObject({
      text: want.text,
      timing: want.timing,
      segments: want.segments,
      provider: SONIOX,
      model: BATCH,
      audioSeconds: want.audioSeconds,
      costUsd: estimatedCost(want.audioSeconds, SONIOX_USD_PER_HOUR),
    });
    expect(rows).toEqual([
      expect.objectContaining({
        status: 'done',
        servedProvider: SONIOX,
        servedModel: BATCH,
        costSource: 'estimated',
        zdr: SONIOX_ZDR,
      }),
    ]);
    expect(JSON.stringify(rows)).not.toContain(KEY);
  });

  test('a job that fails is tried once more, and each leaves nothing behind', async () => {
    const failed = answers({ id: 'job-1', status: 'error', error_type: 'internal_error' });
    const { transcribe, sent, rows } = setUp([
      answers(file),
      answers(created),
      failed,
      gone,
      gone,
      answers(file),
      answers(created),
      failed,
      gone,
      gone,
    ]);
    await rejected(transcribe(), 'E_AI_UNAVAILABLE');
    expect(sent.filter(({ method }) => method === 'DELETE')).toHaveLength(4);
    expect(rows.map(({ status }) => status)).toEqual(['failed', 'failed']);
  });

  test('audio it cannot read is a bad request, with no second try', async () => {
    const { transcribe } = setUp([
      answers(file),
      answers(created),
      answers({ id: 'job-1', status: 'error', error_type: 'invalid_audio' }),
      gone,
      gone,
    ]);
    await rejected(transcribe(), 'E_AI_BAD_REQUEST');
  });

  test('a refused key ends the run before anything is stored', async () => {
    const { transcribe, sent } = setUp([fails(401, { error_type: 'unauthenticated' })]);
    await rejected(transcribe(), 'E_AI_AUTH');
    expect(sent).toHaveLength(1);
  });

  test('a delete that fails does not fail the transcript', async () => {
    const { transcribe } = setUp([...JOB.slice(0, 5), fails(500), fails(500)]);
    expect((await transcribe()).text).toBe(recording.async.expect.text);
  });

  test('[D-027] third-party audio never goes to the async API, which keeps it until deleted', async () => {
    const { transcribe, sent } = setUp();
    await rejected(transcribe({ call: { thirdParty: true } }), 'E_AI_NO_PROVIDER');
    expect(sent).toHaveLength(0);
  });

  test('a live model does not transcribe files', async () => {
    const { transcribe, sent } = setUp();
    await rejected(
      transcribe({ call: { task: resolved('stt.transcribe', LIVE) } }),
      'E_AI_NO_PROVIDER',
    );
    expect(sent).toHaveLength(0);
  });

  test('the context is left out when there is none', () => {
    expect(sonioxContext({ keyterms: [], contextText: undefined })).toBeUndefined();
    expect(sonioxContext({ keyterms: [' '], contextText: '  ' })).toBeUndefined();
  });
});

describe('live: the real-time WebSocket', () => {
  const finishes = (socket: FakeSocket) => {
    socket.reply(recording.live.messages);
  };

  test('sends the settings, the audio and the end, and shows what it hears as it goes', async () => {
    const { stream, sockets, rows } = setUp([], finishes);
    const events = await collect(stream({ keyterms: ['حسن'] }));
    const [socket] = sockets as [FakeSocket];
    expect(socket.url).toBe(SONIOX_WS);
    expect(socket.protocols).toEqual(['soniox-api-key', KEY]);
    expect(JSON.parse(socket.sent[0] as string)).toEqual({
      model: 'stt-rt-v6',
      audio_format: 'pcm_s16le',
      sample_rate: 16_000,
      num_channels: 1,
      language_hints: ['ar', 'en'],
      context: { terms: ['حسن'] },
    });
    expect(socket.sent.slice(1)).toEqual([Uint8Array.from([1, 2]), Uint8Array.from([3, 4]), '']);
    expect(socket.closed).toBe(1000);

    const { expect: want } = recording.live;
    expect(events.filter(({ kind }) => kind === 'partial')).toEqual(want.partials);
    const last = events.at(-1);
    expect(last).toMatchObject({
      kind: 'final',
      result: {
        text: want.text,
        timing: 'adapter_words',
        provider: SONIOX,
        model: LIVE,
        audioSeconds: want.audioSeconds,
        costUsd: estimatedCost(want.audioSeconds, SONIOX_USD_PER_HOUR),
      },
    });
    expect(rows).toEqual([
      expect.objectContaining({ status: 'done', servedModel: LIVE, zdr: SONIOX_LIVE_ZDR }),
    ]);
  });

  test('audio in a container is detected by Soniox', async () => {
    const { stream, sockets } = setUp([], finishes);
    await collect(stream({ format: { encoding: 'auto' } }));
    expect(JSON.parse(sockets[0]?.sent[0] as string)).toMatchObject({ audio_format: 'auto' });
    expect(JSON.parse(sockets[0]?.sent[0] as string)).not.toHaveProperty('sample_rate');
  });

  test('an error message ends the stream with its code, and the row says so', async () => {
    const { stream, rows } = setUp([], (socket) => {
      socket.reply([{ error_code: 401, error_message: 'Invalid API key.' }]);
    });
    await rejected(collect(stream()), 'E_AI_AUTH');
    expect(rows).toEqual([expect.objectContaining({ status: 'failed', errorCode: 'E_AI_AUTH' })]);
  });

  test('a connection that closes before the end is a network failure', async () => {
    const { stream } = setUp([], (socket) => {
      setTimeout(() => {
        socket.emit('close', { code: 1006 });
      }, 1);
    });
    await rejected(collect(stream()), 'E_AI_NETWORK');
  });

  test('a caller that stops listening closes the socket, and the row says cancelled', async () => {
    const { stream, sockets, rows } = setUp([], finishes);
    for await (const event of stream()) {
      expect(event.kind).toBe('partial');
      break;
    }
    expect(sockets[0]?.closed).toBe(1000);
    expect(rows).toEqual([expect.objectContaining({ status: 'cancelled' })]);
  });

  test('[D-027] third-party audio may stream: the real-time API keeps nothing', async () => {
    const { stream } = setUp([], finishes);
    const events = await collect(stream({ call: { thirdParty: true } }));
    expect(events.at(-1)?.kind).toBe('final');
  });

  test('only a live model streams', async () => {
    const { stream, sockets } = setUp();
    await rejected(
      collect(stream({ call: { task: resolved('stt.utterance', BATCH) } })),
      'E_AI_NO_PROVIDER',
    );
    expect(sockets).toHaveLength(0);
  });

  test('a socket that never opens fails in the time of the task', async () => {
    const { stream, sockets, rows } = setUp([], () => undefined, { opens: false });
    const deadline = { at: Date.now() + 1100 };
    await rejected(collect(stream({ call: { deadline } })), 'E_AI_TIMEOUT');
    expect(sockets[0]?.closed).toBe(1000);
    expect(rows).toEqual([
      expect.objectContaining({ status: 'failed', errorCode: 'E_AI_TIMEOUT' }),
    ]);
  });

  test('a usage row that cannot be written ends the stream once, with no second row', async () => {
    const { stream, rows } = setUp([], finishes, { failFirstRecord: true });
    await expect(collect(stream())).rejects.toThrow('the database blinked');
    expect(rows).toHaveLength(0);
  });
});

describe('the usage row of a batch request (T2.1-93 review)', () => {
  test('a write that fails is not a failed request: no second row, no second paid call', async () => {
    const { transcribe, sent, rows } = setUp([...JOB], () => undefined, { failFirstRecord: true });
    await expect(transcribe()).rejects.toThrow('the database blinked');
    expect(
      sent.filter(({ method, url }) => method === 'POST' && url.endsWith('/v1/files')),
    ).toHaveLength(1);
    expect(rows).toHaveLength(0);
  });
});
