// SPDX-License-Identifier: AGPL-3.0-only
// Writes what apps may upload to packages/core/client-commands.json, and finds changes that the apps of users do not know
// yet (02-architecture §3.4 rule 15). Every older app uploads what the file of its time allowed.
//
// Usage: command-schemas            writes the file
//        command-schemas --check    fails when the file is out of date
//        command-schemas <base>     compares it with the one in <base>; with CONTRACT=true it only reports
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type AnyCommand, COMMANDS } from '@dawwen/core';
import { z } from 'zod';
import { update } from './api-client.js';

const FILE = 'packages/core/client-commands.json';

type Schema = Readonly<Record<string, unknown>>;

export interface Uploadable {
  v: number;
  /** The older versions that the server still upgrades. */
  upgrades: number[];
  /** What a device sends, as JSON Schema. Not in it: `refine`, `coerce`, `catch` and what follows a `transform`. */
  args: Schema;
}
export type Uploadables = Readonly<Record<string, Uploadable>>;

export function describeCommands(commands: readonly AnyCommand[]): Uploadables {
  return Object.fromEntries(
    commands
      .filter(({ clientCallable }) => clientCallable)
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .map(({ name, v, upcast, args }) => [
        name,
        {
          v,
          upgrades: Object.keys(upcast ?? {}).map(Number),
          args: z.toJSONSchema(args as z.ZodType, { io: 'input', unrepresentable: 'any' }),
        },
      ]),
  );
}

export function compareCommands(before: Uploadables, after: Uploadables): string[] {
  return Object.entries(before).flatMap(([name, old]) => {
    const now = after[name];
    if (!now) return [`${name}: was removed or renamed, or is online-only now`];
    const problems = [...old.upgrades, old.v]
      .filter((v) => v !== now.v && !now.upgrades.includes(v))
      .map((v) => `${name}: version ${v} is not accepted any more`);
    if (now.v === old.v) problems.push(...findNarrowed(old.args, now.args, name));
    return problems;
  });
}

const ANNOTATIONS = ['$schema', 'title', 'description', 'default', 'examples'];
const CHOICES = ['anyOf', 'oneOf'];
/** A larger minimum or a smaller maximum refuses more. */
const MINIMUMS = ['minimum', 'exclusiveMinimum', 'minLength', 'minItems', 'minProperties'];
const MAXIMUMS = ['maximum', 'exclusiveMaximum', 'maxLength', 'maxItems', 'maxProperties'];
const COMPARED = ['type', 'enum', 'const', 'properties', 'required', 'additionalProperties'];

const isSchema = (value: unknown): value is Schema =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isSame = (a: unknown, b: unknown): boolean => {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((one, index) => isSame(one, b[index]));
  }
  if (!isSchema(a) || !isSchema(b)) return a === b;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => isSame(a[key], b[key]));
};

/** The schemas of which a value needs one. */
function choicesOf(schema: Schema): Schema[] {
  const key = CHOICES.find((one) => Array.isArray(schema[one]));
  if (key) {
    const { [key]: choices, ...rest } = schema;
    return (choices as Schema[]).flatMap((choice) => choicesOf({ ...rest, ...choice }));
  }
  const { type } = schema;
  return Array.isArray(type) ? type.map((one: unknown) => ({ ...schema, type: one })) : [schema];
}

/**
 * Where `after` refuses something that `before` accepted. When it is not sure, it says so: a difference that it does not
 * know counts as narrower.
 */
export function findNarrowed(before: Schema, after: Schema, path: string): string[] {
  if (isSame(before, after)) return [];
  const choices = choicesOf(after);
  return choicesOf(before).flatMap((old) => {
    const results = choices.map((now) => compareOne(old, now, path));
    if (results.some((problems) => problems.length === 0)) return [];
    // The choice that fits best says it best: the one with the same constants, such as the same `group`.
    const alike = choices.findIndex((now) => isSame(constantsOf(old), constantsOf(now)));
    return (
      results[choices.length === 1 ? 0 : alike] ?? [
        `${path}: ${shorten(old)} is not accepted any more`,
      ]
    );
  });
}

const constantsOf = ({ type, properties }: Schema) => [
  type,
  Object.entries(isSchema(properties) ? properties : {}).filter(
    ([, one]) => isSchema(one) && 'const' in one,
  ),
];
const shown = (value: unknown) => (value === undefined ? 'anything' : JSON.stringify(value));
const shorten = (schema: Schema) => JSON.stringify(schema).slice(0, 80);

function compareOne(old: Schema, now: Schema, path: string): string[] {
  const problems: string[] = [];
  const wider = now['type'] === 'number' && old['type'] === 'integer';
  if (now['type'] !== undefined && now['type'] !== old['type'] && !wider) {
    problems.push(`${path}: was ${shown(old['type'])}, is ${shown(now['type'])}`);
  }

  const allowed = valuesOf(now);
  if (allowed) {
    const had = valuesOf(old);
    const lost = had?.filter((value) => !allowed.some((one) => isSame(one, value)));
    if (!lost) problems.push(`${path}: accepts only ${JSON.stringify(allowed)} now`);
    else if (lost.length > 0) problems.push(`${path}: ${JSON.stringify(lost)} is not accepted`);
  }

  problems.push(...compareProperties(old, now, path));
  for (const key of new Set([...Object.keys(old), ...Object.keys(now)])) {
    if (ANNOTATIONS.includes(key) || COMPARED.includes(key)) continue;
    const [was, is] = [old[key], now[key]];
    if (is === undefined || isSame(was, is)) continue;
    if ((key === 'items' || key === 'propertyNames') && isSchema(was) && isSchema(is)) {
      problems.push(...findNarrowed(was, is, key === 'items' ? `${path}[]` : `${path} (names)`));
    } else if (
      typeof was !== 'number' ||
      typeof is !== 'number' ||
      !(MINIMUMS.includes(key) ? is < was : MAXIMUMS.includes(key) && is > was)
    ) {
      problems.push(`${path}: ${key} was ${shown(was)}, is ${shown(is)}`);
    }
  }
  return problems;
}

const valuesOf = (schema: Schema): unknown[] | undefined =>
  'const' in schema ? [schema['const']] : (schema['enum'] as unknown[] | undefined);

function compareProperties(old: Schema, now: Schema, path: string): string[] {
  const had = (old['properties'] ?? {}) as Record<string, Schema>;
  const has = (now['properties'] ?? {}) as Record<string, Schema>;
  const restOf = (schema: Schema) => schema['additionalProperties'] ?? true;
  const asSchema = (rest: unknown) => (isSchema(rest) ? rest : {});
  const compare = (was: unknown, is: unknown, at: string) => {
    if (was === false) return [];
    if (is === false) return [`${at}: was removed`];
    return findNarrowed(asSchema(was), asSchema(is), at);
  };

  const required = (old['required'] ?? []) as string[];
  return [
    ...((now['required'] ?? []) as string[])
      .filter((name) => !required.includes(name))
      .map((name) => `${path}.${name}: is required now`),
    ...Object.entries(had).flatMap(([name, schema]) =>
      compare(schema, has[name] ?? restOf(now), `${path}.${name}`),
    ),
    // A name that was free before, such as one in a record.
    ...Object.entries(has)
      .filter(([name]) => !(name in had))
      .flatMap(([name, schema]) => compare(restOf(old), schema, `${path}.${name}`)),
    ...compare(restOf(old), restOf(now), `${path}.*`),
  ];
}

const render = (commands: Uploadables) => `${JSON.stringify(commands, null, 2)}\n`;

function main(argument: string | undefined): number {
  const root = resolve(import.meta.dirname, '../..');
  const file = resolve(root, FILE);
  if (argument === undefined || argument === '--check') {
    const check = argument !== undefined;
    const changed = update({ [file]: render(describeCommands(COMMANDS)) }, check);
    if (!check || changed.length === 0) return 0;
    console.error(`${FILE} does not match the commands. Run \`pnpm command-schemas\`.`);
    return 1;
  }

  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (git('ls-tree', '--name-only', argument, '--', FILE) === '') return 0;
  const before = JSON.parse(git('show', `${argument}:${FILE}`)) as Uploadables;
  const problems = compareCommands(before, JSON.parse(readFileSync(file, 'utf8')) as Uploadables);
  for (const problem of problems) console.error(problem);
  if (problems.length === 0) return 0;
  const isContract = process.env['CONTRACT'] === 'true';
  console.error(
    isContract
      ? 'Accepted: the pull request has the label `contract`.'
      : 'Apps that are not updated yet upload this. Give the command a new `v`: see docs/commands.md.',
  );
  return isContract ? 0 : 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv[2]);
}
