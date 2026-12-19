// SPDX-License-Identifier: AGPL-3.0-only
// Writes the OpenAPI document to the path given as the first argument.
import { writeFile } from 'node:fs/promises';
import { createApp } from './app.js';
import { createOpenApiDocument } from './openapi.js';

const [, , target = 'dist/openapi.json'] = process.argv;
const app = await createApp({ logger: false });
await app.init();
await writeFile(target, `${JSON.stringify(createOpenApiDocument(app), null, 2)}\n`);
await app.close();
