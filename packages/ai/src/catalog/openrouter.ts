// SPDX-License-Identifier: AGPL-3.0-only
// Reads OpenRouter's public lists of models (03-ai §1.6). They need no key.
import type { AiModelKind, AiModelPath } from '@dawwen/core';
import { z } from 'zod';
import type { Capability, CatalogModel } from '../registry/types.js';

const API = 'https://openrouter.ai/api/v1';

const PATHS: Record<AiModelKind, AiModelPath> = {
  chat: 'chat',
  embedding: 'embeddings',
  transcription: 'audio.transcriptions',
  speech: 'audio.speech',
};

/** The prices of the last two are only in this form of the list. */
const LISTS: Record<AiModelKind, string> = {
  chat: '/models',
  embedding: '/embeddings/models',
  transcription: '/models?output_modalities=transcription',
  speech: '/models?output_modalities=speech',
};

const modelsSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      context_length: z.number().nullable(),
      architecture: z.object({
        input_modalities: z.array(z.string()),
        output_modalities: z.array(z.string()),
      }),
      pricing: z.record(z.string(), z.unknown()),
      supported_parameters: z.array(z.string()),
      reasoning: z
        .object({
          mandatory: z.boolean().optional(),
          supported_efforts: z.array(z.string()).nullish(),
        })
        .nullish(),
      expiration_date: z.string().nullish(),
    }),
  ),
});
type ListedModel = z.infer<typeof modelsSchema>['data'][number];

const zdrSchema = z.object({
  data: z.array(z.object({ model_id: z.string(), safety_retention: z.boolean() })),
});

/** OpenRouter does not say which sizes a model can give. From the providers' documentation (T0.9-90). */
const DIMS: Record<string, readonly number[]> = {
  'openai/text-embedding-3-small': [1536],
  'openai/text-embedding-3-large': [1536, 3072],
  'google/gemini-embedding-2': [768, 1536, 3072],
  'cohere/embed-5-fast': [1536, 2048],
  'cohere/embed-5-pro': [1536, 2048],
};

const LONG_CONTEXT = 500_000;

function capabilitiesOf({
  architecture: { input_modalities: input, output_modalities: output },
  supported_parameters: parameters,
  context_length: context,
}: ListedModel): Capability[] {
  const can: Record<Capability, boolean> = {
    tools: parameters.includes('tools'),
    structured: parameters.includes('structured_outputs'),
    audio_in: input.includes('audio'),
    image_in: input.includes('image'),
    audio_out: output.includes('audio') || output.includes('speech'),
    embeddings: output.includes('embeddings'),
    long_ctx: (context ?? 0) >= LONG_CONTEXT,
    temperature: parameters.includes('temperature'),
  };
  return (Object.keys(can) as Capability[]).filter((capability) => can[capability]);
}

export type FetchJson = (url: string) => Promise<unknown>;

const fetchJson: FetchJson = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
};

/** Every model that a task could use, sorted by id. */
export async function fetchCatalog(get: FetchJson = fetchJson): Promise<CatalogModel[]> {
  const zdr = zdrSchema.parse(await get(`${API}/endpoints/zdr`)).data;
  // An endpoint with "safety retention" may keep what it receives, so it is not zero retention (§7.5).
  const strict = new Set(zdr.filter((e) => !e.safety_retention).map((e) => e.model_id));

  const models: CatalogModel[] = [];
  for (const kind of Object.keys(LISTS) as AiModelKind[]) {
    const { data } = modelsSchema.parse(await get(API + LISTS[kind]));
    const ids = new Set(data.map(({ id }) => id));
    for (const model of data.filter(isFixedModel)) {
      models.push({
        id: model.id,
        kind,
        path: PATHS[kind],
        capabilities: capabilitiesOf(model),
        price: model.pricing,
        reasoning: model.reasoning
          ? {
              mandatory: model.reasoning.mandatory ?? false,
              // Missing and null differ: no levels to choose from, and all of them.
              efforts:
                model.reasoning.supported_efforts === undefined
                  ? []
                  : model.reasoning.supported_efforts,
            }
          : null,
        // Models for speech say 0.
        contextLength: model.context_length || null,
        dims: DIMS[model.id] ?? null,
        hasBatch: ids.has(`${model.id}:batch`),
        hasZdr: strict.has(model.id),
        expiresOn: model.expiration_date?.slice(0, 10) ?? null,
        deprecated: false,
      });
    }
  }
  return models.sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** Not a variant (`:free`), a name that moves to newer models (`~…-latest`), or a router without a price of its own. */
const isFixedModel = ({ id, pricing }: ListedModel) =>
  !id.includes(':') && !id.startsWith('~') && Number(pricing['prompt']) >= 0;
