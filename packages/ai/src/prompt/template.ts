// SPDX-License-Identifier: AGPL-3.0-only
// Prompts as versioned files (03-ai §5.3): `packages/ai/prompts/<task>/v<version>.md`, a frontmatter of `key: value` lines
// and a body with named slots such as `{{workspaces}}`. A slot without a value, or a value without a slot, throws.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TaskKey } from '../registry/defaults.js';

/** Where the prompt files are, from `src/prompt` and from `dist/prompt` alike. */
export const PROMPTS_DIR = resolve(import.meta.dirname, '../../prompts');

export interface Prompt {
  task: TaskKey;
  version: string;
  /** The output schema the prompt was written for. */
  schema: string;
  changelog: string;
  /** The system prompt, with slots. */
  body: string;
  /** The names of the slots, in order of first use. */
  slots: readonly string[];
}

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n/;
const SLOT = /\{\{([a-z_]+)\}\}/g;
const REQUIRED = ['task', 'version', 'schema', 'changelog'] as const;

/** Reads and checks a prompt file. `text` stands in for the file in tests. */
export function parsePrompt(text: string, where: string): Prompt {
  const match = FRONTMATTER.exec(text);
  if (!match) throw new Error(`${where}: no frontmatter`);
  const fields = new Map<string, string>();
  for (const line of (match[1] ?? '').split('\n')) {
    const colon = line.indexOf(':');
    if (colon <= 0) throw new Error(`${where}: frontmatter line without a key: ${line}`);
    fields.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
  }
  for (const key of REQUIRED) {
    if (!fields.get(key)) throw new Error(`${where}: frontmatter has no ${key}`);
  }
  const body = text.slice(match[0].length).trim();
  return {
    task: fields.get('task') as TaskKey,
    version: fields.get('version') ?? '',
    schema: fields.get('schema') ?? '',
    changelog: fields.get('changelog') ?? '',
    body,
    slots: [...new Set([...body.matchAll(SLOT)].map(([, name = '']) => name))],
  };
}

/** The prompt of a task at a version. Throws when the file is missing or names another task or version. */
export function loadPrompt(task: TaskKey, version: string, dir = PROMPTS_DIR): Prompt {
  const where = `prompts/${task}/v${version}.md`;
  const prompt = parsePrompt(readFileSync(resolve(dir, task, `v${version}.md`), 'utf8'), where);
  if (prompt.task !== task || prompt.version !== version) {
    throw new Error(`${where}: the frontmatter says ${prompt.task} v${prompt.version}`);
  }
  return prompt;
}

/** Fills every slot once. Values are not searched for slots again, so a note cannot add one. */
export function renderPrompt(prompt: Prompt, values: Readonly<Record<string, string>>): string {
  const missing = prompt.slots.filter((slot) => !Object.hasOwn(values, slot));
  const unused = Object.keys(values).filter((key) => !prompt.slots.includes(key));
  if (missing.length > 0 || unused.length > 0) {
    throw new Error(
      `${prompt.task} v${prompt.version}: slots without a value [${missing.join(', ')}], values without a slot [${unused.join(', ')}]`,
    );
  }
  return prompt.body.replace(SLOT, (_, name: string) => values[name] ?? '');
}
