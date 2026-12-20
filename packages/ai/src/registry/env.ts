// SPDX-License-Identifier: AGPL-3.0-only
// The layer for whoever runs the server, such as during the outage of a vendor (03-ai §1.3):
// DAWWEN_AI__<TASK>__MODEL, __FALLBACKS (comma list) and __PARAMS (JSON), with EXTRACT_ITEMS for `extract.items`.
import { EnvError } from '@dawwen/core';
import type { z } from 'zod';
import { TASK_KEYS, type TaskKey } from './defaults.js';
import { fallbacksSchema, modelSchema, type Override, paramsSchema } from './override.js';

export type Overrides = Partial<Record<TaskKey, Override>>;

const PREFIX = 'DAWWEN_AI__';
const TASK_OF = new Map(
  TASK_KEYS.map((key) => [key.toUpperCase().replaceAll('.', '_'), key] as const),
);

function parseField(field: string | undefined, value: string): z.ZodSafeParseResult<Override> {
  switch (field) {
    case 'MODEL':
      return modelSchema.transform((primary) => ({ primary })).safeParse(value);
    case 'FALLBACKS':
      return fallbacksSchema
        .transform((fallbacks) => ({ fallbacks }))
        .safeParse(value.split(',').map((model) => model.trim()));
    case 'PARAMS':
      return paramsSchema.transform((params) => ({ params })).safeParse(parseJson(value));
    case undefined:
    default:
      throw new EnvError('must end in __MODEL, __FALLBACKS or __PARAMS');
  }
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    throw new EnvError('must be JSON');
  }
}

/** Throws an EnvError with every wrong variable, so a typing error does not go unnoticed. A blank value counts as unset. */
export function parseAiEnv(variables: Record<string, string | undefined>): Overrides {
  const overrides: Overrides = {};
  const problems: string[] = [];
  for (const [name, value] of Object.entries(variables)) {
    if (!name.startsWith(PREFIX) || !value?.trim()) continue;
    const [task = '', field, ...rest] = name.slice(PREFIX.length).split('__');
    const key = TASK_OF.get(task);
    try {
      if (!key) throw new EnvError('no such task');
      const result = parseField(rest.length > 0 ? undefined : field, value.trim());
      if (!result.success) {
        // The message about an unknown field repeats it, and it could be a key in the wrong place.
        const messages = result.error.issues.map(({ code, message }) =>
          code === 'unrecognized_keys' ? 'has an unknown field' : message,
        );
        throw new EnvError(messages.join('; '));
      }
      overrides[key] = { ...overrides[key], ...result.data };
    } catch (error) {
      if (!(error instanceof EnvError)) throw error;
      problems.push(`  ${name}: ${error.message}`);
    }
  }
  if (problems.length > 0) {
    throw new EnvError(`Invalid environment variables:\n${problems.join('\n')}`);
  }
  return overrides;
}
