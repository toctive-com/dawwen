// SPDX-License-Identifier: AGPL-3.0-only
// Fails when the web view of the desktop app gets more rights than 02-architecture §9.7 allows.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/** Not `shell`: it starts programs. `fs` and `opener` have rules of their own below. */
const PLUGINS = [
  ...['autostart', 'deep-link', 'fs', 'global-shortcut', 'notification', 'opener', 'updater'],
];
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

/** The plugins in Cargo.toml that are not allowed. */
export function refusedPlugins(cargoToml: string): string[] {
  return [...cargoToml.matchAll(/\btauri-plugin-([\w-]+)/g)]
    .map(([, plugin = '']) => plugin)
    .filter((plugin) => !PLUGINS.includes(plugin));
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
    ...refusedPlugins(read('Cargo.toml')).map(
      (name) => `Cargo.toml: the plugin ${name} is not allowed`,
    ),
  ];
  for (const error of errors) console.error(`apps/desktop/src-tauri/${error}`);
  if (errors.length > 0) process.exitCode = 1;
}
