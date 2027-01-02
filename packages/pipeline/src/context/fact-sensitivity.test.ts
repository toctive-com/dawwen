// SPDX-License-Identifier: AGPL-3.0-only
// The sensitivity check of one fact (F3.6 Behavior 4a, T3.6-13): what the model sees, and fail closed on every way the
// `facts.sensitivity` call can go wrong.
import { MEMORY_FACT_MAX } from '@dawwen/core';
import { AiError, type AiClient, readSnapshot, resolveTask } from '@dawwen/ai';
import { describe, expect, test, vi } from 'vitest';
import {
  askFactSensitivity,
  checkFactSensitivity,
  factCheckEntry,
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

  test.each([
    ['أحمد', 'احمد عنده سكر'],
    ['احمد', 'أحمد عنده سكر'],
    ['فاطمة', 'فاطمه عندها سكر'],
    ['فاطمه', 'فاطمة عندها سكر'],
    ['حسن', 'حَسَن عنده سكر'],
    ['حسن', 'حســن عنده سكر'],
    ['حسن', 'ح\u200Bسن عنده سكر'],
    ['مصطفى', 'مصطفي عنده سكر'],
    ['Hassan', 'HASSAN 3ando sokkar'],
  ])('the name %s is found in %s, whatever the spelling', (name, text) => {
    const redacted = redactFact(text, [name]);
    expect(redacted.startsWith(PERSON_PLACEHOLDER)).toBe(true);
    // Nothing of the name is left: no letter, mark or tatweel before the rest of the fact.
    expect(redacted.slice(PERSON_PLACEHOLDER.length, PERSON_PLACEHOLDER.length + 1)).toBe(' ');
  });

  test('a name written with marks keeps the rest of the text as written', () => {
    // The sukun after the last letter goes with the name; the prefix «وب» stays.
    expect(redactFact('قابلت حَسَنْ وبحســن امبارح', ['حسن'])).toBe(
      `قابلت ${PERSON_PLACEHOLDER} وب${PERSON_PLACEHOLDER} امبارح`,
    );
  });

  test('«لل» before a name is a prefix too', () => {
    expect(redactFact('قلت للحسن امبارح', ['حسن'])).toBe(`قلت لل${PERSON_PLACEHOLDER} امبارح`);
  });

  test('a format control is a word boundary, also where it glues the name to the next word', () => {
    expect(redactFact('حسن\u200Bعيان', ['حسن'])).toBe(`${PERSON_PLACEHOLDER}\u200Bعيان`);
    expect(redactFact('قابلت\u200Fحسن', ['حسن'])).toBe(`قابلت\u200F${PERSON_PLACEHOLDER}`);
    // Without the control, the same letters are one other word.
    expect(redactFact('حسنعيان', ['حسن'])).toBe('حسنعيان');
  });

  test.each([
    ['ابوعلي عنده سكر', 'أبو علي'],
    ['أبو-علي عنده سكر', 'ابو علي'],
    ['Abu-Ali 3ando sokkar', 'abu ali'],
    ['AbuAli 3ando sokkar', 'Abu Ali'],
  ])('a name of two words is found written together or hyphenated: %s', (text, name) => {
    expect(redactFact(text, [name]).startsWith(`${PERSON_PLACEHOLDER} `)).toBe(true);
  });

  test('idioms in which a name is an ordinary word stay', () => {
    expect(redactFact('لحسن الحظ حسن خف', ['حسن'])).toBe(`لحسن الحظ ${PERSON_PLACEHOLDER} خف`);
    expect(redactFact('عمل كده بحسن نية', ['حسن'])).toBe('عمل كده بحسن نية');
  });

  test('contact details are cut out', () => {
    const redacted = redactFact('كلمه على 01012345678 أو hassan@example.com', []);
    expect(redacted).not.toMatch(/0101|example/);
  });

  test.each([
    ['حسابه @hassan_eg على إنستجرام', 'حسابه على إنستجرام'],
    ['بيرد في الخاص على @hassan.eg.', 'بيرد في الخاص على.'],
    ['الأكونت (@حسن_مصر) بتاعه', 'الأكونت () بتاعه'],
  ])('a social handle is cut out: %s', (text, expected) => {
    expect(redactFact(text, [])).toBe(expected);
  });

  test('a handle with a long run of dots is trimmed in linear time', () => {
    const dots = (n: number) => `حسابه @hassan${'.'.repeat(n)}x`;
    expect(redactFact('حسابه @hassan_eg...', [])).toBe('حسابه...');
    const started = performance.now();
    redactFact(dots(100_000), []);
    // The regex trim took ≈ 13 s here; the backward scan takes milliseconds.
    expect(performance.now() - started).toBeLessThan(2000);
  });

  test('the @ of an email is no handle; the email goes as a contact detail', () => {
    expect(redactFact('إيميله hassan@example.com', [])).toBe('إيميله');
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
    await askFactSensitivity({ client, task, tenantId, budget: 'ok' }, { ...CLEAN, tainted: true });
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
    expect(
      await checkFactSensitivity({ client, task, tenantId, budget: 'ok' }, CLEAN),
    ).toMatchObject({
      sensitive: false,
      layer2: { status: 'answered', sensitivity: 'none' },
    });
  });

  test('a euphemism with no lexicon hit is caught by the model', async () => {
    const { client } = answering({ sensitivity: 'sensitive', categories: ['health'] });
    expect(
      await checkFactSensitivity({ client, task, tenantId, budget: 'ok' }, EUPHEMISM),
    ).toMatchObject({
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
        { client, task, tenantId, budget: 'ok' },
        { text: 'حسن عنده سكر', names: ['حسن'], tainted: false },
      ),
    ).toMatchObject({ sensitive: true, reasons: ['lexicon'] });
  });

  test('unsure is sensitive', async () => {
    const { client } = answering({ sensitivity: 'unsure', categories: [] });
    expect(
      await checkFactSensitivity({ client, task, tenantId, budget: 'ok' }, CLEAN),
    ).toMatchObject({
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
    expect(
      await checkFactSensitivity({ client, task, tenantId, budget: 'ok', onFailure }, CLEAN),
    ).toMatchObject({
      sensitive: true,
      reasons: ['failed'],
      layer2: { status: 'failed', reason },
    });
    expect(onFailure).toHaveBeenCalledOnce();
  });

  test('any other error is a failed layer 2 too', async () => {
    const { client } = failing(new TypeError('a bug'));
    expect(
      await checkFactSensitivity({ client, task, tenantId, budget: 'ok' }, CLEAN),
    ).toMatchObject({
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
      await checkFactSensitivity({ client, task, tenantId, budget: 'ok', timeoutMs: 20 }, CLEAN),
    ).toMatchObject({ sensitive: true, layer2: { status: 'failed', reason: 'timeout' } });
    expect(calls[0]?.signal?.aborted).toBe(true);
  });

  test('no model to ask (the task is off, or greedy at the cap) is sensitive without a call', async () => {
    const { client, calls } = answering({ sensitivity: 'none', categories: [] });
    for (const resolved of [null, { ...task, enabled: false }]) {
      expect(
        await checkFactSensitivity({ client, task: resolved, tenantId, budget: 'ok' }, CLEAN),
      ).toMatchObject({ sensitive: true, layer2: { status: 'failed', reason: 'no_chain' } });
    }
    expect(calls).toHaveLength(0);
  });

  test('at the budget cap the runner routes to greedy itself: no call, sensitive', async () => {
    const { client, calls } = answering({ sensitivity: 'none', categories: [] });
    expect(
      await checkFactSensitivity({ client, task, tenantId, budget: 'capped' }, CLEAN),
    ).toMatchObject({ sensitive: true, layer2: { status: 'failed', reason: 'no_chain' } });
    expect(calls).toHaveLength(0);
  });

  test('a request that cannot even be built is a failed layer 2, never a throw', async () => {
    const { client, calls } = answering({ sensitivity: 'none', categories: [] });
    const onFailure = vi.fn();
    expect(
      await checkFactSensitivity(
        // A boundary of the wrong shape makes the delimiter throw.
        { client, task, tenantId, budget: 'ok', onFailure, delimit: { random: () => 'NOT OK' } },
        CLEAN,
      ),
    ).toMatchObject({ sensitive: true, layer2: { status: 'failed', reason: 'unavailable' } });
    expect(calls).toHaveLength(0);
    expect(onFailure).toHaveBeenCalledOnce();
  });

  test('no more than MEMORY_FACT_MAX characters of a fact reach the model', async () => {
    const { client, calls } = answering({ sensitivity: 'none', categories: [] });
    const long = `${'ا'.repeat(MEMORY_FACT_MAX)}${'ب'.repeat(100_000)}`;
    await askFactSensitivity({ client, task, tenantId, budget: 'ok' }, { ...CLEAN, text: long });
    const user = calls[0]?.messages[1]?.content as string;
    expect(user).toContain('ا'.repeat(MEMORY_FACT_MAX));
    expect(user).not.toContain('ب');
  });

  test('factCheckEntry gives the trimmed text and the answer, as factChecks wants them', async () => {
    const { client, calls } = answering({ sensitivity: 'unsure', categories: ['health'] });
    expect(
      await factCheckEntry(
        { client, task, tenantId, budget: 'ok' },
        { ...EUPHEMISM, text: `  ${EUPHEMISM.text}\n` },
      ),
    ).toEqual([
      EUPHEMISM.text,
      { status: 'answered', sensitivity: 'unsure', categories: ['health'] },
    ]);
    expect(calls).toHaveLength(1);
  });

  test("the caller's own cancellation is passed on, not read as an answer", async () => {
    const stop = new AbortController();
    stop.abort();
    const { client } = failing(new AiError('E_AI_CANCELLED', 'stopped'));
    await expect(
      checkFactSensitivity({ client, task, tenantId, budget: 'ok', signal: stop.signal }, CLEAN),
    ).rejects.toMatchObject({ code: 'E_AI_CANCELLED' });
  });
});
