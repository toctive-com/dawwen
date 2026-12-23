// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { z } from 'zod';
import { renderEnvExample } from './env-example.ts';

test('documents required, defaulted and enumerated variables', () => {
  const schema = z.object({
    URL: z.url().meta({ description: 'Where.', example: 'https://example.com' }),
    PORT: z.string().default('80').transform(Number).meta({ description: 'Port.' }),
    MODE: z.enum(['a', 'b']).default('a').meta({ description: 'Mode.' }),
  });
  expect(renderEnvExample(schema).split('\n').slice(2).join('\n')).toBe(`# Where.
# Required.
URL=https://example.com

# Port.
# Default: 80.
# PORT=80

# Mode.
# Default: a. One of: a, b.
# MODE=a
`);
});

test('refuses undocumented variables and required ones without an example', () => {
  expect(() => renderEnvExample(z.object({ A: z.string().default('') }))).toThrow(/A needs a desc/);
  const required = z.object({ A: z.string().meta({ description: 'A.' }) });
  expect(() => renderEnvExample(required)).toThrow(/A is required/);
});

test('marks secrets and generated values, under the header it is given', () => {
  const schema = z.object({
    TOKEN: z.string().meta({ description: 'Token.', example: 'dev-token', secret: true }),
    CONFIG: z.string().meta({ description: 'Config.', example: 'x', generated: true }),
  });
  expect(renderEnvExample(schema, '# Header.\n\n')).toBe(`# Header.

# Token.
# Required. Secret.
TOKEN=dev-token

# Config.
# Required. Written by \`pnpm compose:env\`.
CONFIG=x
`);
});
