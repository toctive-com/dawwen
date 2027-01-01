// SPDX-License-Identifier: AGPL-3.0-only
import { type CaptureConstraints, captureConstraints, NO_CONSTRAINTS } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import { constraintsSlotOf, renderConstraints } from './constraints.js';
import { parsePrompt, renderPrompt } from './template.js';

const OFFICE = '01900000-0000-7000-8000-00000000c001';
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
