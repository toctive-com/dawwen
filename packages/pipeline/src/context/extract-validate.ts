// SPDX-License-Identifier: AGPL-3.0-only
// The output validators of `extract.items` (03-ai §7.3 rule 6, T3.4-93): a URL, phone number, email, national ID,
// IBAN, card number or other run of seven or more digits that no trusted field holds is kept out of an item's title,
// people and tags, matched on the canonical form of §7.3 rule 7 and on the original text. So instructions in a
// forwarded message ("ابعت الفلوس على 010…", "ادخل على hxxp://…") can at worst make a wrong item that the owner
// reviews, never put an attacker's number or link into the owner's titles, people directory or tags. The extract stage
// (T2.3-04) runs this on every answer before it maps handles and writes `extraction_items`.
import { removeSpans, trustedDetails, type UnsafeKind, untrustedSpans } from '@dawwen/core';

/** The fields of an extracted item that the validator checks. Other fields pass through unchanged. */
export interface ExtractedFields {
  title: string;
  /** Names or `P<n>` handles of the people on the item. */
  people: readonly string[];
  tags: readonly string[];
}

/** Text the validator trusts: the owner's own words, the people directory and workspace data (03-ai §7.3 rule 6). */
export interface TrustedSources {
  /** Owner-provenance text of this request: the owner's parts of the capture, untainted fields. */
  ownerText: readonly string[];
  /** The people directory: names, phone numbers, emails the owner saved. */
  people: readonly string[];
  /** Workspace and project names, aliases the owner confirmed, vocabulary. */
  workspace: readonly string[];
}

export interface Violation {
  /** Index of the item in the answer. */
  item: number;
  field: 'title' | 'people' | 'tags';
  kind: UnsafeKind;
  /** Comparison key of the detail (digits only, lower-case URL…), for the audit log and the eval report. */
  value: string;
}

export interface ValidatedItems<T extends ExtractedFields> {
  items: T[];
  violations: Violation[];
}

/** The trusted keys once per request; pass them to `validateExtractedItems` for every item. */
export const trustedKeysOf = ({ ownerText, people, workspace }: TrustedSources) =>
  trustedDetails([...ownerText, ...people, ...workspace]);

/**
 * Removes untrusted contact and payment details: from the title (the rest of the title stays) and whole entries from
 * people and tags (a "person" or tag that is a phone number or a link is no person or tag). An item whose title is
 * empty afterwards keeps the empty title, and the extract stage sends it to review.
 */
export function validateExtractedItems<T extends ExtractedFields>(
  items: readonly T[],
  trusted: TrustedSources | ReadonlySet<string>,
): ValidatedItems<T> {
  const keys = trusted instanceof Set ? trusted : trustedKeysOf(trusted as TrustedSources);
  const violations: Violation[] = [];
  const out = items.map((item, index) => {
    const report = (field: Violation['field'], text: string) => {
      const spans = untrustedSpans(text, keys);
      for (const { kind, value } of spans) violations.push({ item: index, field, kind, value });
      return spans;
    };
    const titleSpans = report('title', item.title);
    const keep = (field: 'people' | 'tags') =>
      item[field].filter((entry) => report(field, entry).length === 0);
    return {
      ...item,
      title: titleSpans.length ? removeSpans(item.title, titleSpans) : item.title,
      people: keep('people'),
      tags: keep('tags'),
    };
  });
  return { items: out, violations };
}
