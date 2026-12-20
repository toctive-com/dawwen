// SPDX-License-Identifier: AGPL-3.0-only
// `pnpm ai:catalog`: replaces packages/ai/catalog.snapshot.json with OpenRouter's current models. Needs no key.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fetchCatalog } from '@dawwen/ai';

const models = await fetchCatalog();
// One line per model, so that a diff shows which ones changed.
const lines = models.map((model) => `    ${JSON.stringify(model)}`).join(',\n');
writeFileSync(
  resolve(import.meta.dirname, '../../packages/ai/catalog.snapshot.json'),
  `{\n  "takenAt": "${new Date().toISOString()}",\n  "models": [\n${lines}\n  ]\n}\n`,
);
console.log(`${models.length} models. Now run the tests of packages/ai: they check the defaults.`);
