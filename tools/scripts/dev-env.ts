// SPDX-License-Identifier: AGPL-3.0-only
// Gives each app its local settings: copies .env.example to .env where there is no .env yet.
import { constants, copyFileSync, existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Returns the apps that got a new .env. Never touches an existing one. */
export function createEnvFiles(appsDir: string): string[] {
  return readdirSync(appsDir).filter((app) => {
    const [example, target] = [join(appsDir, app, '.env.example'), join(appsDir, app, '.env')];
    if (!existsSync(example) || existsSync(target)) return false;
    copyFileSync(example, target, constants.COPYFILE_EXCL);
    return true;
  });
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const app of createEnvFiles(resolve(import.meta.dirname, '../../apps'))) {
    console.log(`Created apps/${app}/.env from .env.example.`);
  }
}
