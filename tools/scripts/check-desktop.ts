// SPDX-License-Identifier: AGPL-3.0-only
// Fails when the web view of the desktop app gets more rights than 02-architecture §9.7 allows.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/**
 * Not `shell`: it starts programs. `fs` and `opener` have rules of their own below. `single-instance` gives the web view
 * no commands: it only ends a second start of the app.
 */
const PLUGINS = [
  ...['autostart', 'deep-link', 'fs', 'global-shortcut', 'notification', 'opener'],
  ...['single-instance', 'updater'],
];
/** A server that reads and clicks everything, for the end-to-end tests. Only the feature `e2e` may bring it. */
const TEST_PLUGIN = 'wdio-webdriver';
/** The only lines that may name it. */
const TEST_PLUGIN_LINES = [
  /^tauri-plugin-wdio-webdriver = \{ version = "[^"]+", optional = true \}$/,
  /^e2e = \["dep:tauri-plugin-wdio-webdriver"\]$/,
];
/** Windows made by a script would not have the rules of `lib.rs`. */
const REFUSED_CORE = /create|devtools|eval|proxy/;
/** Others, such as `allow-home-read-recursive`, bring their own directories. */
const FS_COMMANDS =
  /^allow-(copy-file|exists|mkdir|read-dir|read-file|read-text-file|remove|rename|stat|write-file|write-text-file)$/;
const REFUSED_FEATURES = /["'/](devtools|protocol-asset|macos-private-api|unstable)["']/g;
/** The directories that belong to the app. */
const APP_DATA = /^\$(APPDATA|APPLOCALDATA)(\/(?!.*\.\.)|$)/;
const SAFE_URL = /^(https:\/\/|mailto:)/;

const scopeSchema = z.array(
  z.union([z.string(), z.looseObject({ path: z.string() }), z.looseObject({ url: z.string() })]),
);
const permissionSchema = z.union([
  z.string().transform((identifier) => ({ identifier, allow: undefined })),
  z.object({ identifier: z.string(), allow: scopeSchema.optional(), deny: z.unknown().optional() }),
]);
/** Strict: `remote`, which gives rights to other sites, and everything that we do not know, fails. */
const capabilitySchema = z.strictObject({
  $schema: z.string().optional(),
  identifier: z.string(),
  description: z.string().optional(),
  windows: z.array(z.string()).min(1),
  platforms: z.array(z.string()).optional(),
  permissions: z.array(permissionSchema),
});

export function checkCapability(content: unknown): string[] {
  const parsed = capabilitySchema.safeParse(content);
  if (!parsed.success) return [z.prettifyError(parsed.error)];
  const { windows, permissions } = parsed.data;
  const errors = windows
    .filter((window) => !/^[\w-]+$/.test(window))
    .map((window) => `name each window, not "${window}"`);
  for (const { identifier, allow } of permissions) {
    const [plugin = '', ...rest] = identifier.split(':');
    const name = rest.at(-1) ?? '';
    if (plugin !== 'core' && !PLUGINS.includes(plugin)) {
      errors.push(`"${identifier}" is not of an allowed plugin`);
    }
    if (!/^[a-z][a-z0-9-]*$/.test(name) || name === 'default') {
      errors.push(`"${identifier}" is more than one permission`);
    }
    if (plugin === 'core' ? REFUSED_CORE.test(name) : plugin === 'fs' && !FS_COMMANDS.test(name)) {
      errors.push(`"${identifier}" gives too much`);
    }
    const scope = (allow ?? []).map((entry) =>
      typeof entry === 'string' ? entry : String('path' in entry ? entry.path : entry.url),
    );
    if (plugin === 'opener') errors.push(...scopeErrors(identifier, scope, SAFE_URL));
    if (plugin === 'fs') errors.push(...scopeErrors(identifier, scope, APP_DATA));
  }
  return errors;
}

function scopeErrors(identifier: string, scope: string[], allowed: RegExp): string[] {
  if (scope.length === 0) return [`"${identifier}" needs a list of what it may open`];
  return scope
    .filter((entry) => !allowed.test(entry))
    .map((entry) => `"${identifier}" may not open "${entry}"`);
}

const configSchema = z.object({
  app: z.object({
    withGlobalTauri: z.literal(false).optional(),
    security: z.object({
      csp: z.union([z.string().min(1), z.record(z.string(), z.unknown())]),
      capabilities: z.array(z.string()).min(1),
      dangerousDisableAssetCspModification: z.array(z.literal('style-src')),
      assetProtocol: z.object({ enable: z.literal(false) }).optional(),
      dangerousUseHttpScheme: z.never().optional(),
    }),
  }),
});

/** `capabilities` are the identifiers of the files: without a list, Tauri uses every file that it finds. */
export function checkConfig(content: unknown, capabilities: string[]): string[] {
  const parsed = configSchema.safeParse(content);
  if (!parsed.success) return [z.prettifyError(parsed.error)];
  const listed = [...parsed.data.app.security.capabilities].sort().join(', ');
  const found = [...capabilities].sort().join(', ');
  return listed === found ? [] : [`lists the capabilities ${listed}, but the files are ${found}`];
}

/** The plugins, and the features of Tauri, in Cargo.toml that are not allowed. */
export function refusedCrates(cargoToml: string): string[] {
  const lines = cargoToml.split('\n').map((line) => line.trim());
  const named = lines.filter((line) => line.includes(TEST_PLUGIN));
  // Another feature that contains `e2e` could turn it on in an installer.
  const isOnlyForTests =
    named.length === TEST_PLUGIN_LINES.length &&
    TEST_PLUGIN_LINES.every((allowed) => named.some((line) => allowed.test(line))) &&
    !lines.some((line) => !line.startsWith('#') && /["'/]e2e["']/.test(line));
  const plugins = [...cargoToml.matchAll(/\btauri-plugin-([\w-]+)/g)]
    .map(([, plugin = '']) => plugin)
    .filter((plugin) => !PLUGINS.includes(plugin))
    .filter((plugin) => plugin !== TEST_PLUGIN || !isOnlyForTests);
  const features = [...cargoToml.matchAll(REFUSED_FEATURES)].map(([, feature = '']) => feature);
  return [...plugins, ...features];
}

/** Tauri also reads `tauri.linux.conf.json`, `Tauri.toml` and more. They would win over the file that is checked. */
export function otherConfigs(files: string[]): string[] {
  return files.filter(
    (file) => /^tauri\b.*\.(json5?|toml)$/i.test(file) && file !== 'tauri.conf.json',
  );
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const tauri = resolve(import.meta.dirname, '../../apps/desktop/src-tauri');
  const read = (path: string) => readFileSync(join(tauri, path), 'utf8');
  const json = (path: string): unknown => JSON.parse(read(path));
  const files = readdirSync(join(tauri, 'capabilities')).map((file) => `capabilities/${file}`);
  const identifiers = files.map((file) =>
    String((json(file) as { identifier: unknown }).identifier),
  );
  const errors = [
    ...files.flatMap((file) => checkCapability(json(file)).map((error) => `${file}: ${error}`)),
    ...checkConfig(json('tauri.conf.json'), identifiers).map(
      (error) => `tauri.conf.json: ${error}`,
    ),
    ...refusedCrates(read('Cargo.toml')).map((name) => `Cargo.toml: ${name} is not allowed`),
    ...otherConfigs(readdirSync(tauri)).map((file) => `${file}: put everything in tauri.conf.json`),
  ];
  for (const error of errors) console.error(`apps/desktop/src-tauri/${error}`);
  if (errors.length > 0) process.exitCode = 1;
}
