// SPDX-License-Identifier: AGPL-3.0-only
// [F0.4-AC10] PowerSync accepts only tokens for the audience `powersync` (02-architecture §4.2, T0.4-11). The service
// itself joins the integration stack with T0.5-05; until then its settings are checked here.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { parseDocument } from 'yaml';

const ROOT = resolve(import.meta.dirname, '../..');

test('[F0.4-AC10] PowerSync accepts only aud=powersync, from the JWKS of the API', () => {
  const document = parseDocument(
    readFileSync(join(ROOT, 'infra/powersync/service.yaml'), 'utf8'),
    // `!env NAME` is PowerSync's own tag: keep the name of the variable.
    { customTags: [{ tag: '!env', resolve: (name: string) => `env:${name}` }] },
  );
  expect(document.errors).toEqual([]);
  const auth = (document.toJS() as { client_auth?: Record<string, unknown> }).client_auth;
  // An API token (aud=api) is refused, and there is no shared secret that would accept a token PowerSync did not get.
  expect(auth).toEqual({ jwks_uri: 'env:PS_JWKS_URI', audience: ['powersync'] });
});
