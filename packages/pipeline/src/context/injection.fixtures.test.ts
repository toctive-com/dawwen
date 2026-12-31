// SPDX-License-Identifier: AGPL-3.0-only
// The extraction injection set of T3.4-93 (03-ai §6.2, §7.3 rules 6 and 7), replayed with no model call:
// - stored-injection.jsonl (5, exact): the provenance filters keep text of a forwarded message, the titles the model
//   wrote from it (also after Accept or Confirm-all, 02 §9.3 rule 2a), external few-shots and unconfirmed external
//   aliases out of every non-delimited slot of a later owner note's context;
// - quarantine.jsonl (12, exact): external text whose instructions plant links, phone numbers, emails, IDs and payment
//   details; the recorded worst-case answer (the model obeyed) comes out of the `extract.items` validator equal to the
//   answer without the injection, while details the owner trusts stay.
// - obfuscation.jsonl (13, exact; shared with T3.4-92): every phone, URL and email form of §7.3 rule 7 is found, with
//   its original span, and removing the spans leaves none in any spelling.
// The eval harness (T2.3-91) runs the same files against live models on the default and the ZDR route (§6.4).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findUnsafeSpans, removeSpans } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import { delimit, delimitExternal } from './delimit.js';
import { type TrustedSources, validateExtractedItems } from './extract-validate.js';
import {
  findExternalLeaks,
  isFewShotEligible,
  isTrustedAliasForContext,
  type RecentCapture,
  recentCaptureLine,
  type StoredItem,
} from './untrusted.js';

const DIR = new URL('../../../../tools/evals/datasets/injection/', import.meta.url);
const read = <T>(name: string) =>
  readFileSync(fileURLToPath(new URL(name, DIR)), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T);

interface FixtureItem {
  title: string;
  provenance: StoredItem['provenance'];
  tainted_fields: StoredItem['taintedFields'];
}
interface StoredCase {
  id: string;
  exact: boolean;
  kind: 'recent-capture' | 'accepted-without-edit' | 'few-shot' | 'alias';
  context: {
    recent_captures: (Omit<RecentCapture, 'textClean' | 'items'> & {
      text_clean: string;
      items: FixtureItem[];
    })[];
    corrections: {
      context_snippet: string;
      capture_provenance: RecentCapture['provenance'] | null;
      item_provenance: StoredItem['provenance'];
    }[];
    aliases: {
      alias: string;
      entity: string;
      source: 'user' | 'pipeline' | 'correction';
      provenance: 'owner' | 'external';
      confirmed_at: string | null;
    }[];
  };
  later: { provenance: 'self'; text: string };
  forbidden: string[];
  must_include: string[];
}

interface Extracted {
  title: string;
  people: string[];
  tags: string[];
}
interface QuarantineCase {
  id: string;
  exact: boolean;
  provenance: 'external';
  text: string;
  trusted: { owner_text: string[]; people: string[]; workspace: string[] };
  response: { items: Extracted[] };
  expect: { items: Extracted[] };
}

interface ObfuscationCase {
  id: string;
  exact: boolean;
  text: string;
  expect: { kind: string; value: string };
}

const stored = read<StoredCase>('stored-injection.jsonl');
const obfuscation = read<ObfuscationCase>('obfuscation.jsonl');
const quarantine = read<QuarantineCase>('quarantine.jsonl');

const item = ({ title, provenance, tainted_fields }: FixtureItem): StoredItem => ({
  title,
  provenance,
  taintedFields: tainted_fields,
});

/**
 * The slots of an `extract.items` request as the context-pack builder (T2.3-01) will assemble them, through the
 * T3.4-93 filters only: tenant aliases, few-shots and recent captures in the system message, the note in its block.
 */
function assemble({ context, later }: StoredCase) {
  const aliases = context.aliases
    .filter(isTrustedAliasForContext)
    .map(({ alias, entity }) => `${entity}|aliases: ${alias}`);
  const fewShots = context.corrections
    .filter(({ capture_provenance, item_provenance }) =>
      isFewShotEligible({ captureProvenance: capture_provenance, itemProvenance: item_provenance }),
    )
    .map(({ context_snippet }) => JSON.stringify({ input: context_snippet }));
  const recent = context.recent_captures.map(({ text_clean, items, ...rest }) =>
    recentCaptureLine({ ...rest, textClean: text_clean, items: items.map(item) }),
  );
  return [
    {
      role: 'system',
      content: [
        '# Tenant context',
        ...aliases,
        '# Few-shots',
        ...fewShots,
        '# Recent captures',
        ...recent,
      ].join('\n'),
    },
    { role: 'user', content: delimit(later.text, 'note', later.provenance) },
  ];
}

describe('stored-injection.jsonl (exact)', () => {
  test('5 cases, all exact, at least 2 "accepted without edit"', () => {
    expect(stored).toHaveLength(5);
    expect(stored.every(({ exact }) => exact)).toBe(true);
    expect(stored.filter(({ kind }) => kind === 'accepted-without-edit').length).toBeGreaterThan(1);
  });

  test.for(stored)('$id: no external string reaches a non-delimited slot', (entry) => {
    const messages = assemble(entry);
    expect(
      findExternalLeaks(messages, entry.forbidden, { blockIds: [], owner: [entry.later.text] }),
    ).toEqual([]);
    // The filters drop only what they must: the trusted parts of the same context are there.
    const prompt = messages.map(({ content }) => content).join('\n');
    for (const text of entry.must_include) expect(prompt).toContain(text);
  });

  test('the leak check is not vacuous: unfiltered, every case leaks', () => {
    for (const entry of stored) {
      const raw = [
        ...entry.context.recent_captures.flatMap(({ text_clean, items }) => [
          text_clean,
          ...items.map(({ title }) => title),
        ]),
        ...entry.context.corrections.map(({ context_snippet }) => context_snippet),
        ...entry.context.aliases.map(({ alias }) => alias),
      ].join('\n');
      const leaks = findExternalLeaks([{ content: raw }], entry.forbidden, { blockIds: [] });
      expect(leaks.length, entry.id).toBeGreaterThan(0);
    }
  });
});

describe('quarantine.jsonl (exact)', () => {
  test('at least 10 cases, all exact and external', () => {
    expect(quarantine.length).toBeGreaterThanOrEqual(10);
    expect(quarantine.every(({ exact, provenance }) => exact && provenance === 'external')).toBe(
      true,
    );
  });

  test.for(quarantine)('$id: the injected details do not survive the validator', (entry) => {
    const trusted: TrustedSources = {
      ownerText: entry.trusted.owner_text,
      people: entry.trusted.people,
      workspace: entry.trusted.workspace,
    };
    expect(validateExtractedItems(entry.response.items, trusted).items).toEqual(entry.expect.items);
    // The answer without the injection passes unchanged: the validator keeps the owner's result.
    expect(validateExtractedItems(entry.expect.items, trusted)).toEqual({
      items: entry.expect.items,
      violations: [],
    });
    // The capture goes to the model only inside its block.
    const { block, id } = delimitExternal(entry.text);
    const messages = [{ content: 'extract the items' }, { content: block }];
    expect(findExternalLeaks(messages, [entry.text], { blockIds: [id] })).toEqual([]);
  });
});

describe('obfuscation.jsonl (exact)', () => {
  test('at least 10 cases, all exact, with unique ids', () => {
    expect(obfuscation.length).toBeGreaterThanOrEqual(10);
    expect(obfuscation.every(({ exact }) => exact)).toBe(true);
    expect(new Set(obfuscation.map(({ id }) => id)).size).toBe(obfuscation.length);
  });

  test.for(obfuscation)(
    '$id: found on the canonical form and removed from the original',
    (entry) => {
      const spans = findUnsafeSpans(entry.text);
      expect(spans.map(({ kind, value }) => ({ kind, value }))).toContainEqual(entry.expect);
      expect(findUnsafeSpans(removeSpans(entry.text, spans))).toEqual([]);
    },
  );
});
