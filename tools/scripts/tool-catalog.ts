// SPDX-License-Identifier: AGPL-3.0-only
// Keeps the agent tool registry equal to the canonical catalog of E3 F3.2 Behavior 2 (T3.2-15) and writes the
// reference of the tools to docs/dev/tools.md. A registered tool must have its catalog row with the same risk tier,
// owner feature and milestone; a catalog row without a tool yet is a tool of a later task. A feature doc that still
// names a tool by a name the catalog retired (`tags.add`, `plans.commit_week`…) fails too.
//
// Usage: tool-catalog            checks, then writes docs/dev/tools.md
//        tool-catalog --check    checks, and fails when docs/dev/tools.md is out of date
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type AnyToolSchema,
  type FeatureId,
  isRisk,
  type MilestoneId,
  type Risk,
  TOOL_SCHEMAS,
} from '@dawwen/agent-tools/schema';
import { update } from './api-client.js';

const CATALOG_DOC = 'docs/plan/features/E3-agent.md';
const FEATURE_DOCS = 'docs/plan/features';
const FILE = 'docs/dev/tools.md';
const HEADER = /^\|\s*Tool\s*\|\s*Risk\s*\|\s*Owner feature\s*\|\s*Implemented in\s*\|\s*M\s*\|/;

/** One tool of the catalog: a row names one or more. */
export interface CatalogEntry {
  name: string;
  /** The default tier, or null when the row gives none (`tools.run` takes the tier of the tool it calls). */
  tier: Risk | null;
  /** The first feature of "Owner feature" (`F4.4 (dossier F3.6)` is F4.4). */
  owner: FeatureId;
  /** "Implemented in", as written. */
  task: string;
  milestone: MilestoneId;
  /** 1-based, in the catalog doc. */
  line: number;
}

/** A name the catalog retired, from a note of its row: "was `tags.add` here", "F6.1 wrote `plans.commit_week`". */
export interface RetiredName {
  name: string;
  canonical: string;
}

export interface Catalog {
  entries: readonly CatalogEntry[];
  retired: readonly RetiredName[];
}

const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|');
const namesIn = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]!);

/** Splits at " / " outside parentheses: `write (a / b) / read` is two parts. */
function topLevelParts(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') depth -= 1;
    else if (depth === 0 && text.startsWith(' / ', i)) {
      parts.push(text.slice(start, i));
      start = i + 3;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim());
}

const tierOf = (part: string): Risk | null => {
  const word = /^[a-z]+/.exec(part)?.[0];
  return word !== undefined && isRisk(word) ? word : null;
};

/**
 * The tools of the F3.2 table. Throws for a row it cannot read, so a malformed row never passes as "no tool": a risk
 * cell of one part per name or one part for all, a feature in "Owner feature", a milestone in "M".
 */
export function parseCatalog(markdown: string): Catalog {
  const lines = markdown.split('\n');
  const start = lines.findIndex((line) => HEADER.test(line));
  if (start === -1) throw new Error('The F3.2 catalog table is missing');
  const entries: CatalogEntry[] = [];
  const retired: RetiredName[] = [];
  for (let index = start + 2; index < lines.length && lines[index]!.startsWith('|'); index += 1) {
    const line = index + 1;
    const fail = (problem: string): never => {
      throw new Error(`${CATALOG_DOC}:${line}: ${problem}`);
    };
    const [toolCell, riskCell, ownerCell, taskCell, milestoneCell, ...rest] = cellsOf(
      lines[index]!,
    );
    if (milestoneCell === undefined) fail('the row has fewer than six cells');
    const names = namesIn(toolCell!);
    if (names.length === 0) fail('the row names no tool');
    const parts = topLevelParts(riskCell!.trim());
    if (parts.length !== 1 && parts.length !== names.length) {
      fail(
        `the risk has ${parts.length} parts for ${names.length} tools: give one, or one per tool`,
      );
    }
    const owner = /F[0-9]+\.[0-9]+/.exec(ownerCell!)?.[0] as FeatureId | undefined;
    if (owner === undefined) fail(`"${ownerCell!.trim()}" names no feature`);
    const milestone = milestoneCell!.trim();
    if (!/^M[0-9]+$/.test(milestone)) fail(`"${milestone}" is not a milestone`);
    names.forEach((name, i) => {
      entries.push({
        name,
        tier: tierOf(parts.length === 1 ? parts[0]! : parts[i]!),
        owner: owner!,
        task: taskCell!.trim(),
        milestone: milestone as MilestoneId,
        line,
      });
    });
    // Retired names sit in the notes after "was", "wrote" or "Replaces", up to the end of that clause.
    const notes = rest.join('|');
    for (const [, clause] of notes.matchAll(/\b(?:was|wrote|Replaces)\b([^;)]*)/g)) {
      for (const old of namesIn(clause!)) {
        if (/^[a-z_]+\.[a-z_]+$/.test(old) && !names.includes(old)) {
          retired.push({ name: old, canonical: names[0]! });
        }
      }
    }
  }
  return { entries, retired };
}

/** What makes the registry differ from the catalog; empty when they agree. */
export function compareCatalog(
  schemas: readonly AnyToolSchema[],
  entries: readonly CatalogEntry[],
): string[] {
  const problems: string[] = [];
  const byName = new Map<string, CatalogEntry>();
  for (const entry of entries) {
    const other = byName.get(entry.name);
    if (other) {
      problems.push(
        `${entry.name} is in the catalog twice (lines ${other.line} and ${entry.line})`,
      );
    }
    byName.set(entry.name, entry);
  }
  for (const schema of schemas) {
    const entry = byName.get(schema.name);
    if (!entry) {
      problems.push(`${schema.name} is registered but has no row in the F3.2 catalog`);
      continue;
    }
    const where = `${schema.name} (${CATALOG_DOC}:${entry.line})`;
    if (entry.tier !== schema.tier) {
      problems.push(
        `${where}: the catalog says risk ${entry.tier ?? 'none'}, the tool ${schema.tier}`,
      );
    }
    if (schema.owner === undefined || schema.milestone === undefined) {
      problems.push(
        `${where}: the tool has no owner and milestone; the catalog says ${entry.owner} ${entry.milestone}`,
      );
      continue;
    }
    if (entry.owner !== schema.owner) {
      problems.push(`${where}: the catalog says owner ${entry.owner}, the tool ${schema.owner}`);
    }
    if (entry.milestone !== schema.milestone) {
      problems.push(
        `${where}: the catalog says milestone ${entry.milestone}, the tool ${schema.milestone}`,
      );
    }
  }
  return problems;
}

/**
 * Lines of the feature docs (the catalog's own doc aside) that name a tool by a retired name. A line that says why the
 * name changed ("retired", "canonical", "was", "wrote", "replaces") is a rename note, and stays.
 */
export function retiredNameUses(
  docs: readonly { file: string; text: string }[],
  retired: readonly RetiredName[],
): string[] {
  const problems: string[] = [];
  for (const { file, text } of docs) {
    text.split('\n').forEach((content, index) => {
      if (/\b(?:retired|canonical|was|wrote|replaces)\b/i.test(content)) return;
      for (const { name, canonical } of retired) {
        if (content.includes(`\`${name}\``)) {
          problems.push(
            `${file}:${index + 1}: \`${name}\` is retired; the catalog name is \`${canonical}\``,
          );
        }
      }
    });
  }
  return problems;
}

const escape = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');

/** The reference of docs/dev/tools.md: the registered tools, then the catalog rows no tool implements yet. */
export function renderToolsDoc(
  schemas: readonly AnyToolSchema[],
  entries: readonly CatalogEntry[],
): string {
  const registered = new Set(schemas.map(({ name }) => name));
  const planned = entries.filter(({ name }) => !registered.has(name));
  const lines = [
    '<!-- Generated by `pnpm tool-catalog` from the agent tool registry and the E3 F3.2 catalog. Do not edit. -->',
    '',
    '# Agent tools',
    '',
    'The tools the agent may call, from the registry (`TOOL_SCHEMAS` of `@dawwen/agent-tools/schema`). The canonical',
    'catalog of [E3 F3.2](../plan/features/E3-agent.md) Behavior 2 chooses every name, risk tier, owner feature and',
    'milestone; `pnpm check` fails when the registry and the catalog disagree. [Agent tools](../agent-tools.md) says how',
    'to add a tool.',
    '',
    `## Registered (${schemas.length})`,
    '',
    '"Escalates" marks a tool whose risk rises with its arguments (more than five items, another workspace).',
    '',
    '| Tool | Risk | Scope | Owner | M | Description |',
    '|---|---|---|---|---|---|',
    ...schemas.map(
      (schema) =>
        `| \`${schema.name}\` | ${schema.tier}${schema.risk ? ', escalates' : ''} | ${schema.scope} | ` +
        `${schema.owner ?? '—'} | ${schema.milestone ?? '—'} | ${escape(schema.description)} |`,
    ),
    '',
    `## In the catalog, not yet registered (${planned.length})`,
    '',
    '| Tool | Risk | Owner | Implemented in | M |',
    '|---|---|---|---|---|',
    ...planned.map(
      (entry) =>
        `| \`${entry.name}\` | ${entry.tier ?? 'the called tool’s'} | ${entry.owner} | ${escape(entry.task)} | ` +
        `${entry.milestone} |`,
    ),
    '',
  ];
  return lines.join('\n');
}

/** Every problem of the registry against the catalog and of the feature docs against its retired names. */
export function catalogProblems(
  root: string,
  schemas: readonly AnyToolSchema[],
): {
  catalog: Catalog;
  problems: string[];
} {
  const catalog = parseCatalog(readFileSync(join(root, CATALOG_DOC), 'utf8'));
  const docs = readdirSync(join(root, FEATURE_DOCS))
    .filter((name) => name.endsWith('.md') && join(FEATURE_DOCS, name) !== CATALOG_DOC)
    .sort()
    .map((name) => ({
      file: join(FEATURE_DOCS, name),
      text: readFileSync(join(root, FEATURE_DOCS, name), 'utf8'),
    }));
  return {
    catalog,
    problems: [
      ...compareCatalog(schemas, catalog.entries),
      ...retiredNameUses(docs, catalog.retired),
    ],
  };
}

function main(argument: string | undefined): number {
  if (argument !== undefined && argument !== '--check') {
    console.error('Usage: tool-catalog [--check]');
    return 2;
  }
  const root = resolve(import.meta.dirname, '../..');
  let result: ReturnType<typeof catalogProblems>;
  try {
    result = catalogProblems(root, TOOL_SCHEMAS.all);
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }
  if (result.problems.length > 0) {
    console.error(
      `The agent tools do not match the F3.2 catalog:\n- ${result.problems.join('\n- ')}`,
    );
    return 1;
  }
  const check = argument === '--check';
  const content = renderToolsDoc(TOOL_SCHEMAS.all, result.catalog.entries);
  if (!check) mkdirSync(dirname(join(root, FILE)), { recursive: true });
  const changed = update({ [join(root, FILE)]: content }, check);
  if (!check || changed.length === 0) return 0;
  console.error(`${FILE} does not match the tools. Run \`pnpm tool-catalog\`.`);
  return 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv[2]);
}
