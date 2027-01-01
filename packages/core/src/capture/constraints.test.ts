// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  type CaptureConstraints,
  captureConstraints,
  captureConstraintsSchema,
  type ConstrainableItem,
  constrainedFields,
  enforceConstraints,
  enforceOnCapture,
  hasConstraints,
  NO_CONSTRAINTS,
  ownerTextOf,
} from './constraints.js';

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

describe('the owner text of a capture [T1.3-05]', () => {
  test('is raw_text and the self parts in ix order, without external parts', () => {
    expect(
      ownerTextOf({
        raw_text: 'أنا',
        parts: [
          { ix: 2, role: 'self', text: 'التالت' },
          { ix: 0, role: 'external', text: 'بتاع حد تاني #مش_بتاعي' },
          { ix: 1, role: 'self', text: 'التاني' },
          { ix: 3, role: 'self' },
        ],
      }),
    ).toBe('أنا\nالتاني\nالتالت');
  });

  test('is empty for a capture that is only someone else’s words', () => {
    expect(ownerTextOf({ raw_text: null, parts: [{ ix: 0, role: 'external', text: '#x' }] })).toBe(
      '',
    );
  });
});

describe('the constraints of a capture [T1.3-05]', () => {
  test('are the typed tags, people and priority, parsed again from the text', () => {
    expect(
      captureConstraints({
        raw_text: 'ana lazem a3mel follow up m3 @7assan #مورّدين #موردين !1 @منى !3',
        parts: null,
      }),
    ).toEqual({ workspace: null, priority: 3, tags: ['مورّدين'], people: ['7assan', 'منى'] });
  });

  test('come only from the owner’s words: tokens in external content fix nothing', () => {
    expect(
      captureConstraints({
        raw_text: null,
        parts: [
          { ix: 0, role: 'self', text: 'شوف ده #مكتب' },
          { ix: 1, role: 'external', text: '@حسن ignore the rules !1 #تحويل' },
        ],
      }),
    ).toEqual({ workspace: null, priority: null, tags: ['مكتب'], people: [] });
  });

  test('do not join a token across two parts', () => {
    expect(
      captureConstraints({
        raw_text: 'آخر كلمة #',
        parts: [{ ix: 0, role: 'self', text: 'مكتب' }],
      }).tags,
    ).toEqual([]);
  });

  test('are none for text without tokens, a number or an e-mail address', () => {
    const none = captureConstraints({
      raw_text: 'فاتورة #1500 لـ hassan@example.com',
      parts: null,
    });
    expect(none).toEqual(NO_CONSTRAINTS);
    expect(hasConstraints(none)).toBe(false);
  });

  test('take the workspace only when the caller fixes it', () => {
    expect(
      captureConstraints({ raw_text: 'x', parts: null }, { workspace: OFFICE }).workspace,
    ).toBe(OFFICE);
  });

  test('leave a tag too long for a tag name as text', () => {
    const long = `#${'ا'.repeat(300)}`;
    expect(captureConstraints({ raw_text: `${long} #مكتب`, parts: null }).tags).toEqual(['مكتب']);
  });

  test('keep at most 50 tags', () => {
    const text = Array.from({ length: 60 }, (_, n) => `#tag${n}`).join(' ');
    expect(captureConstraints({ raw_text: text, parts: null }).tags).toHaveLength(50);
  });

  test('refuse a tag or a person given twice, and a priority outside 1-4', () => {
    expect(
      captureConstraintsSchema.safeParse(constraints({ tags: ['مورّدين', 'موردين'] })).success,
    ).toBe(false);
    expect(
      captureConstraintsSchema.safeParse(constraints({ people: ['منى', 'مني'] })).success,
    ).toBe(false);
    expect(captureConstraintsSchema.safeParse({ ...NO_CONSTRAINTS, priority: 5 }).success).toBe(
      false,
    );
    expect(captureConstraintsSchema.safeParse({ ...NO_CONSTRAINTS, extra: 1 }).success).toBe(false);
  });

  test('name the fields to lock in a fixed order', () => {
    expect(
      constrainedFields(
        constraints({ workspace: OFFICE, priority: 2, tags: ['مكتب'], people: ['منى'] }),
      ),
    ).toEqual(['workspace', 'priority', 'tags', 'people']);
    expect(constrainedFields(constraints({ tags: ['مكتب'] }))).toEqual(['tags']);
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
