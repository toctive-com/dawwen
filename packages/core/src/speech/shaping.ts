// SPDX-License-Identifier: AGPL-3.0-only
// The spoken shaping rules (F3.3 Behavior 2, T3.3-04): what of an agent reply the voice reads, before the spoken-form
// preprocessor (`spokenForm`, T3.3-02) rewrites numbers and times. The full reply stays on screen; the voice gets
//   - the text without Markdown (emphasis, links by their text, headings as sentences, no code, images or tables
//     markup; inline code by its text);
//   - lists and tables by their first three items, then «وفيه كمان تلات حاجات على الشاشة» / "and 3 more on the screen";
//   - the reply's chips by their titles (F3.1 Behavior 9: tool chips come before the answer, as the chat shows them);
//   - at most ≈ 25 s of speech (≈ 60 Arabic words, 03-ai §8.5), cut at the end of a sentence, else of a clause, else
//     of a word, and closed with «التفاصيل على الشاشة» / "The details are on the screen." (F3.3 Edge cases).
//
// Pure and deterministic, like `spokenForm`: a phone and the server shape the same reply the same way. Digits stay
// digits here; `spokenForm` reads them after this.
import { numbersIn } from '../text/digits.js';
import { normalizeArabic } from '../text/normalize.js';
import { detectScript } from '../text/script.js';
import { cardinal, counted, MAX_CARDINAL } from './egyptian-numbers.js';

export type SpokenLanguage = 'ar' | 'en';

/** A chip of the reply (an entity reference or a tool chip), read by its title. */
export interface SpokenChip {
  title: string;
}

export interface SpokenReplyInput {
  /** The reply as the chat renders it: Markdown. */
  text: string;
  /** The reply's chips in the order the chat shows them. A title the text already says is not read twice. */
  chips?: readonly SpokenChip[];
}

export interface SpokenShapingOptions {
  /** The reply's language. Without it, a reply whose letters are mostly Arabic is `ar`, else `en`. */
  language?: SpokenLanguage;
  /** The longest reading, in seconds (F3.3: ≈ 25 s). `Infinity` turns the cap off. */
  maxSeconds?: number;
  /** How many items of a list or table are read before the "and N more" phrase (F3.3: 3). */
  listLimit?: number;
}

export interface SpokenReply {
  /** What the voice reads, still with digits (for `spokenForm`); '' when there is nothing to read. */
  text: string;
  language: SpokenLanguage;
  /** The estimated reading time of `text`, in seconds (`SPEAKING_RATE`). */
  estimatedSeconds: number;
  /** The list and table items left to the screen, all lists together. */
  omittedListItems: number;
  /** The text ends with the "details on the screen" phrase: it was cut at the cap, or had code the voice skips. */
  detailsOnScreen: boolean;
}

/** F3.3 Behavior 2. */
export const SPOKEN_MAX_SECONDS = 25;
export const SPOKEN_LIST_LIMIT = 3;

/**
 * Spoken words per second. Arabic from F3.3 and 03-ai §8.5 («≤ 25 s ≈ 60 words»); English at a calm ≈ 155 words a
 * minute. Numbers count as the words they are read as (`spokenWords`).
 */
export const SPEAKING_RATE: Readonly<Record<SpokenLanguage, number>> = Object.freeze({
  ar: 60 / 25,
  en: 155 / 60,
});

const PHRASES = {
  ar: {
    details: 'التفاصيل على الشاشة.',
    more: (n: number) =>
      `وفيه كمان ${counted(n, { singular: 'حاجة', dual: 'حاجتين', plural: 'حاجات', feminine: true })} على الشاشة.`,
    itemJoin: '؛ ',
    cellJoin: '، ',
  },
  en: {
    details: 'The details are on the screen.',
    more: (n: number) => `And ${String(n)} more on the screen.`,
    itemJoin: '; ',
    cellJoin: ', ',
  },
} as const;

// ---- Markdown -------------------------------------------------------------------------------------------------------

/** Bidi controls (LRM, RLM, ALM, embeddings, isolates) and the zero-width joiners of copied text: not read. */
const FORMAT_CONTROLS = /[\u061C\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/gu;
const FENCE = /^ {0,3}(`{3,}|~{3,})/u;
const HEADING = /^ {0,3}#{1,6}(?:\s+(.*?))?\s*#*\s*$/u;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/u;
const SETEXT = /^ {0,3}=+\s*$/u;
const QUOTE = /^ {0,3}>[ \t]?/u;
const LIST_ITEM = /^([ \t]*)(?:[-*+•]|\p{Nd}{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?(.*)$/u;
const TABLE_ROW = /^\s*\|.*\|\s*$/u;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/u;
const LINK_DEFINITION = /^ {0,3}\[[^\]]+\]:\s*\S+.*$/u;
/** `\*` and the other escapes of CommonMark: kept as their character, out of reach of the emphasis rules. */
const ESCAPE = /\\([!-/:-@[-`{-~])/gu;
const ESCAPED_BASE = 0xf0000;

/** Inline Markdown to plain text: «**بكرة** الساعة `3`» → «بكرة الساعة 3». */
export function stripInlineMarkdown(text: string): string {
  let out = text
    .replace(FORMAT_CONTROLS, '')
    .replace(ESCAPE, (_, char: string) => String.fromCodePoint(ESCAPED_BASE + char.charCodeAt(0)));
  out = out
    .replace(/`+([^`]*?)`+/gu, (_, code: string) => code.trim())
    .replace(/!\[[^\]]*\]\([^)]*\)/gu, '')
    .replace(/!\[[^\]]*\]\[[^\]]*\]/gu, '')
    .replace(/\[\^[^\]]+\]/gu, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/gu, '$1')
    .replace(/<((?:https?|mailto):[^>\s]+)>/giu, '$1')
    .replace(/<br\s*\/?>/giu, ' ')
    .replace(/<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/giu, '')
    .replace(/~~(?=\S)(.+?)~~/gu, '$1');
  // Twice, for «***x***» and «**_x_**».
  for (let pass = 0; pass < 2; pass += 1) {
    out = out
      .replace(/\*\*(?=\S)(.+?)\*\*/gu, '$1')
      .replace(/(?<![\p{L}\p{N}_])__(?=\S)(.+?)__(?![\p{L}\p{N}_])/gu, '$1')
      .replace(/\*(?=[^\s*])(.+?)\*/gu, '$1')
      .replace(/(?<![\p{L}\p{N}_])_(?=[^\s_])(.+?)_(?![\p{L}\p{N}_])/gu, '$1');
  }
  return out
    .replace(/[\u{F0000}-\u{F007F}]/gu, (char) =>
      String.fromCharCode((char.codePointAt(0) ?? ESCAPED_BASE) - ESCAPED_BASE),
    )
    .replace(/\s+/gu, ' ')
    .trim();
}

type Block = { kind: 'text'; text: string } | { kind: 'list'; items: string[] };

interface Parsed {
  blocks: Block[];
  /** Code was left out. */
  skipped: boolean;
}

function tableCells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/u, '')
    .replace(/\|$/u, '')
    .split(/(?<!\\)\|/u)
    .map((cell) => cell.trim())
    .filter(Boolean);
}

/** The blocks of a reply: paragraphs and headings as text, lists and table rows as items. */
function parseBlocks(markdown: string): Parsed {
  const lines = markdown.replace(/\r\n?/gu, '\n').split('\n');
  const blocks: Block[] = [];
  let skipped = false;
  let paragraph: string[] = [];
  let list: { indent: number; items: string[]; nested: boolean } | undefined;
  let fence: string | undefined;

  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ kind: 'text', text: paragraph.join(' ') });
    paragraph = [];
  };
  const flushList = () => {
    if (list?.items.length) blocks.push({ kind: 'list', items: list.items });
    list = undefined;
  };
  const flush = () => {
    flushParagraph();
    flushList();
  };

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index] ?? '';
    if (fence !== undefined) {
      if (raw.trim().startsWith(fence)) fence = undefined;
      continue;
    }
    const fenceOpen = FENCE.exec(raw);
    if (fenceOpen) {
      flush();
      fence = fenceOpen[1];
      skipped = true;
      continue;
    }
    const line = raw.replace(QUOTE, '').replace(QUOTE, '');
    if (!line.trim()) {
      flushParagraph();
      if (list) list.nested = false;
      continue;
    }
    if (LINK_DEFINITION.test(line)) continue;
    if (RULE.test(line) || SETEXT.test(line)) {
      flush();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      if (heading[1]) blocks.push({ kind: 'text', text: heading[1] });
      continue;
    }
    if (TABLE_ROW.test(line)) {
      flushParagraph();
      if (list && list.indent !== -1) flushList();
      // A header row is the one above the |---| rule: a label, not an item.
      if (TABLE_RULE.test(lines[index + 1] ?? '') && !TABLE_RULE.test(line)) {
        index += 1;
        list ??= { indent: -1, items: [], nested: false };
        continue;
      }
      if (TABLE_RULE.test(line)) continue;
      list ??= { indent: -1, items: [], nested: false };
      const cells = tableCells(line);
      if (cells.length) list.items.push(cells.join('\u0000'));
      continue;
    }
    if (list?.indent === -1) flushList();
    const item = LIST_ITEM.exec(line);
    if (item) {
      flushParagraph();
      const indent = (item[1] ?? '').replace(/\t/gu, '    ').length;
      if (list && indent > list.indent) {
        // A sub-item: detail of its parent, left to the screen.
        list.nested = true;
        continue;
      }
      if (!list) list = { indent, items: [], nested: false };
      list.nested = false;
      list.items.push(item[2] ?? '');
      continue;
    }
    if (list && /^\s/u.test(line)) {
      // The continuation of an item, or of a sub-item (skipped with it).
      if (!list.nested) list.items[list.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  flush();
  return { blocks, skipped };
}

// ---- Sentences and their length -------------------------------------------------------------------------------------

const SENTENCE_END = /[.!?؟…]$/u;
/** The end of a sentence: its mark, then a space. «1.5» and «3.30» are not. */
const SENTENCE_BREAK = /(?<=[.!?؟…]["'»”)\]]?)\s+/u;
const CLAUSE_BREAK = /(?<=[،,؛;:])\s+/u;
const TRAILING_MARK = /[\s،,؛;:.!?؟…-]+$/u;

const sentence = (text: string) => {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return SENTENCE_END.test(trimmed) || trimmed.endsWith(':') ? trimmed : `${trimmed}.`;
};

/** The words a number is read as: «1500» → «ألف وخمسمية», 2; a phone number or a code, one word a digit. */
function numberWords(digits: string): number {
  if (digits.length > 1 && digits.startsWith('0')) return digits.length;
  const value = Number(digits);
  if (!Number.isSafeInteger(value) || value > MAX_CARDINAL) return digits.length;
  return cardinal(value).split(' ').length;
}

/** The words of a text as spoken: a word with letters is one, a number the words it is read as, a lone mark none. */
export function spokenWords(text: string): number {
  let total = 0;
  for (const token of text.split(/\s+/u)) {
    if (!token) continue;
    const letters = /\p{L}/u.test(token) ? 1 : 0;
    total += letters + numbersIn(token).reduce((sum, digits) => sum + numberWords(digits), 0);
  }
  return total;
}

function splitKeeping(text: string, pattern: RegExp): string[] {
  return text
    .split(pattern)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * The longest start of `text` of at most `budget` words, cut at the end of a sentence. The sentence that does not fit
 * is cut at a clause; at a word only when it would otherwise leave more than half of the budget unread.
 */
function cutTo(text: string, budget: number): string {
  if (budget <= 0) return '';
  let out = '';
  let used = 0;
  for (const part of splitKeeping(text, SENTENCE_BREAK)) {
    const words = spokenWords(part);
    if (used + words > budget) {
      const left = budget - used;
      const cut = cutClause(part, left, used === 0 || left * 2 > budget);
      return [out, cut].filter(Boolean).join(' ');
    }
    out = out ? `${out} ${part}` : part;
    used += words;
  }
  return out;
}

function cutClause(text: string, budget: number, byWord: boolean): string {
  let out = '';
  let used = 0;
  for (const part of splitKeeping(text, CLAUSE_BREAK)) {
    const words = spokenWords(part);
    if (used + words > budget) {
      if (out) return sentence(out.replace(TRAILING_MARK, ''));
      return byWord ? cutWords(part, budget) : '';
    }
    out = out ? `${out} ${part}` : part;
    used += words;
  }
  return sentence(out.replace(TRAILING_MARK, ''));
}

function cutWords(text: string, budget: number): string {
  const kept: string[] = [];
  let used = 0;
  for (const word of text.split(/\s+/u)) {
    const words = spokenWords(word);
    if (used + words > budget) break;
    kept.push(word);
    used += words;
  }
  return sentence(kept.join(' ').replace(TRAILING_MARK, ''));
}

// ---- The reply ------------------------------------------------------------------------------------------------------

const HAS_LETTER = /\p{L}/u;
const HAS_WORD = /[\p{L}\p{N}]/u;

/** Text without a letter or a digit («**  **», «✓ ·») reads as nothing. */
const wordsOnly = (text: string) => (HAS_WORD.test(text) ? text : '');
const chipTitle = (title: string) =>
  wordsOnly(stripInlineMarkdown(title).replace(/^[\p{S}\p{P}\s]+/u, ''));

/**
 * The language of most words: a word in Arabic letters or in Franco (Egyptian in Latin letters, `detectScript`) is
 * Arabic, another word with letters English. «الـ meeting مع Sara» is Arabic though its Latin letters are more. A text
 * without words is Arabic, the app's language.
 */
function languageOf(text: string): SpokenLanguage {
  let arabic = 0;
  let english = 0;
  for (const word of text.split(/\s+/u)) {
    if (!HAS_LETTER.test(word)) continue;
    if (detectScript(word) === 'latn') english += 1;
    else arabic += 1;
  }
  return english > arabic ? 'en' : 'ar';
}

/** The text the voice reads for an agent reply (F3.3 Behavior 2). */
export function shapeSpokenReply(
  reply: SpokenReplyInput,
  options: SpokenShapingOptions = {},
): SpokenReply {
  const listLimit = Math.max(1, Math.floor(options.listLimit ?? SPOKEN_LIST_LIMIT));
  const maxSeconds = options.maxSeconds ?? SPOKEN_MAX_SECONDS;
  const { blocks, skipped } = parseBlocks(reply.text);

  const plain = blocks.map((block) =>
    block.kind === 'text'
      ? { kind: 'text' as const, text: wordsOnly(stripInlineMarkdown(block.text)) }
      : {
          kind: 'list' as const,
          items: block.items
            .map((item) =>
              item
                .split('\u0000')
                .map(stripInlineMarkdown)
                .filter((cell) => HAS_WORD.test(cell)),
            )
            .filter((cells) => cells.length > 0),
        },
  );
  const bodyText = plain
    .map((block) => (block.kind === 'text' ? block.text : block.items.flat().join(' ')))
    .join(' ');
  const chips = (reply.chips ?? []).map((chip) => chipTitle(chip.title)).filter(Boolean);
  const language = options.language ?? languageOf(`${chips.join(' ')} ${bodyText}`);
  const phrases = PHRASES[language];

  const folded = normalizeArabic(bodyText);
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const title of chips) {
    const key = normalizeArabic(title);
    if (seen.has(key) || folded.includes(key)) continue;
    seen.add(key);
    parts.push(sentence(title));
  }

  let omittedListItems = 0;
  for (const [index, block] of plain.entries()) {
    if (block.kind === 'text') {
      // «عندك تلات حاجات:» leads into its list; with nothing read after it, the colon ends a sentence.
      const next = plain[index + 1];
      const intro = next?.kind === 'list' && next.items.length > 0;
      if (block.text) parts.push(sentence(intro ? block.text : block.text.replace(/:$/u, '')));
      continue;
    }
    if (!block.items.length) continue;
    const read = block.items.slice(0, listLimit);
    const rest = block.items.length - read.length;
    omittedListItems += rest;
    const spoken = read
      .map((cells) => cells.join(phrases.cellJoin).replace(TRAILING_MARK, ''))
      .filter(Boolean)
      .join(phrases.itemJoin);
    parts.push(sentence(spoken));
    if (rest > 0) parts.push(phrases.more(rest));
  }

  let body = parts.join(' ');
  let detailsOnScreen = skipped;
  const budget = Number.isFinite(maxSeconds)
    ? Math.floor(Math.max(0, maxSeconds) * SPEAKING_RATE[language])
    : Number.POSITIVE_INFINITY;
  const tail = detailsOnScreen ? spokenWords(phrases.details) : 0;
  if (spokenWords(body) + tail > budget) {
    body = cutTo(body, budget - spokenWords(phrases.details)).replace(/:\s*$/u, '.');
    detailsOnScreen = true;
  }
  const text = detailsOnScreen ? [body, phrases.details].filter(Boolean).join(' ') : body;
  return {
    text,
    language,
    estimatedSeconds: spokenWords(text) / SPEAKING_RATE[language],
    omittedListItems,
    detailsOnScreen,
  };
}
