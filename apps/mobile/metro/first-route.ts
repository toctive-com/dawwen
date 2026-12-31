// SPDX-License-Identifier: AGPL-3.0-only
// What metro.config.ts swaps in the web build to keep the JavaScript of its first route small (T0.7-19, 06-quality §5).
// Metro bundles whole modules: a library that re-exports everything from one index brings all of it, used or not.
// Each swap replaces such an index, for the one importer that needs a small part of it, by a module with just that
// part. The phones keep the libraries as they are: their bundle is not downloaded on every visit.
import { join } from 'node:path';

export interface Places {
  /** apps/mobile/src, where the stand-ins are. */
  src: string;
  /** The folder of the package libphonenumber-js. */
  phoneLibrary: string;
  /** The folder of the package @powersync/web. */
  powerSyncWeb: string;
}

/** Zod's index of its ~50 languages, as its own entry modules import it: see src/zod-locales.ts. */
const isZodLocales = (moduleName: string, from: string): boolean =>
  moduleName === '../locales/index.js' &&
  /[\\/]zod[\\/]v4[\\/](?:classic[\\/]external|core[\\/]index|mini[\\/]external)\.js$/.test(from);

/** libphonenumber-js as `normalizePhone` of @dawwen/core imports it: see src/phone-numbers.ts. */
const isCorePhone = (moduleName: string, from: string): boolean =>
  moduleName === 'libphonenumber-js' &&
  /[\\/](?:packages[\\/]core|@dawwen[\\/]core)[\\/](?:dist[\\/]phone\.js|src[\\/]phone\.ts)$/.test(
    from,
  );

/** The one module of libphonenumber-js that src/phone-numbers.ts takes, which its `exports` do not list. */
const PHONE_PARSER = 'libphonenumber-js/es6/parsePhoneNumber.js';

/**
 * PowerSync's build for React Native on the web, which its `exports` give to the condition `react-native-web` that Metro
 * does not set. Its default build starts workers of its own with `new Worker(new URL(…))`, and one of them loads SQLite
 * with `import()`: Expo then splits the whole export the legacy way, which puts every module that two routes share
 * into the first route (`experiments.chunking` in app.config.ts). This build has no such workers: it needs the URLs of
 * the app's own, which src/sync/database.ts gives.
 */
export const POWERSYNC_FOR_METRO = 'dist/index.react_native_web.js';

/** The stand-ins, by what they replace. */
export const standIns = ({ src }: Places) => ({
  zodLocales: join(src, 'zod-locales.ts'),
  phoneNumbers: join(src, 'phone-numbers.ts'),
});

/**
 * The file that answers `moduleName`, imported by the file `from`, in a bundle for `platform`, or `undefined` for
 * Metro's own resolution.
 */
export function firstRouteFile(
  places: Places,
  moduleName: string,
  from: string,
  platform: string | null,
): string | undefined {
  if (platform !== 'web') return undefined;
  const files = standIns(places);
  if (isZodLocales(moduleName, from)) return files.zodLocales;
  if (isCorePhone(moduleName, from)) return files.phoneNumbers;
  if (moduleName === '@powersync/web') return join(places.powerSyncWeb, POWERSYNC_FOR_METRO);
  if (moduleName === PHONE_PARSER && from === files.phoneNumbers)
    return join(places.phoneLibrary, 'es6/parsePhoneNumber.js');
  return undefined;
}
