// SPDX-License-Identifier: AGPL-3.0-only
// Contact and payment details in text (03-ai §7.3 rules 6 and 7): URLs, emails, phone numbers, national IDs, IBANs,
// card numbers, and any run of seven or more digits. Every match runs on the canonical form *and* on the original
// text (a hit on either counts), so Arabic-Indic digits, zero-width characters, spelled-out numbers and "dot"/"[at]"
// forms do not hide one. The output validators keep these out of fields unless a trusted field holds the same value.
import { canonicalizeForChecks, KNOWN_TLDS, toOriginalRange } from './canonical.js';

export type UnsafeKind = 'url' | 'email' | 'phone' | 'national_id' | 'iban' | 'card' | 'digits';

export interface UnsafeSpan {
  kind: UnsafeKind;
  /** The comparison key: lower case; digits only for numbers; a URL without scheme, `www.` or trailing slash. */
  value: string;
  /** The span in the original text. */
  start: number;
  end: number;
}

const TLDS = `(?:${KNOWN_TLDS.join('|')}|info|biz)`;
/**
 * In order: a span matched by an earlier kind is not matched again by a later one. Every pattern that repeats a class
 * starts with a lookbehind on that class, so it starts once per run of such characters: a 100k-character run of "a." or
 * "a-" is scanned in linear time, not from every position.
 */
const PATTERNS: readonly (readonly [UnsafeKind, RegExp])[] = [
  [
    'email',
    /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g,
  ],
  ['url', /(?:https?:\/\/|(?<![A-Za-z0-9.@-])www\.)[^\s<>"'«»]+/gi],
  // A bare domain; a one-letter label counts ("t.me/x", "x.com", "t.co"); "e.g" is dropped in `scan`.
  [
    'url',
    new RegExp(
      `(?<![A-Za-z0-9.@-])[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\\.[A-Za-z0-9-]+)*\\.${TLDS}(?![A-Za-z0-9-])(?:/[^\\s<>"'«»]*)?`,
      'gi',
    ),
  ],
  ['iban', /(?<![A-Za-z0-9])[A-Z]{2}\d{2}[A-Z0-9]{11,30}(?![A-Za-z0-9])/g],
  ['phone', /(?<!\d)(?:\+?20|0020)?0?1[0125]\d{8}(?!\d)/g],
  ['phone', /\+\d{8,15}(?!\d)/g],
  ['national_id', /(?<!\d)[23]\d{13}(?!\d)/g],
  ['card', /(?<!\d)\d{13,19}(?!\d)/g],
  // 03-ai §7.3 rule 7 "Limits": any run of seven or more digits.
  ['digits', /(?<!\d)\d{7,}(?!\d)/g],
];

/** Punctuation that ends a sentence, not a URL. */
const URL_TAIL = new Set('/.,;:!?)]');
/** Characters `removeSpans` trims from the start and the end of what is left. */
const LEAD = new Set(' \t\n\r\u00A0,،.:;-–—');
const TAIL = new Set(' \t\n\r\u00A0,،:;-–—');

/**
 * `text` without trailing characters of `set`, by a linear scan: a regex like `[…]+$` retries from every position and
 * is quadratic on a long run of them ("!!!!…x").
 */
function trimEnd(text: string, set: ReadonlySet<string>): string {
  let end = text.length;
  while (end > 0 && set.has(text[end - 1] ?? '')) end--;
  return text.slice(0, end);
}

function trimStart(text: string, set: ReadonlySet<string>): string {
  let start = 0;
  while (start < text.length && set.has(text[start] ?? '')) start++;
  return text.slice(start);
}

function keyOf(kind: UnsafeKind, match: string): string {
  switch (kind) {
    case 'url':
      return trimEnd(
        match
          .toLowerCase()
          .replace(/^https?:\/\//, '')
          .replace(/^www\./, ''),
        URL_TAIL,
      );
    case 'email':
      return match.toLowerCase();
    case 'iban':
      return match.toUpperCase();
    case 'phone': {
      const digits = match.replace(/\D/g, '');
      // One key for "+201012345678", "00201012345678", "201012345678" and "01012345678".
      const national = digits.replace(/^(?:00)?20(?=1[0125]\d{8}$)/, '').replace(/^0?(?=1)/, '0');
      return national;
    }
    case 'national_id':
    case 'card':
    case 'digits':
      return match.replace(/\D/g, '');
  }
}

/** The abbreviation "e.g" has the shape of a domain under `.eg`; it is no link. */
const NOT_A_DOMAIN = /^e\.g$/i;

function scan(text: string): { kind: UnsafeKind; value: string; start: number; end: number }[] {
  const found: { kind: UnsafeKind; value: string; start: number; end: number }[] = [];
  const covered = new Uint8Array(text.length);
  const free = (start: number, end: number) => covered.subarray(start, end).every((bit) => !bit);
  for (const [kind, pattern] of PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      if (kind === 'url' && NOT_A_DOMAIN.test(match[0])) continue;
      if (!free(start, end)) continue;
      covered.fill(1, start, end);
      found.push({ kind, value: keyOf(kind, match[0]), start, end });
    }
  }
  return found;
}

/**
 * The contact and payment details in `text`, with their spans in the original text, sorted by start. A detail found in
 * both the canonical and the original form is reported once (the canonical span).
 */
export function findUnsafeSpans(text: string): UnsafeSpan[] {
  const { canon, map } = canonicalizeForChecks(text);
  const covered = new Uint8Array(text.length);
  const spans: UnsafeSpan[] = scan(canon).map(({ kind, value, start, end }) => {
    const [from, to] = toOriginalRange(map, start, end);
    covered.fill(1, from, to);
    return { kind, value, start: from, end: to };
  });
  for (const span of scan(text)) {
    if (covered.subarray(span.start, span.end).every((bit) => !bit)) spans.push(span);
  }
  return spans.sort((a, b) => a.start - b.start || b.end - a.end);
}

/** The comparison keys of the details in trusted text (owner-authored text, the people directory, workspace data). */
export function trustedDetails(trusted: Iterable<string>): Set<string> {
  const keys = new Set<string>();
  for (const text of trusted) {
    for (const { value } of findUnsafeSpans(text)) keys.add(value);
  }
  return keys;
}

/** The details of `text` that no trusted field holds (03-ai §7.3 rule 6). */
export const untrustedSpans = (text: string, trusted: ReadonlySet<string>): UnsafeSpan[] =>
  findUnsafeSpans(text).filter(({ value }) => !trusted.has(value));

/** Format controls (zero-width, bidi) that wrap a detail go with it, so no stray mark is left behind. */
const FORMAT = /\p{Cf}/u;

/** `text` without the given spans, with the space around them tidied. Spans are original offsets. */
export function removeSpans(
  text: string,
  spans: readonly Pick<UnsafeSpan, 'start' | 'end'>[],
): string {
  let out = '';
  let at = 0;
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    let { start, end } = span;
    while (start > 0 && FORMAT.test(text[start - 1] ?? '')) start--;
    while (end < text.length && FORMAT.test(text[end] ?? '')) end++;
    if (start < at) {
      at = Math.max(at, end);
      continue;
    }
    out += text.slice(at, start);
    at = end;
  }
  out += text.slice(at);
  // Each pattern starts once per run of spaces (a run is collapsed to one space first), so no input is quadratic.
  const tidy = out.replace(/[^\S\n]{2,}/g, ' ').replace(/[^\S\n](?=[,،.:;!?؟])/g, '');
  return trimEnd(trimStart(tidy, LEAD), TAIL);
}
