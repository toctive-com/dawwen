// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { createFakeAi, UnknownFixtureError } from './fake-ai.js';
import { fixtureAudio } from './fixture-audio.js';
import { fixtureKey } from './fixture-key.js';

const { signal } = new AbortController();

test('a voice note goes from audio to items without a network', async () => {
  const ai = createFakeAi();
  const { text } = await ai.stt.transcribe({ audio: fixtureAudio('supplier-call'), signal });
  expect(text).toContain('المورد');
  const input = { transcript: text };
  const { output, costUsd } = await ai.llm.generate({ task: 'extract.items', input, signal });
  expect(output).toMatchObject({ items: [{ workspace: 'مطعم زايد' }] });
  expect(costUsd).toBe(0);
});

test('speech output is a stable WAV file', async () => {
  const { tts } = createFakeAi({ tts: [{ text: 'تمام' }] });
  const first = await tts.synthesize({ text: 'تمام', signal });
  expect(Buffer.from(first.slice(0, 4)).toString()).toBe('RIFF');
  expect(await tts.synthesize({ text: 'تمام', signal })).toEqual(first);
});

test('unknown inputs fail loudly, and the error does not repeat the input', async () => {
  const ai = createFakeAi();
  const input = { transcript: 'كلام خاص' };
  const call = ai.llm.generate({ task: 'extract.items', input, signal });
  await expect(call).rejects.toThrow(UnknownFixtureError);
  await expect(call).rejects.not.toThrow(/كلام خاص/);
  await expect(ai.stt.transcribe({ audio: new Uint8Array(4), signal })).rejects.toThrow(
    UnknownFixtureError,
  );
  await expect(ai.tts.synthesize({ text: 'غير معروف', signal })).rejects.toThrow(
    UnknownFixtureError,
  );
});

test('the same input for another task is another fixture', async () => {
  const input = { q: 1 };
  const { llm } = createFakeAi({ llm: [{ task: 'a', input, output: 'A' }] });
  await expect(llm.generate({ task: 'a', input, signal })).resolves.toMatchObject({ output: 'A' });
  await expect(llm.generate({ task: 'b', input, signal })).rejects.toThrow(UnknownFixtureError);
});

test('changing an answer does not change the fixture, and an aborted call rejects', async () => {
  const { llm } = createFakeAi({ llm: [{ task: 'a', input: 1, output: { list: [1] } }] });
  const request = { task: 'a', input: 1, signal };
  ((await llm.generate(request)).output as { list: number[] }).list.push(2);
  expect((await llm.generate(request)).output).toEqual({ list: [1] });
  await expect(llm.generate({ ...request, signal: AbortSignal.abort() })).rejects.toThrow();
});

test('keys ignore property order but not values or array order', () => {
  expect(fixtureKey({ a: 1, b: { c: 2, d: 3 } })).toBe(fixtureKey({ b: { d: 3, c: 2 }, a: 1 }));
  expect(fixtureKey({ a: 1 })).not.toBe(fixtureKey({ a: 2 }));
  expect(fixtureKey([1, 2])).not.toBe(fixtureKey([2, 1]));
  expect(fixtureKey(fixtureAudio('a'))).not.toBe(fixtureKey(fixtureAudio('b')));
});

test.each([
  new Map([[1, 2]]),
  new Set([1]),
  new Date(0),
  Number.NaN,
  [undefined],
  { nested: new Uint16Array(2) },
  undefined,
])('refuses to key %s, which JSON would confuse with another input', (input) => {
  expect(() => fixtureKey(input)).toThrow(TypeError);
});

test('nested bytes are keyed by content, and undefined properties count as absent', () => {
  expect(fixtureKey({ a: new Uint8Array([1]) })).not.toBe(fixtureKey({ a: { 0: 1 } }));
  expect(fixtureKey({ a: new Uint8Array([1]) })).not.toBe(fixtureKey({ a: new Uint8Array([2]) }));
  expect(fixtureKey({ a: 1, b: undefined })).toBe(fixtureKey({ a: 1 }));
});

test('two answers for one input are an error, and later changes to a fixture are ignored', async () => {
  const fixture = { task: 'a', input: 1, output: { list: [1] } };
  expect(() => createFakeAi({ llm: [fixture, fixture] })).toThrow(/same input/);
  const { llm } = createFakeAi({ llm: [fixture] });
  fixture.output.list.push(2);
  expect((await llm.generate({ task: 'a', input: 1, signal })).output).toEqual({ list: [1] });
});
