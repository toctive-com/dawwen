// SPDX-License-Identifier: AGPL-3.0-only
// Dependency rules 1-6 of docs/plan/02-architecture.md §1. ESLint (per import) and dependency-cruiser
// (whole graph) both read this module, so the rules are written once.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { join, relative, sep } from 'node:path';

/**
 * @typedef {object} Unit One workspace package.
 * @property {string} name Package name, for example "@dawwen/db".
 * @property {string} id Workspace path, for example "packages/db".
 * @property {'apps' | 'packages' | 'tools'} kind
 * @property {boolean} serverOnly
 * @property {string[]} clientEntries Entries that client code may import although the rest is server code.
 *
 * @typedef {object} Place A file or import target, located inside a unit.
 * @property {Unit} unit
 * @property {string} entry First folder under src ("client" in src/client/x.ts), or "" for the package root.
 *
 * @typedef {{ rule: string, message: string }} Violation
 */

const KINDS = /** @type {const} */ (['apps', 'packages', 'tools']);

/** External packages `core` may use: validation, date/temporal, prayer times and phone numbers (rule 1). */
const CORE_EXTERNALS = new Set([
  'zod',
  'temporal-polyfill',
  'temporal-spec',
  'adhan',
  'libphonenumber-js',
]);

/**
 * Tests and tool configs (vitest.config.js) never ship, so they may use Node and the test toolchain.
 * Every other rule still applies to them.
 */
export const TEST_FILE = /(?:\.(?:test|spec|config)\.[cm]?[jt]sx?$)|(?:^|\/)tests?\//;
const TEST_TOOLS = new Set(['vitest', 'fast-check', '@dawwen/testing']);

/**
 * @param {string} rootDir
 * @returns {Unit[]}
 */
export function loadUnits(rootDir) {
  return KINDS.flatMap((kind) => {
    const parent = join(rootDir, kind);
    if (!existsSync(parent)) return [];
    return readdirSync(parent)
      .filter((dir) => existsSync(join(parent, dir, 'package.json')))
      .map((dir) => {
        const manifest = JSON.parse(readFileSync(join(parent, dir, 'package.json'), 'utf8'));
        return {
          name: manifest.name,
          id: `${kind}/${dir}`,
          kind,
          serverOnly: manifest.dawwen?.serverOnly === true,
          clientEntries: manifest.dawwen?.clientEntries ?? [],
        };
      });
  });
}

/**
 * @param {Unit[]} units
 * @param {string} rootDir
 * @param {string} file Absolute path.
 * @returns {Place | undefined}
 */
export function placeOfFile(units, rootDir, file) {
  const path = relative(rootDir, file).split(sep).join('/');
  const unit = units.find(({ id }) => path === id || path.startsWith(`${id}/`));
  if (!unit) return undefined;
  const [, entry = ''] = /^src\/([^/]+)\//.exec(path.slice(unit.id.length + 1)) ?? [];
  return { unit, entry };
}

/**
 * @param {Unit[]} units
 * @param {string} specifier Import specifier, for example "@dawwen/sync/client".
 * @returns {Place | undefined}
 */
export function placeOfSpecifier(units, specifier) {
  const unit = units.find(({ name }) => specifier === name || specifier.startsWith(`${name}/`));
  if (!unit) return undefined;
  return { unit, entry: specifier.slice(unit.name.length + 1).split('/')[0] ?? '' };
}

/** @param {Place} place */
function isClientEntry({ unit, entry }) {
  return unit.clientEntries.includes(entry);
}

/**
 * Code that ships to devices: rule 3's importers plus the client-safe entries.
 * @param {Place} place
 */
export function isClientCode(place) {
  return (
    ['apps/mobile', 'apps/desktop', 'packages/ui'].includes(place.unit.id) || isClientEntry(place)
  );
}

/**
 * Code that must also run in Hermes and browsers, so it cannot use Node built-ins.
 * @param {Place} place
 */
export function isUniversalCode(place) {
  return (
    ['packages/core', 'packages/i18n', 'packages/ui', 'packages/api-client'].includes(
      place.unit.id,
    ) || isClientEntry(place)
  );
}

/**
 * Server code: marked packages, and the non-client entries of packages that have client entries.
 * @param {Place} place
 */
export function isServerCode(place) {
  return place.unit.serverOnly || (place.unit.clientEntries.length > 0 && !isClientEntry(place));
}

/**
 * Checks an import between two places in the workspace.
 *
 * @param {Place} from
 * @param {Place} to
 * @param {{ typeOnly: boolean, test: boolean }} options
 * @returns {Violation | undefined}
 */
export function checkInternal(from, to, { typeOnly, test }) {
  const source = from.unit.id;
  const target = to.unit.id;

  if (source === target) {
    if (isClientEntry(from) && to.entry !== from.entry) {
      return violation(
        source === 'packages/agent-tools' ? 'rule 4' : 'rule 5',
        `the client-safe entry "${from.entry}" of ${from.unit.name} may not import the rest of the package, which is server code`,
      );
    }
    return undefined;
  }
  if (to.unit.kind === 'apps') {
    return violation('rule 6', `nothing may import an app (${to.unit.name})`);
  }
  if (test && TEST_TOOLS.has(to.unit.name)) return undefined;

  if (isClientCode(from) && isServerCode(to)) {
    const hint = to.unit.clientEntries.map((entry) => `${to.unit.name}/${entry}`).join(', ');
    return violation(
      'rule 3',
      `${to.unit.name} is server-only and may not be imported from ${describe(from)}` +
        (hint ? `; use ${hint}` : ''),
    );
  }

  switch (source) {
    case 'packages/core':
      return violation('rule 1', `core may not import ${to.unit.name}`);
    case 'packages/i18n':
    case 'packages/ui':
      if (target === 'packages/core') {
        return typeOnly
          ? undefined
          : violation('rule 2', `${from.unit.name} may import only types from core`);
      }
      return source === 'packages/ui' && target === 'packages/i18n'
        ? undefined
        : violation('rule 2', `${from.unit.name} may not import ${to.unit.name}`);
    case 'packages/agent-tools': {
      const allowed = isClientEntry(from) ? ['packages/core'] : ['packages/core', 'packages/db'];
      return allowed.includes(target)
        ? undefined
        : violation('rule 4', `${describe(from)} may not import ${to.unit.name}`);
    }
    case 'packages/sync':
      return target === 'packages/db' && from.entry !== 'server'
        ? violation('rule 5', 'only sync/server may import @dawwen/db')
        : undefined;
    case 'apps/sandbox':
      return ['packages/core', 'packages/config'].includes(target)
        ? undefined
        : violation('sandbox rule', `the media sandbox may import only core and config`);
    default:
      return undefined;
  }
}

/**
 * Checks an import of an npm package or Node built-in.
 *
 * @param {Place} from
 * @param {string} specifier
 * @param {{ test: boolean }} options
 * @returns {Violation | undefined}
 */
export function checkExternal(from, specifier, { test }) {
  if (test) return undefined;
  if (isBuiltin(specifier)) {
    return isUniversalCode(from)
      ? violation(
          'universal code rule',
          `${describe(from)} also runs in Hermes and browsers, so it may not use Node built-ins`,
        )
      : undefined;
  }
  const [first = '', second = ''] = specifier.split('/');
  const name = specifier.startsWith('@') ? `${first}/${second}` : first;
  if (from.unit.id === 'packages/core' && !CORE_EXTERNALS.has(name)) {
    return violation('rule 1', `core may depend only on ${[...CORE_EXTERNALS].join(', ')}`);
  }
  return undefined;
}

/** @param {string} file */
export function isTestFile(file) {
  return TEST_FILE.test(file.split(sep).join('/'));
}

/** @param {Place} place */
function describe({ unit, entry }) {
  return unit.clientEntries.includes(entry) ? `${unit.name}/${entry}` : unit.name;
}

/**
 * @param {string} rule
 * @param {string} message
 * @returns {Violation}
 */
function violation(rule, message) {
  return { rule, message: `Architecture ${rule}: ${message} (docs/plan/02-architecture.md §1).` };
}
