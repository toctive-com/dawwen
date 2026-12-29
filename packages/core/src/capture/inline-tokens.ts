// SPDX-License-Identifier: AGPL-3.0-only
// Inline tokens of a typed capture (E1 F1.3 "Inline tokens"): `#tag`, `@person` and `!1`…`!4`. The quick-capture sheet
// runs this for its live chips and the pipeline runs it again as the authority (03-ai §3.5 rule 3), so both read the
// same tokens from the same text. Deterministic and pure: no lookup of tags or people happens here.
import { type AliasScript, detectScript } from '../text/script.js';
import { normalizeArabic } from '../text/normalize.js';

/** `items.priority`: 1 is the highest (02-architecture §2.4). */
export type InlinePriority = 1 | 2 | 3 | 4;

interface TokenSpan {
  /** UTF-16 offsets of the token in the parsed text, sign included: `text.slice(start, end) === raw`. */
  start: number;
  end: number;
  raw: string;
}

export type InlineToken =
  | (TokenSpan & {
      kind: 'tag';
      /** As typed, without the sign. */
      name: string;
      /** `normalizeArabic(name)`: "#مورّدين" and "#موردين" are one tag. */
      norm: string;
    })
  | (TokenSpan & {
      kind: 'person';
      /** As typed, without the sign: a name, an alias or a Franco spelling ("7assan"). */
      handle: string;
      norm: string;
      script: AliasScript;
    })
  | (TokenSpan & { kind: 'priority'; priority: InlinePriority });

export interface InlineTokens {
  /** Every token, in text order. */
  tokens: InlineToken[];
  /** Tag names, first spelling of each normalized name, in text order. */
  tags: string[];
  /** Person handles, first spelling of each normalized handle, in text order. */
  people: string[];
  /** The last `!n` of the text: the one typed last wins. `null` when there is none. */
  priority: InlinePriority | null;
  /** The text without its tokens, for the title. `raw_text` keeps the tokens. */
  text: string;
}

/** The signs, with their full-width forms that some keyboards type. */
const SIGNS: Readonly<Record<string, InlineToken['kind']>> = {
  '#': 'tag',
  '＃': 'tag',
  '@': 'person',
  '＠': 'person',
  '!': 'priority',
  '！': 'priority',
};
const SIGN = /[#＃@＠!！]/gu;

/** Direction marks and isolates: invisible, so they neither join nor split a word. */
const BIDI = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;
/**
 * What may stand right before a sign: a space, a direction mark, an opening bracket or quote, or a list separator
 * typed without a space (`،` `؛` `,` `;`). A letter, digit or other sign there means the sign is part of something
 * else: "a@b.com", "C#", "wow!1", "##".
 */
const BEFORE = /[\s\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069([{«“‘"'،؛,;]/u;
/**
 * A word: letters (tatweel included), harakat, digits of any script, `_`, `-`, the joiners, and the apostrophe of
 * Franco "3'" (غ). Everything else ends it, Arabic punctuation ، ؛ ؟ and emoji included.
 */
const WORD = /(?:[\p{L}\p{M}\p{Nd}_'-]|\u200C|\u200D)+/uy;
/** A word does not end in a joiner, a dash or a quote: "#tag-" and "'#tag'" give "tag". */
const TRAILING = new Set(['_', "'", '-', '\u200C', '\u200D']);
const LETTER = /\p{L}/u;
/**
 * `.com`, `:8080`, `/path`: the word goes on as an address, so it is not a token. Only a Latin letter or digit counts,
 * so a sentence typed with no space after its full stop ("@حسن.بكرة") keeps its token.
 */
const ADDRESS_GOES_ON = /^[.:/][a-z0-9]/iu;
/** A clock time after `@`: "@5pm", "@10:30", "@٩م". */
const TIME = /^\p{Nd}{1,2}(?:[:.]\p{Nd}{2})?(?:am|pm|a|p|ص|م)?$/iu;
/** `!1`…`!4` in any digit script. */
const PRIORITY = /[1-4١-٤۱-۴]/uy;
const AFTER_PRIORITY = /[\p{L}\p{M}\p{Nd}_]/u;

/**
 * Links and e-mail addresses: a sign inside one is never a token ("https://x.com/#top", "a.b@c.org"). The scheme
 * and the local part are bounded (RFC 3986 schemes are short; RFC 5321 local parts are at most 64 characters), so a
 * long run of letters costs linear time, not quadratic.
 */
const ADDRESSES =
  /(?:[a-z][a-z0-9+.-]{0,31}:\/\/|www\.)[^\s<>"«»]+|[a-z0-9._%+-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+/giu;

const digitValue = (digit: string) => (digit.codePointAt(0) ?? 0) % 16;

function addressRanges(text: string): [number, number][] {
  return [...text.matchAll(ADDRESSES)].map((match) => [match.index, match.index + match[0].length]);
}

/** Skips direction marks right after the sign: some keyboards put one there. */
function skipBidi(text: string, at: number): number {
  let index = at;
  while (index < text.length && BIDI.test(text[index] ?? '')) index += 1;
  return index;
}

function readWord(text: string, at: number): string {
  WORD.lastIndex = at;
  const word = WORD.exec(text)?.[0] ?? '';
  let end = word.length;
  while (end > 0 && TRAILING.has(word[end - 1] ?? '')) end -= 1;
  return word.slice(0, end);
}

function readToken(text: string, sign: number, kind: InlineToken['kind']): InlineToken | null {
  const bodyStart = skipBidi(text, sign + 1);
  if (kind === 'priority') {
    PRIORITY.lastIndex = bodyStart;
    const digit = PRIORITY.exec(text)?.[0];
    if (digit === undefined) return null;
    const end = bodyStart + 1;
    if (AFTER_PRIORITY.test(text[end] ?? '')) return null;
    return {
      kind,
      priority: digitValue(digit) as InlinePriority,
      start: sign,
      end,
      raw: text.slice(sign, end),
    };
  }
  const word = readWord(text, bodyStart);
  if (!LETTER.test(word)) return null;
  const end = bodyStart + word.length;
  if (ADDRESS_GOES_ON.test(text.slice(end, end + 2))) return null;
  const span = { start: sign, end, raw: text.slice(sign, end) };
  const norm = normalizeArabic(word);
  if (kind === 'tag') return { kind, name: word, norm, ...span };
  if (TIME.test(word)) return null;
  return { kind, handle: word, norm, script: detectScript(word), ...span };
}

/** Spaces and tabs, not line breaks: lines of a pasted note stay lines. */
const GAP = /[^\S\n]/u;
/** Signs that close a phrase: the space before a removed token goes, not the one after, so "x #tag، y" gives "x، y". */
const CLOSING = /[،؛؟,.;:!?)\]}»”’"'\n]/u;

/** The span to remove for a token: the token and the spaces on one side, so no double space or space before a sign is left. */
function removal(text: string, token: InlineToken): [number, number] {
  let after = token.end;
  while (after < text.length && GAP.test(text[after] ?? '')) after += 1;
  if (after < text.length && !CLOSING.test(text[after] ?? '')) return [token.start, after];
  let before = token.start;
  while (before > 0 && GAP.test(text[before - 1] ?? '')) before -= 1;
  return [before, after];
}

/** The text without its tokens: only the spaces next to a token change, the rest stays as typed. */
function stripTokens(text: string, tokens: readonly InlineToken[]): string {
  let out = '';
  let from = 0;
  for (const token of tokens) {
    const [start, end] = removal(text, token);
    out += text.slice(from, Math.max(from, start));
    from = end;
  }
  return (out + text.slice(from)).trim();
}

function uniqueBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const value = key(item);
    if (seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

/**
 * Finds the inline tokens of a typed capture. A token starts at a sign that stands at the start, after a space or
 * after an opening bracket, quote or separator, and runs to the first sign that is not part of a word, so ، ؛ ؟ and
 * other punctuation end it. Not tokens: a numeric `#1500`, an `@` or `#` inside an e-mail address or a link, an
 * `@5pm`, and `!n` outside 1–4. Tags and handles keep the spelling typed; `norm` is for matching.
 */
export function parseInlineTokens(text: string): InlineTokens {
  const addresses = addressRanges(text);
  const tokens: InlineToken[] = [];
  let next = 0;
  for (const match of text.matchAll(SIGN)) {
    const sign = match.index;
    if (sign < next) continue;
    const before = text[sign - 1];
    if (before !== undefined && !BEFORE.test(before)) continue;
    if (addresses.some(([start, end]) => sign >= start && sign < end)) continue;
    const token = readToken(text, sign, SIGNS[match[0]] ?? 'tag');
    if (token === null) continue;
    tokens.push(token);
    next = token.end;
  }
  const tags = uniqueBy(
    tokens.flatMap((token) => (token.kind === 'tag' ? [token] : [])),
    (tag) => tag.norm,
  ).map((tag) => tag.name);
  const people = uniqueBy(
    tokens.flatMap((token) => (token.kind === 'person' ? [token] : [])),
    (person) => person.norm,
  ).map((person) => person.handle);
  const priorities = tokens.flatMap((token) => (token.kind === 'priority' ? [token.priority] : []));
  return {
    tokens,
    tags,
    people,
    priority: priorities.at(-1) ?? null,
    text: stripTokens(text, tokens),
  };
}

/** The `#tag` or `@person` that the caret is in while it is typed: what autocomplete completes (F1.3). */
export interface ActiveToken {
  kind: 'tag' | 'person';
  /** UTF-16 offset of the sign. */
  start: number;
  /** UTF-16 offset after the word that the caret is in, so a pick replaces the whole word. */
  end: number;
  /** What is typed between the sign and the caret; empty right after the sign. */
  query: string;
}

const WORD_CHAR = /^(?:[\p{L}\p{M}\p{Nd}_'-]|\u200C|\u200D)$/u;

/**
 * The token being typed at `caret`, or `null`. It follows the rules of `parseInlineTokens` for where a sign may stand
 * and for addresses, and also returns a sign with nothing after it yet (`query` empty), so the list opens on "@". A
 * `#` followed by digits only is no tag ("#15"); an `@` followed by digits may still be Franco ("@7" for 7assan).
 */
export function activeTokenAt(text: string, caret: number): ActiveToken | null {
  if (caret < 0 || caret > text.length) return null;
  let wordStart = caret;
  while (wordStart > 0 && WORD_CHAR.test(text[wordStart - 1] ?? '')) wordStart -= 1;
  let sign = wordStart - 1;
  while (sign >= 0 && BIDI.test(text[sign] ?? '')) sign -= 1;
  const kind = SIGNS[text[sign] ?? ''];
  if (kind !== 'tag' && kind !== 'person') return null;
  const before = text[sign - 1];
  if (before !== undefined && !BEFORE.test(before)) return null;
  if (addressRanges(text).some(([start, end]) => sign >= start && sign < end)) return null;
  const word = readWord(text, wordStart);
  const query = text.slice(wordStart, Math.min(caret, wordStart + word.length));
  if (kind === 'tag' && query !== '' && !LETTER.test(query)) return null;
  return { kind, start: sign, end: wordStart + Math.max(word.length, query.length), query };
}

/** A name as one token word: spaces become `_` ("حسن علي" → "حسن_علي"), since a space ends a token. */
export const tokenWordOf = (name: string): string => name.trim().replace(/\s+/gu, '_');

/**
 * The text after picking a suggestion for `token`: the sign stays, the typed word becomes `word`, and one space follows
 * unless one is already there. `caret` is where typing goes on.
 */
export function completeToken(
  text: string,
  token: Pick<ActiveToken, 'start' | 'end'>,
  word: string,
): { text: string; caret: number } {
  const sign = text[token.start] ?? '';
  const rest = text.slice(token.end);
  const head = `${text.slice(0, token.start)}${sign}${tokenWordOf(word)}`;
  const spaced = /^\s/u.test(rest) ? rest : ` ${rest}`;
  return { text: head + spaced, caret: head.length + 1 };
}
