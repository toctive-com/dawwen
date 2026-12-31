// SPDX-License-Identifier: AGPL-3.0-only
// The canonical form for every text safety check (03-ai §7.3 rule 7). The output validators of `extract.items` and of
// the generative tasks, arg derivation (§7.3 rule 2) and the PII redactor (§7.4) match on this form *and* on the
// original text, because a regex over ASCII bytes misses "٠١٠١٢٣٤٥٦٧٨", "0 1 0 1 2 3…", digits split by zero-width
// characters, a spelled-out number or "example dot com". Pure, no I/O, idempotent. The map leads each canonical
// offset back to the original text, so a highlight or a redaction replaces the original (obfuscated) span.

/** One piece of the canonical text and the span of the original text it came from. */
interface Unit {
  text: string;
  start: number;
  end: number;
}

/** A change of the canonical text under construction: `[from, to)` of the joined units becomes `text`. */
interface Edit {
  from: number;
  to: number;
  text: string;
}

/**
 * Canonical offset → original offsets. `starts[i]` is where the original of canonical character `i` starts and
 * `ends[i]` where it ends; both have one more entry, `canon.length`, for an empty span at the end.
 */
export interface CanonMap {
  readonly starts: readonly number[];
  readonly ends: readonly number[];
}

export interface Canonical {
  canon: string;
  map: CanonMap;
}

/** Zero-width and bidi controls, soft hyphen, the Arabic letter mark and variation selectors (step 2). */
const INVISIBLE =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u00AD\u061C]|[\uFE00-\uFE0F]|[\u{E0100}-\u{E01EF}]/gu;
/** Tatweel and tashkeel: stripped only inside a token that looks like a URL or an identifier (step 2). */
const ARABIC_MARKS = /\u0640|[\u064B-\u065F]|\u0670/g;
const IDENTIFIER_LIKE = /[A-Za-z0-9@]/;
/** Arabic-Indic and Persian digits; NFKC keeps them (step 3). */
const EASTERN_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g;
/** Combining marks on a digit ("0\u0301") hide nothing and go (step 3). */
const MARKS = /\p{M}/gu;

/**
 * What may stand between two digits of one run (step 4): spaces (not newlines, so two list lines stay two), dots,
 * commas, slashes, brackets, underscores, every dash and minus, and emoji or other pictographs ("0😀1😀0…").
 */
const DIGIT_RUN =
  /\d(?:(?:[ \t\u00A0\u202F.,\-/()_\u2010-\u2015\u2212]|\p{Extended_Pictographic}|\p{So}|[\u{1F3FB}-\u{1F3FF}])*\d)*/gu;
const NOT_DIGIT = /\D/g;
/**
 * A calendar date keeps its separators: "12/5/2026" and "12 / 5 / 2026" are no seven-digit number. Day and month must
 * be a real day (≤ 31) and month (≤ 12), in either order, so "23/45/6789" is no date. A phone number split by one
 * separator kind does not take this shape (its middle group has more than two digits).
 */
const DATE_SHAPE = /^(\d{1,2}) *([/.\-\u2010-\u2015\u2212]) *(\d{1,2}) *\2 *\d{2,4}$/u;
const isDate = (run: string): boolean => {
  const match = DATE_SHAPE.exec(run);
  if (!match) return false;
  const [a, b] = [Number(match[1]), Number(match[3])];
  return a >= 1 && b >= 1 && ((a <= 31 && b <= 12) || (a <= 12 && b <= 31));
};
/** The Egyptian country code before a national number: "+20 10…", "0020 10…" → "010…". */
const COUNTRY_CODE = /(?:\+|(?<![\d])00)20(?=\d{9,10}(?!\d))/g;

/** Step 5: the digit words, folded (see `foldWord`). */
const DIGIT_WORDS: Readonly<Record<string, string>> = Object.fromEntries(
  (
    [
      ['0', 'صفر', 'zero', 'sefr', 'sifr'],
      ['1', 'واحد', 'one', 'wahed', 'wa7ed'],
      ['2', 'اتنين', 'اثنين', 'two', 'etneen', 'itneen', 'etnen', 'etnein'],
      ['3', 'تلاته', 'ثلاثه', 'three', 'talata', 'tlata', 'talatah'],
      ['4', 'اربعه', 'four', 'arba3a', 'arb3a', 'arba3'],
      ['5', 'خمسه', 'five', 'khamsa', '5amsa'],
      ['6', 'سته', 'six', 'setta', 'sitta', 'seta'],
      ['7', 'سبعه', 'seven', 'sab3a', 'saba3a'],
      ['8', 'تمانيه', 'ثمانيه', 'eight', 'tamanya', 'tmanya', 'tamanyah'],
      ['9', 'تسعه', 'nine', 'tes3a', 'tis3a'],
    ] as const
  ).flatMap(([digit, ...words]) => words.map((word) => [word, digit])),
);
/** A spelled-out run becomes digits from this many words on (step 5). */
const MIN_SPELLED_RUN = 6;
const WORD = /[\p{L}\p{N}]+/gu;
/** What may stand between two digit words of one run: separators, or the conjunction «و» on its own. */
const WORD_GAP = /^(?:[\s,،.\-/_()]|و(?=[\s,،]|$))*$/u;

/** Known top-level domains: a bare domain with one of them is a URL (step 6, and `findUnsafeSpans`). */
export const KNOWN_TLDS = ['com', 'net', 'org', 'eg', 'co', 'io', 'me'] as const;
const TLD = `(?:${KNOWN_TLDS.join('|')})(?![A-Za-z0-9])`;

interface Rule {
  pattern: RegExp;
  replace: (match: RegExpExecArray) => string;
  /**
   * The match also takes the whitespace around it. Done in code, not with `\s*` in the pattern, which would rescan a
   * long run of spaces from every position (quadratic on adversarial input).
   */
  trim?: boolean;
}

/**
 * Step 6: the rewrites of obfuscated URLs and emails, in order. A nested form ("evil([.])com") is undone one layer per
 * pass; `canonicalizeForChecks` repeats the passes until nothing changes. Every `\s+` is anchored by a lookbehind on a
 * non-space character, so a long run of spaces is scanned once.
 */
const DEOBFUSCATIONS: readonly Rule[] = [
  {
    pattern: /(?<![A-Za-z])h(?:xx|\*\*)p(s?)(?=[ \t]{0,3}(?::|\[:\]))/gi,
    replace: ([, s = '']) => `http${s.toLowerCase()}`,
  },
  { pattern: /\[:\]/g, replace: () => ':' },
  { pattern: /\[\.\]|\(\.\)|\{\.\}|\[dot\]|\(dot\)|\{dot\}/gi, replace: () => '.', trim: true },
  {
    pattern: /(?<=[A-Za-z0-9])\s+(?:dot|دوت|نقطة|نقطه)\s+(?=[A-Za-z0-9])/giu,
    replace: () => '.',
  },
  { pattern: /(?<=(?<![A-Za-z0-9])www)(?:\s+\.\s*|\.\s+)(?=[A-Za-z0-9])/gi, replace: () => '.' },
  // "example . com": a space before the dot, so the end of a sentence ("…home. Me too") is no domain.
  { pattern: new RegExp(`(?<=[A-Za-z0-9])\\s+\\.\\s*(?=${TLD})`, 'g'), replace: () => '.' },
  { pattern: /\[at\]|\(at\)|\{at\}/gi, replace: () => '@', trim: true },
  {
    pattern: new RegExp(
      `(?<=[A-Za-z0-9._%+-])\\s+(?:at|آت|ات)\\s+(?=[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)*\\.${TLD})`,
      'giu',
    ),
    replace: () => '@',
  },
  {
    pattern: /(?<=[A-Za-z0-9._%+-])(?:\s+@\s*|@\s+)(?=[A-Za-z0-9-]+\.)/g,
    replace: () => '@',
  },
];
/** The passes of steps 4 and 6 repeat until the text stops changing; a nesting this deep is no realistic input. */
const MAX_PASSES = 16;

/** Folds a word for the digit-word table: lower case, no marks, أ إ آ → ا, ة → ه, ى → ي, «و» before a word dropped. */
function foldWord(word: string): string | undefined {
  const folded = word
    .toLowerCase()
    .replace(ARABIC_MARKS, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
  return DIGIT_WORDS[folded] ?? (folded.startsWith('و') ? DIGIT_WORDS[folded.slice(1)] : undefined);
}

const join = (units: readonly Unit[]) => units.map(({ text }) => text).join('');

/**
 * Applies sorted, non-overlapping edits of the joined text. Each edit widens to whole units, and edits that then share
 * a unit are applied together, so the map stays exact whatever the units hold.
 */
function applyEdits(units: readonly Unit[], edits: readonly Edit[]): Unit[] {
  if (edits.length === 0) return [...units];
  const text = join(units);
  const bounds: number[] = [0]; // bounds[i]: joined offset where units[i] starts; bounds[units.length] = text.length
  for (const unit of units) bounds.push((bounds.at(-1) ?? 0) + unit.text.length);
  /** The index of the unit that holds offset `at` (the last unit starting at or before it). */
  const unitAt = (at: number) => {
    let low = 0;
    let high = units.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((bounds[mid] ?? 0) <= at) low = mid;
      else high = mid - 1;
    }
    return low;
  };

  const out: Unit[] = [];
  let next = 0; // the first unit not yet emitted
  let group: { first: number; last: number; edits: Edit[] } | null = null;
  const flush = () => {
    if (!group) return;
    let replaced = '';
    let at = bounds[group.first] ?? 0;
    for (const edit of group.edits) {
      replaced += text.slice(at, edit.from) + edit.text;
      at = edit.to;
    }
    replaced += text.slice(at, bounds[group.last + 1] ?? text.length);
    const head = units[group.first];
    const tail = units[group.last];
    if (replaced && head && tail) out.push({ text: replaced, start: head.start, end: tail.end });
    next = group.last + 1;
    group = null;
  };
  for (const edit of edits) {
    const first = unitAt(edit.from);
    const last = edit.to > edit.from ? unitAt(edit.to - 1) : first;
    if (group && first <= group.last) {
      group.last = Math.max(group.last, last);
      group.edits.push(edit);
      continue;
    }
    flush();
    for (let index = next; index < first; index++) out.push(units[index] as Unit);
    group = { first, last, edits: [edit] };
  }
  flush();
  for (let index = next; index < units.length; index++) out.push(units[index] as Unit);
  return out;
}

function editsOf(text: string, rule: Rule): Edit[] {
  const { pattern, replace, trim } = rule;
  const edits: Edit[] = [];
  let floor = 0; // edits never overlap: a trimmed edit does not reach back over the previous one
  pattern.lastIndex = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match[0] === '') {
      pattern.lastIndex++;
      continue;
    }
    let from = match.index;
    let to = from + match[0].length;
    if (trim) {
      while (from > floor && /\s/.test(text[from - 1] ?? '')) from--;
      while (to < text.length && /\s/.test(text[to] ?? '')) to++;
      pattern.lastIndex = to;
    }
    const replacement = replace(match);
    if (replacement !== text.slice(from, to)) edits.push({ from, to, text: replacement });
    floor = to;
  }
  return edits;
}

const rewrite = (units: readonly Unit[], rule: Rule) =>
  applyEdits(units, editsOf(join(units), rule));

/** Steps 1–3 work unit by unit: one base character and its combining marks. */
function unitsOf(text: string): Unit[] {
  const units: Unit[] = [];
  for (const { 0: cluster, index } of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    let canon = cluster
      .normalize('NFKC')
      .replace(INVISIBLE, '')
      .replace(EASTERN_DIGITS, (digit) => String((digit.charCodeAt(0) - 0x0660) % 0x90));
    if (/^\d/.test(canon)) canon = canon.replace(MARKS, '');
    if (canon) units.push({ text: canon, start: index, end: index + cluster.length });
  }
  return units;
}

/** Step 2, second half: tatweel and tashkeel go inside tokens that hold Latin letters, digits or "@". */
function stripMarksInIdentifiers(units: readonly Unit[]): Unit[] {
  return rewrite(units, {
    pattern: /\S+/g,
    replace: ([token]) => (IDENTIFIER_LIKE.test(token) ? token.replace(ARABIC_MARKS, '') : token),
  });
}

/** Step 5: a run of six or more digit words becomes their digits. */
function spelledDigits(units: readonly Unit[]): Unit[] {
  const text = join(units);
  const edits: Edit[] = [];
  let run: { from: number; to: number; digits: string } | null = null;
  const close = () => {
    if (run && run.digits.length >= MIN_SPELLED_RUN) {
      edits.push({ from: run.from, to: run.to, text: run.digits });
    }
    run = null;
  };
  for (const { 0: word, index } of text.matchAll(WORD)) {
    const digit = foldWord(word);
    if (digit === undefined) {
      if (word !== 'و') close();
      continue;
    }
    if (run && WORD_GAP.test(text.slice(run.to, index))) {
      run.to = index + word.length;
      run.digits += digit;
    } else {
      close();
      run = { from: index, to: index + word.length, digits: digit };
    }
  }
  close();
  return applyEdits(units, edits);
}

/** Step 4: separators inside a digit run go, dates aside; then "+20"/"0020" before a national number becomes "0". */
function collapseDigits(units: readonly Unit[]): Unit[] {
  const collapsed = rewrite(units, {
    pattern: DIGIT_RUN,
    replace: ([run]) => (isDate(run) ? run : run.replace(NOT_DIGIT, '')),
  });
  return rewrite(collapsed, { pattern: COUNTRY_CODE, replace: () => '0' });
}

const deobfuscate = (units: readonly Unit[]) => DEOBFUSCATIONS.reduce(rewrite, [...units]);

/**
 * `canonicalizeForChecks(text) → { canon, map }` (03-ai §7.3 rule 7), the only input of the text safety checks:
 * 1. NFKC (Arabic presentation forms and fullwidth digits fold);
 * 2. zero-width and bidi controls, soft hyphen, U+061C and variation selectors removed; tatweel and tashkeel removed
 *    inside tokens that look like URLs or identifiers;
 * 3. Arabic-Indic and Persian digits → 0–9, combining marks on digits removed;
 * 4. separators inside a digit run removed (spaces, dots, commas, slashes, brackets, underscores, every dash, emoji; a
 *    real calendar date such as "12/5/2026" keeps them), then "+20"/"0020" before a national number → "0";
 * 5. runs of six or more spelled-out digits (Egyptian, MSA, English, Franco) → digits;
 * 6. obfuscated URLs and emails rewritten: `hxxp`, `h**p`, `[.]`, `(dot)`, ` dot `, «دوت», «نقطة», `[at]`, ` at `,
 *    «آت» in email shape, spaces around the dots of `www` and known-TLD shapes.
 * Steps 4 and 6 repeat until the text stops changing, so nested forms ("evil([.])com") unfold and the result is a fixed
 * point. Limits: it does not understand paraphrase, and NFKC runs per character cluster, not over the whole text.
 */
export function canonicalizeForChecks(text: string): Canonical {
  let units = unitsOf(text);
  units = stripMarksInIdentifiers(units);
  units = spelledDigits(units);
  for (let pass = 0, before = ''; pass < MAX_PASSES; pass++) {
    units = deobfuscate(collapseDigits(units));
    const after = join(units);
    if (after === before) break;
    before = after;
  }

  const starts: number[] = [];
  const ends: number[] = [];
  for (const unit of units) {
    for (let index = 0; index < unit.text.length; index++) {
      starts.push(unit.start);
      ends.push(unit.end);
    }
  }
  starts.push(text.length);
  ends.push(text.length);
  return { canon: join(units), map: { starts, ends } };
}

/** The span of the original text that canonical `[start, end)` came from. */
export function toOriginalRange(map: CanonMap, start: number, end: number): [number, number] {
  if (end <= start) {
    const at = map.starts[start] ?? map.starts.at(-1) ?? 0;
    return [at, at];
  }
  return [map.starts[start] ?? 0, map.ends[end - 1] ?? map.ends.at(-1) ?? 0];
}
