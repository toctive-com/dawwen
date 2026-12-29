// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { TASK_KEYS, TASKS, type TaskKey } from '../registry/defaults.js';
import { loadPrompt, parsePrompt, PROMPTS_DIR, renderPrompt } from './template.js';

const file = (
  body: string,
  front = 'task: route.workspace\nversion: 1\nschema: S\nchangelog: First',
) => `---\n${front}\n---\n\n${body}\n`;

describe('parsePrompt', () => {
  test('reads the frontmatter, the body and the slots in order of first use', () => {
    const prompt = parsePrompt(file('A {{b_slot}} and {{a}} and {{b_slot}}.'), 'x');
    expect(prompt).toEqual({
      task: 'route.workspace',
      version: '1',
      schema: 'S',
      changelog: 'First',
      body: 'A {{b_slot}} and {{a}} and {{b_slot}}.',
      slots: ['b_slot', 'a'],
    });
  });

  test('keeps colons in a value', () => {
    expect(
      parsePrompt(file('x', 'task: t\nversion: 2\nschema: A (b: c)\nchangelog: d'), 'x').schema,
    ).toBe('A (b: c)');
  });

  test.each([
    ['no frontmatter', 'just a body'],
    ['a missing key', file('x', 'task: t\nversion: 1\nschema: S')],
    ['an empty key', file('x', 'task: t\nversion: 1\nschema: S\nchangelog:')],
    ['a line without a key', file('x', 'task: t\nversion: 1\nschema: S\nchangelog: c\nstray')],
  ])('throws on %s', (_, text) => {
    expect(() => parsePrompt(text, 'x')).toThrow(/^x: /);
  });
});

describe('renderPrompt', () => {
  const prompt = parsePrompt(file('Hello {{name}}, {{rest}}.'), 'x');

  test('fills every slot', () => {
    expect(renderPrompt(prompt, { name: 'دوّن', rest: 'ok' })).toBe('Hello دوّن, ok.');
  });

  test('does not fill a slot that a value brings in', () => {
    expect(renderPrompt(prompt, { name: '{{rest}}', rest: 'ok' })).toBe('Hello {{rest}}, ok.');
  });

  test('throws on a slot without a value and on a value without a slot', () => {
    expect(() => renderPrompt(prompt, { name: 'a' })).toThrow('slots without a value [rest]');
    expect(() => renderPrompt(prompt, { name: 'a', rest: 'b', more: 'c' })).toThrow(
      'values without a slot [more]',
    );
  });
});

describe('the prompt files', () => {
  const tasks = readdirSync(PROMPTS_DIR) as TaskKey[];

  test('are in folders named after tasks', () => {
    expect(tasks.filter((task) => !TASK_KEYS.includes(task))).toEqual([]);
  });

  test.each(tasks)('%s: every version loads, and the registry version exists', (task) => {
    const versions = readdirSync(join(PROMPTS_DIR, task))
      .filter((name) => /^v\d+\.md$/.test(name))
      .map((name) => name.slice(1, -3));
    for (const version of versions) {
      const prompt = loadPrompt(task, version);
      expect(prompt.slots.length + prompt.body.length).toBeGreaterThan(0);
    }
    expect(versions).toContain(TASKS[task].promptVersion);
  });

  test('a missing file, or one that names another task or version, throws', () => {
    const dir = mkdtempSync(join(tmpdir(), 'prompts-'));
    mkdirSync(join(dir, 'route.workspace'));
    writeFileSync(join(dir, 'route.workspace', 'v2.md'), file('x'));
    expect(() => loadPrompt('route.workspace', '3', dir)).toThrow(/ENOENT/);
    expect(() => loadPrompt('route.workspace', '2', dir)).toThrow(
      'prompts/route.workspace/v2.md: the frontmatter says route.workspace v1',
    );
  });
});
