// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  type CaptureConstraints,
  captureConstraints,
  captureConstraintsSchema,
  constrainedFields,
  hasConstraints,
  NO_CONSTRAINTS,
  ownerTextOf,
} from './constraints.js';

const OFFICE = '01900000-0000-7000-8000-00000000c001';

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
