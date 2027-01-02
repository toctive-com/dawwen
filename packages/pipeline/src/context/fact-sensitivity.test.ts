// SPDX-License-Identifier: AGPL-3.0-only
// The sensitivity check of one fact (F3.6 Behavior 4a, T3.6-13): what the model sees, and fail closed on every way the
// `facts.sensitivity` call can go wrong.
import { AiError, type AiClient, readSnapshot, resolveTask } from '@dawwen/ai';
import { describe, expect, test, vi } from 'vitest';
import {
  askFactSensitivity,
  checkFactSensitivity,
  PERSON_PLACEHOLDER,
  redactFact,
  renderFactSensitivityRequest,
} from './fact-sensitivity.js';

const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));
const task = resolveTask('facts.sensitivity', {}, { catalog, now: new Date('2027-01-02') }).task;
const tenantId = '00000000-0000-4000-8000-000000000001';
const CLEAN = { text: 'سلوى بتفضّل الإيميل', names: ['سلوى'], tainted: false };
const EUPHEMISM = { text: 'ركبته مش مساعداه ومستني يغيّر المفصل', names: [], tainted: false };

/** A client whose `chat` does what the test says. */
function fakeClient(chat: (request: Parameters<AiClient['chat']>[0]) => Promise<unknown>) {
  const calls: Parameters<AiClient['chat']>[0][] = [];
  const client = {
    chat: (request: Parameters<AiClient['chat']>[0]) => {
      calls.push(request);
      return chat(request);
    },
    transcribe: () => Promise.reject(new Error('not used')),
    speak: () => Promise.reject(new Error('not used')),
  } as unknown as AiClient;
  return { client, calls };
}
const answering = (output: unknown) => fakeClient(() => Promise.resolve({ output }));
const failing = (error: Error) => fakeClient(() => Promise.reject(error));

describe('what the model sees', () => {
  test('the names of the person become «فلان», with their prefixes, longest first', () => {
    expect(redactFact('حسن علي عنده سكر، ولحسن ابن اسمه عمر', ['حسن', 'حسن علي'])).toBe(
      `${PERSON_PLACEHOLDER} عنده سكر، ول${PERSON_PLACEHOLDER} ابن اسمه عمر`,
    );
    expect(redactFact('7assan 3ando sokkar', ['7ASSAN'])).toBe(
      `${PERSON_PLACEHOLDER} 3ando sokkar`,
    );
    // A name inside another word stays.
    expect(redactFact('محسن عنده سكر', ['حسن'])).toBe('محسن عنده سكر');
  });

  test('contact details are cut out', () => {
    const redacted = redactFact('كلمه على 01012345678 أو hassan@example.com', []);
    expect(redacted).not.toMatch(/0101|example/);
  });

  test('the fact is in its own block; a tainted one is external content for ZDR providers only', () => {
    const own = renderFactSensitivityRequest(CLEAN, { random: () => 'f00d' });
    expect(own.thirdParty).toBe(false);
    expect(own.messages[1]?.content).toBe(
      `<fact id="f00d">\n${PERSON_PLACEHOLDER} بتفضّل الإيميل\n</fact id="f00d">`,
    );
    expect(own.messages[0]?.content).not.toContain('سلوى');
    const tainted = renderFactSensitivityRequest(
      { ...CLEAN, tainted: true },
      { random: () => 'f00d' },
    );
    expect(tainted.thirdParty).toBe(true);
    expect(tainted.messages[1]?.content).toContain('<external_content id="f00d">');
  });

  test('the call carries the schema, the task, and third-party for a tainted fact', async () => {
    const { client, calls } = answering({ sensitivity: 'none', categories: [] });
    await askFactSensitivity({ client, task, tenantId }, { ...CLEAN, tainted: true });
    expect(calls[0]).toMatchObject({
      task: { key: 'facts.sensitivity' },
      tenantId,
      thirdParty: true,
      output: { name: 'fact_sensitivity' },
    });
  });
});

describe('[F3.6-AC10] fail closed', () => {
  test('a clear fact with a model answer none is normal', async () => {
    const { client } = answering({ sensitivity: 'none', categories: [] });
    expect(await checkFactSensitivity({ client, task, tenantId }, CLEAN)).toMatchObject({
      sensitive: false,
      layer2: { status: 'answered', sensitivity: 'none' },
    });
  });

  test('a euphemism with no lexicon hit is caught by the model', async () => {
    const { client } = answering({ sensitivity: 'sensitive', categories: ['health'] });
    expect(await checkFactSensitivity({ client, task, tenantId }, EUPHEMISM)).toMatchObject({
      sensitive: true,
      lexicon: [],
      categories: ['health'],
      reasons: ['model'],
    });
  });

  test('a lexicon hit stays sensitive when the model answers none', async () => {
    const { client } = answering({ sensitivity: 'none', categories: [] });
    expect(
      await checkFactSensitivity(
        { client, task, tenantId },
        { text: 'حسن عنده سكر', names: ['حسن'], tainted: false },
      ),
    ).toMatchObject({ sensitive: true, reasons: ['lexicon'] });
  });

  test('unsure is sensitive', async () => {
    const { client } = answering({ sensitivity: 'unsure', categories: [] });
    expect(await checkFactSensitivity({ client, task, tenantId }, CLEAN)).toMatchObject({
      sensitive: true,
      reasons: ['unsure'],
    });
  });

  test.each([
    ['E_AI_TIMEOUT', 'timeout'],
    ['E_AI_REFUSED', 'refused'],
    ['E_AI_BAD_ANSWER', 'bad_answer'],
    ['E_AI_CUT_OFF', 'bad_answer'],
    ['E_AI_NO_ZDR', 'unavailable'],
    ['E_AI_UNAVAILABLE', 'unavailable'],
    ['E_AI_NO_CREDIT', 'unavailable'],
  ] as const)('%s is a failed layer 2 (%s), so sensitive', async (code, reason) => {
    const onFailure = vi.fn();
    const { client } = failing(new AiError(code, 'test'));
    expect(await checkFactSensitivity({ client, task, tenantId, onFailure }, CLEAN)).toMatchObject({
      sensitive: true,
      reasons: ['failed'],
      layer2: { status: 'failed', reason },
    });
    expect(onFailure).toHaveBeenCalledOnce();
  });

  test('any other error is a failed layer 2 too', async () => {
    const { client } = failing(new TypeError('a bug'));
    expect(await checkFactSensitivity({ client, task, tenantId }, CLEAN)).toMatchObject({
      sensitive: true,
      layer2: { status: 'failed', reason: 'unavailable' },
    });
  });

  test('a call slower than the timeout is stopped and counts as a timeout', async () => {
    const { client, calls } = fakeClient(
      (request) =>
        new Promise((_resolve, reject) => {
          request.signal?.addEventListener('abort', () => {
            reject(new AiError('E_AI_CANCELLED', 'stopped'));
          });
        }),
    );
    expect(
      await checkFactSensitivity({ client, task, tenantId, timeoutMs: 20 }, CLEAN),
    ).toMatchObject({ sensitive: true, layer2: { status: 'failed', reason: 'timeout' } });
    expect(calls[0]?.signal?.aborted).toBe(true);
  });

  test('no model to ask (the task is off, or greedy at the cap) is sensitive without a call', async () => {
    const { client, calls } = answering({ sensitivity: 'none', categories: [] });
    for (const resolved of [null, { ...task, enabled: false }]) {
      expect(await checkFactSensitivity({ client, task: resolved, tenantId }, CLEAN)).toMatchObject(
        { sensitive: true, layer2: { status: 'failed', reason: 'no_chain' } },
      );
    }
    expect(calls).toHaveLength(0);
  });

  test("the caller's own cancellation is passed on, not read as an answer", async () => {
    const stop = new AbortController();
    stop.abort();
    const { client } = failing(new AiError('E_AI_CANCELLED', 'stopped'));
    await expect(
      checkFactSensitivity({ client, task, tenantId, signal: stop.signal }, CLEAN),
    ).rejects.toMatchObject({ code: 'E_AI_CANCELLED' });
  });
});
