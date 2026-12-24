// SPDX-License-Identifier: AGPL-3.0-only
// `pnpm e2e:pseudo`: the screenshots once per pseudo-locale. Each run has its own development server, started anew with
// an empty cache, because Expo writes EXPO_PUBLIC_PSEUDO_LOCALE into the bundle.
import { spawnSync } from 'node:child_process';

const PSEUDO_LOCALES = ['en-XA', 'ar-XB'];

let failed = false;
for (const locale of PSEUDO_LOCALES) {
  const { status } = spawnSync(
    'pnpm',
    ['exec', 'playwright', 'test', '--config', 'pseudo', ...process.argv.slice(2)],
    { stdio: 'inherit', env: { ...process.env, EXPO_PUBLIC_PSEUDO_LOCALE: locale } },
  );
  failed ||= status !== 0;
}
process.exit(failed ? 1 : 0);
