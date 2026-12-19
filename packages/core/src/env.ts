// SPDX-License-Identifier: AGPL-3.0-only
import type { z } from 'zod';

/** Lists every invalid variable by name. It never contains values, which may be secrets. */
export class EnvError extends Error {
  override name = 'EnvError';
}

/**
 * Validates the environment of an app. The caller passes the variables in; `core` never reads them.
 *
 * A blank value counts as unset, because Compose passes `${VAR}` as "" when VAR is missing.
 */
export function parseEnv<Schema extends z.ZodType>(
  schema: Schema,
  variables: Record<string, string | undefined>,
): z.output<Schema> {
  const present = Object.fromEntries(
    Object.entries(variables).filter(([, value]) => value?.trim()),
  );
  const result = schema.safeParse(present);
  if (result.success) return result.data;

  const problems = result.error.issues.map(({ path, message }) => {
    const name = path.join('.');
    return `  ${name}: ${name in present ? message : 'missing'}`;
  });
  throw new EnvError(`Invalid environment variables:\n${problems.join('\n')}`);
}
