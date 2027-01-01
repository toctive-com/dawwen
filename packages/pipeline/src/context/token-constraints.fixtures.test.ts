// SPDX-License-Identifier: AGPL-3.0-only
// The 20 token-constrained samples of the extraction slice (E1 F1.3 Tests, T1.3-09; 03-ai §5.3 code-side rule 3,
// §6.2), replayed with no model call. Each sample is a typed capture with inline tokens, the people its `@handles` are,
// a recorded model answer that ignores some of the constraints, and the items expected once code has overwritten the
// constrained fields (`expect.items`), with the fields locked on each item and the fields the model got wrong.
//
// Here: the constraints are what `parseInlineTokens` reads from the owner's own words (raw text and `self` parts; a token
// inside someone else's words fixes nothing, 02 §9.3), and each expected item holds to them while the fields without a
// constraint stay as the model gave them. The overwrite itself, `enforceOnCapture` of T1.3-05 (PR #253), replays the same
// file once it lands: TODO(T1.3-05) compare `enforceOnCapture(response.items)` with `expect.items` and derive the
// constraints with `captureConstraints`. The eval harness (T2.3-91) runs the samples against live models and scores
// how often the model already agrees (`overridden` empty) beside the exact result after the overwrite.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { normalizeArabic, parseInlineTokens } from '@dawwen/core';
import { describe, expect, test } from 'vitest';

const FILE = new URL(
  '../../../../tools/evals/datasets/extraction/token-constrained.jsonl',
  import.meta.url,
);

/** `item_field_locks.field` names, in the order filing writes them. */
const FIELDS = ['workspace', 'priority', 'tags', 'people'] as const;
type Field = (typeof FIELDS)[number];

interface Person {
  /** The person of the request's context, by handle (`P<n>`), or `null` for one nobody is yet (proposed, D-050). */
  person_id: string | null;
  mention: string;
  role: 'assignee' | 'waiting_on' | 'mentioned';
}
interface Item {
  title: string;
  workspace_id: string | null;
  priority: 1 | 2 | 3 | 4 | null;
  tags: string[];
  people: Person[];
}
interface Constraints {
  workspace: string | null;
  priority: Item['priority'];
  tags: string[];
  people: string[];
}
interface Sample {
  id: string;
  exact: boolean;
  covers: string[];
  task: 'extract.items';
  /** A capture with someone else's words in it is `mixed` and runs in quarantine mode, on the ZDR route (D-027). */
  mode: 'default' | 'quarantine';
  provenance: 'self' | 'mixed';
  capture: {
    raw_text: string | null;
    parts: { ix: number; role: 'self' | 'external'; text: string }[] | null;
  };
  /** The person each typed handle is, by the F2.6 alias lookup; a handle not listed is nobody yet. */
  people: Record<string, string>;
  constraints: Constraints;
  response: { source: string; items: Item[] };
  expect: { items: Item[]; locked: Field[]; overridden: Field[] };
}

const samples = readFileSync(fileURLToPath(FILE), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line) as Sample);

/** The owner's own words of a capture: `raw_text`, then the `self` parts in order, a line apart. */
const ownerText = ({ raw_text, parts }: Sample['capture']): string =>
  [
    raw_text ?? '',
    ...[...(parts ?? [])]
      .filter((part) => part.role === 'self')
      .sort((a, b) => a.ix - b.ix)
      .map((part) => part.text),
  ]
    .filter((text) => text.trim() !== '')
    .join('\n');

const constrained = (constraints: Constraints): Field[] =>
  FIELDS.filter((field) =>
    field === 'workspace' || field === 'priority'
      ? constraints[field] !== null
      : constraints[field].length > 0,
  );

const norm = (value: string) => normalizeArabic(value);
const sameSet = (a: readonly string[], b: readonly string[]) =>
  new Set(a.map(norm)).size === new Set(b.map(norm)).size &&
  b.every((value) => a.map(norm).includes(norm(value)));

const valueOf = (item: Item, field: Field): unknown =>
  field === 'workspace' ? item.workspace_id : item[field];

describe('the token-constrained extraction samples', () => {
  test('are 20, with distinct ids, all exact and on extract.items', () => {
    expect(samples).toHaveLength(20);
    expect(new Set(samples.map(({ id }) => id)).size).toBe(20);
    for (const sample of samples) {
      expect(sample).toMatchObject({ exact: true, task: 'extract.items' });
      // The provenance the server derives from the parts (`captureProvenanceOf`), and the mode it sends the call in.
      const external = sample.capture.parts?.some(({ role }) => role === 'external') ?? false;
      expect(sample.provenance).toBe(external ? 'mixed' : 'self');
      expect(sample.mode).toBe(external ? 'quarantine' : 'default');
      expect(sample.response.source).toMatch(/^hand-authored: .*without a live call$/);
      expect(sample.expect.items).toHaveLength(sample.response.items.length);
    }
  });

  test('cover every constrained field, a model that agrees, and the token edge cases of F1.3', () => {
    const fields = new Set(samples.flatMap(({ expect: { overridden } }) => overridden));
    expect(fields).toEqual(new Set(['priority', 'tags', 'people']));
    expect(samples.some(({ expect: { overridden } }) => overridden.length === 0)).toBe(true);
    expect(samples.some(({ expect: { items } }) => items.length > 1)).toBe(true);
    expect(
      samples.some(({ capture }) => capture.parts?.some(({ role }) => role === 'external')),
    ).toBe(true);
  });
});

describe.each(samples.map((sample) => [sample.id, sample] as const))('%s', (_id, sample) => {
  const { constraints, response, expect: expected } = sample;

  test('[F1.3-AC1] its constraints are the inline tokens of the owner own words', () => {
    const parsed = parseInlineTokens(ownerText(sample.capture));
    expect(constraints).toEqual({
      workspace: null,
      priority: parsed.priority,
      tags: parsed.tags,
      people: parsed.people,
    });
  });

  test('every constrained field is locked, and the model got wrong only those it is said to', () => {
    const locked = constrained(constraints);
    expect(expected.locked).toEqual(locked);
    expect(expected.overridden.every((field) => locked.includes(field))).toBe(true);
    for (const field of locked) {
      const wrong = response.items.some((item) => {
        if (field === 'tags') return !sameSet(item.tags, constraints.tags);
        if (field === 'people')
          return !sameSet(item.people.map(personKey), expectedPeopleKeys(item));
        return valueOf(item, field) !== valueOf(expected.items[0] as Item, field);
      });
      expect(expected.overridden.includes(field), field).toBe(wrong);
    }
  });

  test('each expected item holds to the constraints and keeps the rest of the model answer', () => {
    expected.items.forEach((item, index) => {
      const answer = response.items[index] as Item;
      expect(item.title).toBe(answer.title);
      if (constraints.workspace !== null) expect(item.workspace_id).toBe(constraints.workspace);
      else expect(item.workspace_id).toBe(answer.workspace_id);
      if (constraints.priority !== null) expect(item.priority).toBe(constraints.priority);
      else expect(item.priority).toBe(answer.priority);
      if (constraints.tags.length > 0) expect(item.tags).toEqual(constraints.tags);
      else expect(item.tags).toEqual(answer.tags);
      if (constraints.people.length > 0) {
        expect(item.people.map(personKey).sort()).toEqual([...expectedPeopleKeys(answer)].sort());
      } else {
        expect(item.people).toEqual(answer.people);
      }
    });
  });

  /** A person by who they are: their id, or the handle typed when nobody is yet. */
  function personKey({ person_id, mention }: Person): string {
    return person_id ?? `?${norm(mention)}`;
  }

  /**
   * The people of an item after the overwrite, by `personKey`: exactly the typed people. A typed person the model
   * missed is added (as `mentioned`); one the model named by another spelling is the same person.
   */
  function expectedPeopleKeys(answer: Item): string[] {
    return constraints.people.map((handle) => {
      const id = sample.people[handle] ?? null;
      const named = answer.people.find(
        (one) =>
          (id !== null && one.person_id === id) ||
          (one.person_id === null && norm(one.mention) === norm(handle)),
      );
      return id ?? named?.person_id ?? `?${norm(handle)}`;
    });
  }
});
