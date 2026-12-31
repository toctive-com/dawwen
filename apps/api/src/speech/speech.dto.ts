// SPDX-License-Identifier: AGPL-3.0-only
import { MAX_SPEECH_KEY_LENGTH, SPEECH_PROVIDER_IDS } from '@dawwen/ai';
import { azureRegionSchema } from '@dawwen/core';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const speechProviderSchema = z
  .enum(SPEECH_PROVIDER_IDS)
  .meta({ description: 'A speech provider that Dawwen calls directly (03-ai §3.1)' });

const providerSchema = z
  .object({
    provider: speechProviderSchema,
    enabled: z.boolean(),
    needs_region: z.boolean().meta({ description: 'Azure: a key belongs to one region' }),
    region: z.string().nullable(),
    key: z
      .object({
        set: z.boolean(),
        set_at: z.iso.datetime({ offset: true }).nullable().meta({
          description:
            'When the key was stored or last replaced. Never the key, nor any piece of it',
        }),
      })
      .meta({ id: 'SpeechProviderKey' }),
    usable: z.boolean().meta({
      description: 'On, with a key and, where needed, a region: a model chain may use it',
    }),
  })
  .meta({ id: 'SpeechProvider' });

export class SpeechProviderDto extends createZodDto(providerSchema) {}

export class SpeechProviderListDto extends createZodDto(
  z
    .object({
      can_store_keys: z.boolean().meta({
        description:
          'False while the server has no master key (DAWWEN_MASTER_KEY): keys can be neither stored nor tested',
      }),
      providers: z.array(providerSchema),
    })
    .meta({ id: 'SpeechProviderList' }),
) {}

export class SpeechProviderParamsDto extends createZodDto(
  z.strictObject({ provider: speechProviderSchema }).meta({ id: 'SpeechProviderParams' }),
) {}

export class SpeechProviderChangeDto extends createZodDto(
  z
    .strictObject({
      enabled: z.boolean(),
      region: azureRegionSchema.nullable().optional().meta({
        description: 'Azure only, such as `westeurope`. Left out: the region stays',
      }),
    })
    .meta({ id: 'SpeechProviderChange' }),
) {}

export class SpeechKeyDto extends createZodDto(
  z
    .strictObject({
      key: z
        .string()
        .trim()
        .min(8)
        .max(MAX_SPEECH_KEY_LENGTH)
        // Printable, no spaces: anything else is not a key that was pasted whole.
        .regex(/^[\x21-\x7e]+$/)
        .meta({ description: 'Write-only: stored encrypted and never returned' }),
    })
    .meta({ id: 'SpeechKey' }),
) {}

export class SpeechTestDto extends createZodDto(
  z
    .object({
      ok: z.boolean(),
      heard: z.string().nullable().meta({
        description: 'What the provider heard when it read the test sentence back',
      }),
      reason: z
        .enum([
          'key_rejected',
          'rate_limited',
          'request_rejected',
          'provider_error',
          'timeout',
          'unreachable',
          'empty_transcript',
          'key_unreadable',
        ])
        .nullable()
        .meta({
          description:
            'Why the test failed. key_unreadable: the stored key cannot be opened with the master keys of the server, so the owner enters it again; nothing was sent',
        }),
      step: z.enum(['speak', 'transcribe']).nullable(),
      latency_ms: z.int(),
    })
    .meta({ id: 'SpeechTest' }),
) {}
