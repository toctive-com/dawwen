// SPDX-License-Identifier: AGPL-3.0-only
import { type CaptureConstraints, captureConstraints, NO_CONSTRAINTS } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import { parsePrompt, renderPrompt } from '@dawwen/ai';
import {
  type ConstrainableItem,
  constraintsSlotOf,
  enforceConstraints,
  enforceOnCapture,
  renderConstraints,
} from './extract-constraints.js';

const OFFICE = '01900000-0000-7000-8000-00000000c001';
const HOME = '01900000-0000-7000-8000-00000000c002';
const HASSAN = '01900000-0000-7000-8000-00000000c003';
const MONA = '01900000-0000-7000-8000-00000000c004';

const people: Record<string, string> = { '7assan': HASSAN, حسن: HASSAN, منى: MONA };
const personOf = (handle: string): string | null => people[handle.toLowerCase()] ?? null;

const item = (fields: Partial<ConstrainableItem> = {}): ConstrainableItem & { title: string } => ({
  title: 'اشتري ورق طباعة',
  workspace_id: HOME,
  priority: null,
  tags: [],
  people: [],
  ...fields,
});

const constraints = (fields: Partial<CaptureConstraints>): CaptureConstraints => ({
  ...NO_CONSTRAINTS,
  ...fields,
});
const handles = {
  workspace: 'W2',
  personOf: (handle: string) => (handle === '7assan' ? 'P3' : null),
};

describe('the constraints slot of extract.items [T1.3-05]', () => {
  test('states the typed fields with the handles of the request, never a UUID', () => {
    const constraints = captureConstraints(
      { raw_text: 'follow up m3 @7assan w @حسام #مورّدين !1', parts: null },
      { workspace: OFFICE },
    );
    const text = renderConstraints(constraints, handles);
    expect(JSON.parse(text)).toEqual({
      workspace: 'W2',
      priority: 1,
      tags: ['مورّدين'],
      people: [
        { ref: 'P3', mention: '7assan' },
        { ref: null, mention: 'حسام' },
      ],
    });
    expect(text).not.toContain(OFFICE);
  });

  test('says "nothing fixed" with null and empty lists', () => {
    expect(constraintsSlotOf(NO_CONSTRAINTS, handles)).toEqual({
      workspace: null,
      priority: null,
      tags: [],
      people: [],
    });
  });

  test('refuses a constrained workspace without a W handle, and a person handle that is not one', () => {
    const fixed: CaptureConstraints = { ...NO_CONSTRAINTS, workspace: OFFICE };
    expect(() => constraintsSlotOf(fixed, { ...handles, workspace: null })).toThrow(/W<n>/);
    expect(() => constraintsSlotOf(fixed, { ...handles, workspace: OFFICE })).toThrow(/W<n>/);
    expect(() =>
      constraintsSlotOf(
        { ...NO_CONSTRAINTS, people: ['7assan'] },
        { ...handles, personOf: () => OFFICE },
      ),
    ).toThrow(/person handle/);
  });

  test('fills a {{constraints}} slot without adding one', () => {
    const prompt = parsePrompt(
      '---\ntask: extract.items\nversion: 4\nschema: x\nchangelog: x\n---\nFixed: {{constraints}}',
      'test',
    );
    const rendered = renderPrompt(prompt, {
      constraints: renderConstraints({ ...NO_CONSTRAINTS, tags: ['مكتب'] }, handles),
    });
    expect(rendered).toBe('Fixed: {"workspace":null,"priority":null,"tags":["مكتب"],"people":[]}');
  });
});

describe('enforcing the constraints on an extracted item [T1.3-05]', () => {
  test('[F1.3-AC1] overwrites the model’s tag and priority, and locks both', () => {
    const fixed = captureConstraints({ raw_text: 'اشتري ورق طباعة #مكتب !2', parts: null });
    const result = enforceConstraints(item({ priority: 1, tags: ['مشتريات'] }), fixed, {
      personOf,
    });
    expect(result.item).toMatchObject({ priority: 2, tags: ['مكتب'], title: 'اشتري ورق طباعة' });
    expect(result.locked).toEqual(['priority', 'tags']);
    expect(result.overridden).toEqual(['priority', 'tags']);
  });

  test('locks a field the model already agreed with, without counting an override', () => {
    const result = enforceConstraints(
      item({ priority: 2, tags: ['موردين'] }),
      constraints({ priority: 2, tags: ['مورّدين'] }),
      { personOf },
    );
    expect(result.item.tags).toEqual(['مورّدين']);
    expect(result.locked).toEqual(['priority', 'tags']);
    expect(result.overridden).toEqual([]);
  });

  test('keeps the model’s fields that nothing constrains', () => {
    const model = item({ priority: 1, tags: ['مشتريات'], workspace_id: HOME });
    const result = enforceConstraints(model, NO_CONSTRAINTS, { personOf });
    expect(result).toEqual({ item: model, locked: [], overridden: [] });
  });

  test('overwrites the workspace the model routed to', () => {
    const result = enforceConstraints(
      item({ workspace_id: HOME }),
      constraints({ workspace: OFFICE }),
      {
        personOf,
      },
    );
    expect(result.item.workspace_id).toBe(OFFICE);
    expect(result.overridden).toEqual(['workspace']);
  });

  test('a model priority of null is overwritten too', () => {
    const result = enforceConstraints(item({ priority: null }), constraints({ priority: 4 }), {
      personOf,
    });
    expect(result.item.priority).toBe(4);
    expect(result.overridden).toEqual(['priority']);
  });

  test('does not change the item it was given', () => {
    const model = item({ priority: 1 });
    enforceConstraints(model, constraints({ priority: 3 }), { personOf });
    expect(model.priority).toBe(1);
  });
});

describe('enforcing typed people [T1.3-05]', () => {
  test('keeps the role the model gave a typed person, with the person of the handle', () => {
    const result = enforceConstraints(
      item({ people: [{ person_id: HASSAN, mention: 'حسن', role: 'waiting_on' }] }),
      constraints({ people: ['7assan'] }),
      { personOf },
    );
    expect(result.item.people).toEqual([{ person_id: HASSAN, mention: 'حسن', role: 'waiting_on' }]);
    expect(result.overridden).toEqual([]);
    expect(result.locked).toEqual(['people']);
  });

  test('matches a model entry without a person by its words, and gives it the person', () => {
    const result = enforceConstraints(
      item({ people: [{ person_id: null, mention: '@7Assan', role: 'assignee' }] }),
      constraints({ people: ['7assan'] }),
      { personOf },
    );
    expect(result.item.people).toEqual([
      { person_id: HASSAN, mention: '@7Assan', role: 'assignee' },
    ]);
    expect(result.overridden).toEqual(['people']);
  });

  test('adds a typed person the model missed as mentioned, and drops people nobody typed', () => {
    const result = enforceConstraints(
      item({ people: [{ person_id: MONA, mention: 'منى', role: 'assignee' }] }),
      constraints({ people: ['7assan'] }),
      { personOf },
    );
    expect(result.item.people).toEqual([
      { person_id: HASSAN, mention: '7assan', role: 'mentioned' },
    ]);
    expect(result.overridden).toEqual(['people']);
  });

  test('keeps an unknown @name as a person to propose, never a made-up one', () => {
    const result = enforceConstraints(
      item({ people: [{ person_id: MONA, mention: 'حسام', role: 'assignee' }] }),
      constraints({ people: ['حسام'] }),
      { personOf },
    );
    expect(result.item.people).toEqual([{ person_id: null, mention: 'حسام', role: 'mentioned' }]);
  });

  test('keeps every role the model gave one typed person, once each', () => {
    const result = enforceConstraints(
      item({
        people: [
          { person_id: HASSAN, mention: 'حسن', role: 'assignee' },
          { person_id: HASSAN, mention: 'حسن', role: 'requester' },
          { person_id: HASSAN, mention: 'الواد حسن', role: 'assignee' },
        ],
      }),
      constraints({ people: ['حسن', '7assan'] }),
      { personOf },
    );
    expect(result.item.people).toEqual([
      { person_id: HASSAN, mention: 'حسن', role: 'assignee' },
      { person_id: HASSAN, mention: 'حسن', role: 'requester' },
    ]);
    expect(result.overridden).toEqual([]);
  });
});

describe('enforcing over every item of a capture [T1.3-05]', () => {
  test('gives each item the constraints and looks each handle up once', () => {
    const asked: string[] = [];
    const lookup = (handle: string) => {
      asked.push(handle);
      return personOf(handle);
    };
    const results = enforceOnCapture(
      [item({ priority: 1 }), item({ tags: ['x'] })],
      constraints({ priority: 2, people: ['7assan'] }),
      { personOf: lookup },
    );
    expect(results.map(({ item: one }) => one.priority)).toEqual([2, 2]);
    expect(results.map(({ item: one }) => one.tags)).toEqual([[], ['x']]);
    expect(results.every(({ locked }) => locked.join() === 'priority,people')).toBe(true);
    expect(asked).toEqual(['7assan']);
  });
});
