// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { fetchCatalog } from './openrouter.js';

const listed = (id: string, more: object = {}) => ({
  id,
  context_length: 8000,
  architecture: { input_modalities: ['text'], output_modalities: ['text'] },
  pricing: { prompt: '0.000001', completion: '0.000002' },
  supported_parameters: [],
  ...more,
});
const answers: Record<string, unknown[]> = {
  '/endpoints/zdr': [
    { model_id: 'b/full', safety_retention: true },
    { model_id: 'b/full', safety_retention: false },
    { model_id: 'a/plain', safety_retention: true },
  ],
  '/models': [
    listed('b/full', {
      context_length: 500_000,
      architecture: {
        input_modalities: ['text', 'image', 'audio'],
        output_modalities: ['text', 'audio'],
      },
      supported_parameters: ['tools', 'structured_outputs', 'temperature'],
      reasoning: { mandatory: true, supported_efforts: ['high', 'low'], default_effort: 'low' },
      expiration_date: '2027-01-20',
    }),
    listed('b/full:batch'),
    listed('a/plain'),
    listed('a/plain:free'),
    listed('~a/plain-latest'),
    listed('router/auto', { pricing: { prompt: '-1', completion: '-1' } }),
  ],
  '/embeddings/models': [
    listed('openai/text-embedding-3-small', {
      architecture: { input_modalities: ['text'], output_modalities: ['embeddings'] },
    }),
  ],
  '/models?output_modalities=transcription': [
    listed('c/ears', {
      context_length: 0,
      architecture: { input_modalities: ['audio'], output_modalities: ['transcription'] },
    }),
  ],
  '/models?output_modalities=speech': [
    listed('c/mouth', {
      architecture: { input_modalities: ['text'], output_modalities: ['speech'] },
    }),
  ],
};
const get = (url: string) =>
  Promise.resolve({ data: answers[url.replace('https://openrouter.ai/api/v1', '')] });

test('keeps the models that a task can name, with what they can do', async () => {
  const models = await fetchCatalog(get);
  expect(models.map(({ id, kind, capabilities }) => [id, kind, capabilities])).toEqual([
    ['a/plain', 'chat', []],
    [
      'b/full',
      'chat',
      ['tools', 'structured', 'audio_in', 'image_in', 'audio_out', 'long_ctx', 'temperature'],
    ],
    ['c/ears', 'transcription', ['audio_in']],
    ['c/mouth', 'speech', ['audio_out']],
    ['openai/text-embedding-3-small', 'embedding', ['embeddings']],
  ]);
  expect(models[0]).toMatchObject({ hasBatch: false, hasZdr: false, expiresOn: null });
  expect(models[1]).toMatchObject({ hasBatch: true, hasZdr: true, expiresOn: '2027-01-20' });
  expect(models.slice(0, 2).map(({ reasoning }) => reasoning)).toEqual([
    null,
    { mandatory: true, efforts: ['high', 'low'] },
  ]);
  expect(models[2]).toMatchObject({ contextLength: null, path: 'audio.transcriptions' });
  expect(models[4]?.dims).toEqual([1536]);
});

test('fails when a list has another form', async () => {
  await expect(fetchCatalog(() => Promise.resolve({ error: 'down' }))).rejects.toThrow();
});
