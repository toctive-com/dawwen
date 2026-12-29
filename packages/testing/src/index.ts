// SPDX-License-Identifier: AGPL-3.0-only
// Test toolkit. It imports no other workspace package, so every package can use it in its tests.
export {
  SYNTH_SAMPLE_RATE,
  synthSpeechPcm,
  toInt16Pcm,
  type SynthOptions,
  type SynthSpan,
} from './audio/synthetic-speech.js';
export { FakeClock, MOMENTS } from './clock.js';
export { CONTAINER_STOP_MS } from './containers.js';
export { defineFactory, testId, type TenantRow } from './factory.js';
export { createFakeAi, type FakeAi, UnknownFixtureError } from './ai/fake-ai.js';
export type { LlmFixture, SttFixture, TtsFixture } from './ai/fixtures.js';
export { fixtureAudio } from './ai/fixture-audio.js';
export { fixtureKey } from './ai/fixture-key.js';
export { findPrivateTexts, PRIVATE_TEXTS } from './private-texts.js';
