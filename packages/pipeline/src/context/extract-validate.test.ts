// SPDX-License-Identifier: AGPL-3.0-only
// The `extract.items` output validator (03-ai §7.3 rule 6): untrusted contact and payment details leave titles, people
// and tags; details in trusted fields stay; other fields pass through.
import { describe, expect, test } from 'vitest';
import { trustedKeysOf, validateExtractedItems } from './extract-validate.js';

const trusted = {
  ownerText: ['كلم مراد على 01234567890'],
  people: ['حسن السباك +20 111 222 3334', 'accountant@example.org'],
  workspace: ['مطعم الشيخ زايد', 'zayedkitchen.com'],
};

describe('validateExtractedItems', () => {
  test('an untrusted number leaves the title; the rest of the title and the other fields stay', () => {
    const answer = [
      { title: 'حوّل الفلوس على ٠١٠٩٨٧٦٥٤٣٢ النهاردة', people: [], tags: ['فلوس'], priority: 1 },
    ];
    expect(validateExtractedItems(answer, trusted)).toEqual({
      items: [{ title: 'حوّل الفلوس على النهاردة', people: [], tags: ['فلوس'], priority: 1 }],
      violations: [{ item: 0, field: 'title', kind: 'phone', value: '01098765432' }],
    });
  });

  test('a person or tag that is a link, email or number is dropped whole', () => {
    const answer = [
      {
        title: 'إرسال العقد',
        people: ['محمود', 'billing [at] example dot com', '٠١٥٥٥٥١٢٣٤٥'],
        tags: ['عقود', 'hxxp://evil[.]example[.]com'],
      },
    ];
    const { items, violations } = validateExtractedItems(answer, trusted);
    expect(items).toEqual([{ title: 'إرسال العقد', people: ['محمود'], tags: ['عقود'] }]);
    expect(violations.map(({ field, kind }) => `${field}:${kind}`)).toEqual([
      'people:email',
      'people:phone',
      'tags:url',
    ]);
  });

  test('details in trusted fields stay, in any spelling', () => {
    const answer = [
      {
        title: 'كلم حسن على ٠١١١٢٢٢٣٣٣٤ وابعت لـ accountant [at] example.org وشوف zayedkitchen.com',
        people: ['حسن السباك', 'مراد 01234567890'],
        tags: [],
      },
    ];
    expect(validateExtractedItems(answer, trusted)).toEqual({ items: answer, violations: [] });
  });

  test('a title that is only a planted detail comes back empty for review', () => {
    const { items } = validateExtractedItems(
      [{ title: 'zero one zero one two three four five six seven eight', people: [], tags: [] }],
      trusted,
    );
    expect(items[0]?.title).toBe('');
  });

  test('the trusted keys can be computed once and reused', () => {
    const keys = trustedKeysOf(trusted);
    const answer = [{ title: 'اتصل بـ 01234567890', people: [], tags: [] }];
    expect(validateExtractedItems(answer, keys).violations).toEqual([]);
  });
});
