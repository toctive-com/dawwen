// SPDX-License-Identifier: AGPL-3.0-only
// The Metro configuration of Expo, plus the modules that keep the first route of the web export small
// (metro/first-route.ts).
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { firstRouteFile, type Places } from './metro/first-route.ts';

/** The part of Metro's resolver that this file uses. Its own types would bring Metro's ~100 into the app's program. */
interface ResolutionContext {
  originModulePath: string;
  resolveRequest: Resolver;
}
type Resolution = { type: 'sourceFile'; filePath: string } | { type: string };
type Resolver = (
  context: ResolutionContext,
  moduleName: string,
  platform: string | null,
) => Resolution;
interface MetroConfig {
  resolver: { resolveRequest?: Resolver | null };
}

const require = createRequire(import.meta.url);
const { getDefaultConfig } = require('expo/metro-config') as {
  getDefaultConfig: (projectRoot: string) => MetroConfig;
};

const root = import.meta.dirname;
const places: Places = {
  src: join(root, 'src'),
  phoneLibrary: dirname(require.resolve('libphonenumber-js/package.json')),
  // The package exports no package.json; its entry is lib/index.js.
  powerSyncWeb: dirname(dirname(require.resolve('@powersync/web'))),
};

const defaults = getDefaultConfig(root);

const resolveRequest: Resolver = (context, moduleName, platform) => {
  const filePath = firstRouteFile(places, moduleName, context.originModulePath, platform);
  if (filePath) return { type: 'sourceFile', filePath };
  return context.resolveRequest(context, moduleName, platform);
};

export default { ...defaults, resolver: { ...defaults.resolver, resolveRequest } };
