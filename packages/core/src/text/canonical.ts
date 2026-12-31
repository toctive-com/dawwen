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

/** Inside a run of digits these go (step 4). Newlines stay, so two list lines do not become one number. */
const DIGIT_RUN = /\d(?:[ \t\u00A0\u202F.\-/()_]*\d)*/g;
const DIGIT_SEPARATORS = /[^\d]/g;
/**
 * A calendar date keeps its separators: "12/5/2026" is no seven-digit number. A phone number split by one separator
 * kind does not take this shape (its middle group has more than two digits).
 */
const DATE_SHAPE = /^\d{1,2}([/.-])\d{1,2}\1\d{2,4}$/;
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

/** Step 6: the rewrites of obfuscated URLs and emails, in order. Each output is a fixed point of every rule. */
const DEOBFUSCATIONS: readonly (readonly [RegExp, (match: RegExpExecArray) => string])[] = [
  [/(?<![A-Za-z])h(?:xx|\*\*)p(s?)(?=\s*(?::|\[:\]))/gi, ([, s = '']) => `http${s.toLowerCase()}`],
  [/\[:\]/g, () => ':'],
  [/\s*(?:\[\.\]|\(\.\)|\{\.\}|\[dot\]|\(dot\)|\{dot\})\s*/gi, () => '.'],
  [/(?<=[A-Za-z0-9])\s+(?:dot|دوت|نقطة|نقطه)\s+(?=[A-Za-z0-9])/giu, () => '.'],
  [/(?<=(?<![A-Za-z0-9])www)\s*\.\s*(?=[A-Za-z0-9])/gi, () => '.'],
  // "example . com": a space before the dot, so the end of a sentence ("…home. Me too") is no domain.
  [new RegExp(`(?<=[A-Za-z0-9])\\s+\\.\\s*(?=${TLD})`, 'g'), () => '.'],
  [/\s*(?:\[at\]|\(at\)|\{at\})\s*/gi, () => '@'],
  [
    new RegExp(
      `(?<=[A-Za-z0-9._%+-])\\s+(?:at|آت|ات)\\s+(?=[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)*\\.${TLD})`,
      'giu',
    ),
    () => '@',
  ],
  [/(?<=[A-Za-z0-9._%+-])(?:\s+@\s*|@\s+)(?=[A-Za-z0-9-]+\.)/g, () => '@'],
];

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

/** Applies sorted, non-overlapping edits. An edit that starts or ends inside a unit takes the whole unit. */
function applyEdits(units: readonly Unit[], edits: readonly Edit[]): Unit[] {
  if (edits.length === 0) return [...units];
  const out: Unit[] = [];
  let index = 0;
  let offset = 0; // canonical offset where `units[index]` starts
  for (const edit of edits) {
    while (index < units.length && offset + (units[index]?.text.length ?? 0) <= edit.from) {
      const unit = units[index++] as Unit;
      out.push(unit);
      offset += unit.text.length;
    }
    const first = index;
    const firstOffset = offset;
    while (index < units.length && (offset < edit.to || index === first)) {
      offset += (units[index++] as Unit).text.length;
    }
    const covered = units.slice(first, index);
    const head = covered[0];
    const tail = covered.at(-1);
    if (head === undefined || tail === undefined) continue;
    const joined = join(covered);
    const text =
      joined.slice(0, edit.from - firstOffset) + edit.text + joined.slice(edit.to - firstOffset);
    if (text) out.push({ text, start: head.start, end: tail.end });
  }
  out.push(...units.slice(index));
  return out;
}

function editsOf(
  text: string,
  pattern: RegExp,
  replace: (match: RegExpExecArray) => string | null,
): Edit[] {
  const edits: Edit[] = [];
  pattern.lastIndex = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match[0] === '') {
      pattern.lastIndex++;
      continue;
    }
    const replacement = replace(match);
    if (replacement !== null && replacement !== match[0]) {
      edits.push({ from: match.index, to: match.index + match[0].length, text: replacement });
    }
  }
  return edits;
}

const rewrite = (
  units: readonly Unit[],
  pattern: RegExp,
  replace: (match: RegExpExecArray) => string | null,
) => applyEdits(units, editsOf(join(units), pattern, replace));

/** Steps 1–3 work unit by unit: one base character and its combining marks. */
function unitsOf(text: string): Unit[] {
  const units: Unit[] = [];
  for (const { 0: cluster, index } of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    const canon = cluster
      .normalize('NFKC')
      .replace(INVISIBLE, '')
      .replace(EASTERN_DIGITS, (digit) => String((digit.charCodeAt(0) - 0x0660) % 0x90));
    if (canon) units.push({ text: canon, start: index, end: index + cluster.length });
  }
  return units;
}

/** Step 2, second half: tatweel and tashkeel go inside tokens that hold Latin letters, digits or "@". */
function stripMarksInIdentifiers(units: readonly Unit[]): Unit[] {
  return rewrite(units, /\S+/g, ([token]) =>
    IDENTIFIER_LIKE.test(token) ? token.replace(ARABIC_MARKS, '') : null,
  );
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
  const collapsed = rewrite(units, DIGIT_RUN, ([run]) =>
    DATE_SHAPE.test(run) ? null : run.replace(DIGIT_SEPARATORS, ''),
  );
  return rewrite(collapsed, COUNTRY_CODE, () => '0');
}

function deobfuscate(units: readonly Unit[]): Unit[] {
  let out = [...units];
  for (const [pattern, replace] of DEOBFUSCATIONS) out = rewrite(out, pattern, replace);
  return out;
}

/**
 * `canonicalizeForChecks(text) → { canon, map }` (03-ai §7.3 rule 7), the only input of the text safety checks:
 * 1. NFKC (Arabic presentation forms and fullwidth digits fold);
 * 2. zero-width and bidi controls, soft hyphen, U+061C and variation selectors removed; tatweel and tashkeel removed
 *    inside tokens that look like URLs or identifiers;
 * 3. Arabic-Indic and Persian digits → 0–9;
 * 4. separators inside a digit run removed (a calendar date such as "12/5/2026" keeps them), then "+20"/"0020" before
 *    a national number → "0";
 * 5. runs of six or more spelled-out digits (Egyptian, MSA, English, Franco) → digits;
 * 6. obfuscated URLs and emails rewritten: `hxxp`, `h**p`, `[.]`, `(dot)`, ` dot `, «دوت», «نقطة», `[at]`, ` at `,
 *    «آت» in email shape, spaces around the dots of `www` and known-TLD shapes.
 * Limits: it does not understand paraphrase, and NFKC runs per character cluster, not over the whole text.
 */
export function canonicalizeForChecks(text: string): Canonical {
  let units = unitsOf(text);
  units = stripMarksInIdentifiers(units);
  units = spelledDigits(units);
  units = collapseDigits(units);
  units = deobfuscate(units);
  // A de-obfuscated URL can join digit runs ("010 [.] 1234"): collapse once more so the result is a fixed point.
  units = collapseDigits(units);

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
