// SPDX-License-Identifier: AGPL-3.0-only
import { fixtureAudio } from './fixture-audio.js';
import { fixtureKey } from './fixture-key.js';
import {
  type LlmFixture,
  llmFixtures,
  type SttFixture,
  sttFixtures,
  type TtsFixture,
  ttsFixtures,
} from './fixtures.js';

/** Thrown for an input without a fixture: a fake must never invent an answer. */
export class UnknownFixtureError extends Error {
  override name = 'UnknownFixtureError';

  constructor(kind: string, key: string) {
    super(`No ${kind} fixture for input ${key.slice(0, 12)}. Add one in packages/testing/src/ai.`);
  }
}

/** Deterministic stand-ins for the LLM, speech-to-text and text-to-speech providers (AI_FAKE=1). */
export function createFakeAi(
  extra: { llm?: LlmFixture[]; stt?: SttFixture[]; tts?: TtsFixture[] } = {},
) {
  const llm = table('LLM', [...llmFixtures, ...(extra.llm ?? [])], ({ task, input, output }) => [
    { task, input },
    output,
  ]);
  const stt = table('speech-to-text', [...sttFixtures, ...(extra.stt ?? [])], (fixture) => [
    fixtureAudio(fixture.audio),
    fixture.text,
  ]);
  const tts = table('text-to-speech', [...ttsFixtures, ...(extra.tts ?? [])], ({ text }) => [
    text,
    fixtureAudio(text),
  ]);

  return {
    llm: {
      id: 'fake',
      async generate(request: { task: string; input: unknown; signal: AbortSignal }) {
        request.signal.throwIfAborted();
        const output = llm({ task: request.task, input: request.input });
        return Promise.resolve({ output: structuredClone(output), model: 'fake', costUsd: 0 });
      },
    },
    stt: {
      id: 'fake',
      async transcribe(request: { audio: Uint8Array; signal: AbortSignal }) {
        request.signal.throwIfAborted();
        const text = stt(request.audio);
        return Promise.resolve({ text, provider: 'fake', model: 'fake', costUsd: 0 });
      },
    },
    tts: {
      id: 'fake',
      async synthesize(request: { text: string; signal: AbortSignal }) {
        request.signal.throwIfAborted();
        return Promise.resolve(tts(request.text).slice());
      },
    },
  };
}

export type FakeAi = ReturnType<typeof createFakeAi>;

function table<Fixture, Output>(
  kind: string,
  fixtures: Fixture[],
  entry: (fixture: Fixture) => [input: unknown, output: Output],
): (input: unknown) => Output {
  const outputs = new Map<string, Output>();
  for (const fixture of fixtures) {
    const [input, output] = entry(fixture);
    const key = fixtureKey(input);
    if (outputs.has(key)) throw new Error(`Two ${kind} fixtures have the same input`);
    outputs.set(key, structuredClone(output));
  }
  return (input) => {
    const key = fixtureKey(input);
    if (!outputs.has(key)) throw new UnknownFixtureError(kind, key);
    return outputs.get(key) as Output;
  };
}
