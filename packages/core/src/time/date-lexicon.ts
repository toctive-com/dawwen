// SPDX-License-Identifier: AGPL-3.0-only
// Finds the date words of a text with the Egyptian date lexicon (T2.4-07) and checks them against a `WhenSpec`: the
// lexicon half of the deterministic trigger 2 of 03-ai §5.4.3 (F2.4 Behavior 1 (b)). `extract.datetime` re-parses a
// phrase when `lexiconCoverageMisses(spec)` or `missedDateMentions(source_quote, raws)` is not empty.
// The words are data in `packages/i18n` (`DATE_LEXICON`, `EG_SPELLING_VARIANTS`): rule 2 of 02-architecture §1 keeps
// this code here and the words there, so a caller binds the two with `createDateScanner`.
import type { SpellingFold } from '../text/spelling-fold.js';
import { normalizeArabic } from '../text/normalize.js';
import { parseSpokenTime } from './spoken-time.js';
import type { PartOfDay, WhenPoint, WhenSpec, WhenWeekday } from './when-spec.js';

export type WhenQualifier = NonNullable<WhenPoint['qualifier']>;
export type HijriEvent = NonNullable<WhenPoint['hijri_event']>;
export type WhenFuzzy = NonNullable<WhenSpec['fuzzy']>;

/**
 * What a date word says about the spec. Where it can be written down in more than one way («الضهر» is `dhuhr` or
 * `noon`), the fact lists every way, and any of them accounts for it.
 */
export type DateFact =
  | {
      readonly field: 'anchor';
      readonly anchor: 'now' | 'today' | 'tomorrow' | 'day_after_tomorrow' | 'yesterday';
    }
  | { readonly field: 'weekday'; readonly weekday: WhenWeekday }
  | { readonly field: 'qualifier'; readonly qualifier: WhenQualifier }
  /** «الأسبوع», «أسبوعين»: the week anchor, an offset, a repeat or a part of the week. */
  | { readonly field: 'week' }
  /** «الشهر», «شهرين»: likewise for months. */
  | { readonly field: 'month' }
  | { readonly field: 'week_part'; readonly part: 'start' | 'end' }
  | { readonly field: 'month_part'; readonly part: 'start' | 'mid' | 'end' }
  | { readonly field: 'part_of_day'; readonly parts: readonly PartOfDay[] }
  | { readonly field: 'hijri_event'; readonly events: readonly HijriEvent[] }
  /** A month name or a written date. */
  | { readonly field: 'date' }
  /** A duration: «ساعتين», «نص ساعة». */
  | { readonly field: 'offset' }
  /** A clock time, read by `parseSpokenTime`. */
  | { readonly field: 'time' }
  | { readonly field: 'relation'; readonly relation: 'before' | 'by' | 'after' }
  | { readonly field: 'recurrence' }
  | { readonly field: 'fuzzy'; readonly fuzzy: WhenFuzzy };

/** One entry of the date lexicon. */
export interface DateLexiconEntry {
  /** Stable, for tests and reports. */
  readonly id: string;
  /** Egyptian Arabic forms, one word or several. Spellings of the same word fold (`eg-spelling-variants`). */
  readonly ar: readonly string[];
  /** English forms said inside Arabic speech («Sunday الجاية»). */
  readonly en: readonly string[];
  /** Franco (Arabizi) forms («bokra», «el sob7»). */
  readonly franco: readonly string[];
  readonly facts: readonly DateFact[];
  /**
   * A word that is a date word only next to another one: «الجاي», «قبل», «ده», «ساعة». Alone it is ordinary speech,
   * so it never makes a mention by itself.
   */
  readonly weak: boolean;
  /** The forms also take «بـ» and «لـ» straight on them, without «الـ»: «بأسبوع», «لبكرة». */
  readonly clitics: boolean;
  /** A duration unit: a number or «كمان» before it makes it a date word. */
  readonly unit: boolean;
}

/** One date word or phrase in the text. */
export interface DateToken {
  /** UTF-16 offsets into the text: `text.slice(start, end)`. */
  readonly start: number;
  readonly end: number;
  readonly text: string;
  /** The lexicon entry id, or `time` (a clock time), `written_date` («15/3») or `number`. */
  readonly source: string;
  readonly facts: readonly DateFact[];
  /** A word that is a date word only next to a strong one («الجاي», «قبل», a number). */
  readonly weak: boolean;
}

/** Date words next to each other: «الخميس الجاي الساعة 5». It holds at least one strong token. */
export interface DateMention {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly tokens: readonly DateToken[];
}

/** A date word and the facts of it that the spec leaves out. */
export interface CoverageMiss {
  readonly token: DateToken;
  readonly facts: readonly DateFact[];
}

export interface DateScanner {
  /** The date mentions of a text, left to right. */
  findDateMentions: (text: string) => DateMention[];
  /**
   * Trigger 2 (a): the date words of `spec.raw` (and of `range_end.raw`) that no populated field accounts for.
   * «قبل المغرب» with `part_of_day: null` gives one miss (F2.4 AC8). Self-reported confidence plays no part.
   */
  lexiconCoverageMisses: (spec: WhenSpec) => CoverageMiss[];
  /**
   * Trigger 2 (b): the mentions of an item's `source_quote` with a strong date word outside every `raw` of that item
   * (`when.raw`, `remind.at.raw`, their `range_end.raw`): a date the model missed. A `raw` is found in the quote by its
   * folded words, so a spelling difference between the two is not a miss.
   */
  missedDateMentions: (sourceQuote: string, raws: readonly string[]) => DateMention[];
  /** The folded words of a text or a lexicon form, as the scanner compares them. */
  keysOf: (text: string) => string[];
}

interface Word {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  /** `normalizeArabic` of the word. */
  readonly norm: string;
  /** The spelling-variant fold of `norm`. */
  readonly key: string;
  /** Punctuation or a line break before it: a mention never runs across one. */
  readonly breakBefore: boolean;
}

interface Phrase {
  readonly keys: readonly string[];
  readonly entry: DateLexiconEntry;
}

interface Match {
  /** Word span `[from, to)`. */
  readonly from: number;
  readonly to: number;
  readonly source: string;
  facts: readonly DateFact[];
  weak: boolean;
  readonly entry: DateLexiconEntry | null;
}

/**
 * Letters, digits and marks, joined by «'» (Franco «3'»), «:» and «.» («5:30», «a.m»), «/» («15/3») or «-» between
 * digits («15-3»). Other «-» split: «el-sob7» is «el sob7».
 */
const WORD = /[\p{L}\p{N}\p{M}]+(?:(?:['’:/.]|(?<=\p{N})-(?=\p{N}))[\p{L}\p{N}\p{M}]+)*/gu;
const BREAK = /[،,.;؛!?؟:\n()«»"]/u;
const WRITTEN_DATE = /^\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?$|^\d{1,2}\.\d{1,2}\.\d{2,4}$/u;
const NUMBER = /^\d{1,4}$/u;
const ARABIC = /\p{Script=Arabic}/u;
const DATE_FACT: readonly DateFact[] = [{ field: 'date' }];
const TIME_FACT: readonly DateFact[] = [{ field: 'time' }];
/** Entries before a unit that make it a duration: «كمان ساعة», «بعد ساعة», «قبلها بأسبوع». */
const DURATION_LEAD = new Set(['in_time', 'after', 'before', 'now']);
/** Words that may stand between two date words of one mention: «bokra 3al sob7», «الخميس على الساعة 5». */
const GLUE_WORDS = ['في', 'على', 'ع', 'fe', 'fi', 'f', '3ala', '3al', '3a', 'at', 'on', 'in'];

/** What `parseSpokenTime` drops when it splits words: spaces and the punctuation it removes. */
const squash = (text: string): string => text.replace(/[\s،,؛;!?؟()«»"]/gu, '');
const isNumber = (match: Match | undefined): boolean => match?.source === 'number';
const hasFact = (match: Match | undefined, field: DateFact['field']): boolean =>
  match?.facts.some((fact) => fact.field === field) ?? false;

/** Binds the lexicon and the spelling fold. Indexing happens once, here; scanning is pure. */
export function createDateScanner(
  lexicon: readonly DateLexiconEntry[],
  fold: SpellingFold,
): DateScanner {
  function wordsOf(text: string): Word[] {
    const words: Word[] = [];
    let previousEnd = 0;
    for (const match of text.matchAll(WORD)) {
      const start = match.index;
      const norm = normalizeArabic(match[0]);
      words.push({
        text: match[0],
        start,
        end: start + match[0].length,
        norm,
        key: fold.word(norm),
        breakBefore: words.length > 0 && BREAK.test(text.slice(previousEnd, start)),
      });
      previousEnd = start + match[0].length;
    }
    return words;
  }

  const keysOf = (text: string): string[] => wordsOf(text).map((word) => word.key);
  const glue = new Set(GLUE_WORDS.map((word) => fold.word(normalizeArabic(word))));

  // The phrases by their first folded word, longest first.
  const index = new Map<string, Phrase[]>();
  for (const entry of lexicon) {
    for (const form of [...entry.ar, ...entry.en, ...entry.franco]) {
      const keys = keysOf(form);
      const [first] = keys;
      if (first === undefined) continue;
      const list = index.get(first) ?? [];
      list.push({ keys, entry });
      index.set(first, list);
    }
  }
  for (const list of index.values()) list.sort((a, b) => b.keys.length - a.keys.length);

  /**
   * The ways the first word of a phrase can be read: as written, without «و»/«ف», with «بالـ», «فالـ», «كالـ», «للـ»
   * read as «الـ» («للخميس»), and without a bare «بـ»/«لـ» («بأسبوع», «لبكرة») for the entries that take one.
   */
  function readings(norm: string): { key: string; bare: boolean }[] {
    const out = [{ key: fold.word(norm), bare: false }];
    const stems = [norm];
    if (/^[وف]/u.test(norm) && norm.length > 3) {
      stems.push(norm.slice(1));
      out.push({ key: fold.word(norm.slice(1)), bare: false });
    }
    for (const stem of stems) {
      if (/^[بفك]ال/u.test(stem)) out.push({ key: fold.word(`ال${stem.slice(3)}`), bare: false });
      else if (stem.startsWith('لل'))
        out.push({ key: fold.word(`ال${stem.slice(2)}`), bare: false });
      else if (/^[بل]/u.test(stem) && stem.length > 3) {
        out.push({ key: fold.word(stem.slice(1)), bare: true });
      }
    }
    return out;
  }

  /** The longest lexicon phrase that starts at word `at`. */
  function lexiconAt(words: readonly Word[], at: number): Phrase | null {
    const word = words[at];
    if (!word) return null;
    let best: Phrase | null = null;
    for (const { key, bare } of readings(word.norm)) {
      for (const phrase of index.get(key) ?? []) {
        if (bare && !phrase.entry.clitics) continue;
        if (best && phrase.keys.length <= best.keys.length) continue;
        const rest = phrase.keys.every((part, offset) => {
          if (offset === 0) return true;
          const next = words[at + offset];
          return next !== undefined && !next.breakBefore && next.key === part;
        });
        if (rest) best = phrase;
      }
    }
    return best;
  }

  /** `right` continues the mention of `left`: next to it, or one glue word away, with no punctuation between. */
  function follows(
    left: Match | undefined,
    right: Match | undefined,
    words: readonly Word[],
  ): boolean {
    if (left === undefined || right === undefined || words[right.from]?.breakBefore) return false;
    if (right.from === left.to) return true;
    const between = words[left.to];
    return (
      right.from === left.to + 1 &&
      between !== undefined &&
      !between.breakBefore &&
      glue.has(between.key)
    );
  }

  /** Weak words that make a date together: «يوم 15», «3 ساعات», «كمان ساعة», «15 may», «الحد الجاي». */
  function promote(matches: Match[], words: readonly Word[]): void {
    for (let i = 0; i < matches.length; i += 1) {
      const match = matches[i];
      if (!match) continue;
      const before = follows(matches[i - 1], match, words) ? matches[i - 1] : undefined;
      const after = follows(match, matches[i + 1], words) ? matches[i + 1] : undefined;
      if (
        isNumber(match) &&
        (before?.source === 'day_word' || (hasFact(after, 'date') && after?.weak))
      ) {
        match.facts = DATE_FACT;
        match.weak = false;
      } else if (
        match.entry?.unit &&
        (isNumber(before) || DURATION_LEAD.has(before?.source ?? ''))
      ) {
        match.weak = false;
      } else if (match.weak && hasFact(match, 'date') && (isNumber(before) || isNumber(after))) {
        match.weak = false;
      } else if (
        match.weak &&
        hasFact(match, 'weekday') &&
        [before, after].some(
          (next) =>
            next !== undefined && (hasFact(next, 'qualifier') || next.source === 'day_word'),
        )
      ) {
        match.weak = false;
      }
    }
  }

  function matchesOf(words: readonly Word[]): Match[] {
    const times = new Map(timeSpans(words));
    const matches: Match[] = [];
    let at = 0;
    while (at < words.length) {
      const timeEnd = times.get(at);
      if (timeEnd !== undefined) {
        matches.push({
          from: at,
          to: timeEnd,
          source: 'time',
          facts: TIME_FACT,
          weak: false,
          entry: null,
        });
        at = timeEnd;
        continue;
      }
      const phrase = lexiconAt(words, at);
      if (phrase) {
        const { entry } = phrase;
        const to = at + phrase.keys.length;
        matches.push({
          from: at,
          to,
          source: entry.id,
          facts: entry.facts,
          weak: entry.weak,
          entry,
        });
        at = to;
        continue;
      }
      const key = words[at]?.key ?? '';
      if (WRITTEN_DATE.test(key)) {
        matches.push({
          from: at,
          to: at + 1,
          source: 'written_date',
          facts: DATE_FACT,
          weak: false,
          entry: null,
        });
      } else if (NUMBER.test(key)) {
        matches.push({
          from: at,
          to: at + 1,
          source: 'number',
          facts: [],
          weak: true,
          entry: null,
        });
      }
      at += 1;
    }
    promote(matches, words);
    return matches;
  }

  function findDateMentions(text: string): DateMention[] {
    const words = wordsOf(text);
    const mentions: DateMention[] = [];
    let group: Match[] = [];
    const close = () => {
      const kept = trimLeading(group, words);
      const first = words[kept[0]?.from ?? -1];
      const last = words[(kept.at(-1)?.to ?? 0) - 1];
      if (first && last && kept.some((match) => !match.weak)) {
        mentions.push({
          start: first.start,
          end: last.end,
          text: text.slice(first.start, last.end),
          tokens: kept.map((match) => tokenOf(match, words, text)),
        });
      }
      group = [];
    };
    for (const match of matchesOf(words)) {
      if (group.length > 0 && !follows(group.at(-1), match, words)) close();
      group.push(match);
    }
    close();
    return mentions;
  }

  function lexiconCoverageMisses(spec: WhenSpec): CoverageMiss[] {
    const end = spec.range_end;
    const raws = end && !spec.raw.includes(end.raw) ? [spec.raw, end.raw] : [spec.raw];
    const misses: CoverageMiss[] = [];
    for (const raw of raws) {
      for (const mention of findDateMentions(raw)) {
        const withTime = mention.tokens.some((token) => token.source === 'time');
        for (const token of mention.tokens) {
          const facts = token.facts.filter((fact) => !factCovered(fact, spec, withTime));
          if (facts.length > 0) misses.push({ token, facts });
        }
      }
    }
    return misses;
  }

  function missedDateMentions(sourceQuote: string, raws: readonly string[]): DateMention[] {
    const words = wordsOf(sourceQuote);
    const inside = new Set<number>();
    for (const raw of raws) {
      const keys = keysOf(raw);
      if (keys.length === 0) continue;
      for (let start = 0; start + keys.length <= words.length; start += 1) {
        if (!keys.every((key, offset) => words[start + offset]?.key === key)) continue;
        for (let offset = 0; offset < keys.length; offset += 1) {
          const word = words[start + offset];
          if (word) inside.add(word.start);
        }
      }
    }
    return findDateMentions(sourceQuote).filter((mention) =>
      mention.tokens.some(
        (token) =>
          !token.weak &&
          words.some(
            (word) =>
              word.start >= token.start && word.start < token.end && !inside.has(word.start),
          ),
      ),
    );
  }

  return { findDateMentions, lexiconCoverageMisses, missedDateMentions, keysOf };
}

/** How many words the spoken-time parser reads at a time, and the overlap that keeps a time from being cut in two. */
const TIME_WINDOW = 48;
const TIME_MARGIN = 12;

/**
 * The word spans `[from, to)` of the clock times, left to right, by the spoken-time parser (T2.4-04). The parser reads
 * a window of `TIME_WINDOW` words, not the rest of the text, so a long transcript costs linear time: its evidence for
 * an hour is local (a marker before it, minutes or a part of the day after it), except «nothing else in raw», which
 * holds only when the window is the whole text. A time found near the end of a window is read again from its start,
 * so minutes after a cut are not lost; a window with no time moves on, keeping `TIME_MARGIN` words.
 */
function timeSpans(words: readonly Word[]): [number, number][] {
  const spans: [number, number][] = [];
  let from = 0;
  while (from < words.length) {
    const to = Math.min(words.length, from + TIME_WINDOW);
    const rest = words.slice(from, to).map((word) => word.norm);
    // A leading «-» keeps the rest from counting as «nothing else in raw», which makes a lone number a time.
    const whole = from === 0 && to === words.length;
    const time = parseSpokenTime((whole ? rest : ['-', ...rest]).join(' '));
    if (!time) {
      if (to === words.length) break;
      from = to - TIME_MARGIN;
      continue;
    }
    const target = squash(time.text);
    let found: [number, number] | null = null;
    for (let start = from; start < to && !found; start += 1) {
      let joined = '';
      for (let end = start; end < words.length; end += 1) {
        joined += squash(words[end]?.norm ?? '');
        // A word may carry more than the time: «5pm» for the «at 5» of the parser, which reads «pm» as a qualifier.
        if (joined === target || (target !== '' && joined.startsWith(target))) {
          found = [start, end + 1];
          break;
        }
        if (!target.startsWith(joined)) break;
      }
    }
    if (!found) break;
    if (to < words.length && found[1] > to - TIME_MARGIN && found[0] > from) {
      from = found[0];
      continue;
    }
    spans.push(found);
    from = found[1];
  }
  return spans;
}

/** Arabic puts «ده», «الجاي», «اللي فات» after the word they qualify: one at the start of a mention qualifies nothing. */
function trimLeading(group: readonly Match[], words: readonly Word[]): readonly Match[] {
  let first = 0;
  for (; first < group.length; first += 1) {
    const match = group[first];
    const arabic = ARABIC.test(words[match?.from ?? -1]?.text ?? '');
    if (!(match?.weak && hasFact(match, 'qualifier') && arabic)) break;
  }
  return group.slice(first);
}

function tokenOf(match: Match, words: readonly Word[], text: string): DateToken {
  const start = words[match.from]?.start ?? 0;
  const end = words[match.to - 1]?.end ?? start;
  return {
    start,
    end,
    text: text.slice(start, end),
    source: match.source,
    facts: match.facts,
    weak: match.weak,
  };
}

const offsetMinutes = (point: WhenPoint): number => {
  const { minutes = 0, hours = 0, days = 0, weeks = 0, months = 0 } = point.offset ?? {};
  return minutes + hours * 60 + days * 1440 + weeks * 10_080 + months * 43_200;
};
const hasOffset = (point: WhenPoint): boolean =>
  point.offset !== null && Object.values(point.offset).some((amount) => amount !== 0);

/**
 * Whether a populated field of the spec accounts for the fact. Liberal where Egyptian speech allows two readings
 * («الخميس ده» is `this` or `plain`; «الساعة 8 الصبح» puts «الصبح» in `time` or in `part_of_day`), strict where the
 * reading changes the date («الجاي» must be `next`, «قبل» must be `before` or a negative offset). `withTime`: the fact
 * comes from a mention that has a clock time, so a part of the day may be its qualifier.
 */
export function factCovered(fact: DateFact, spec: WhenSpec, withTime = false): boolean {
  const points: WhenPoint[] = spec.range_end ? [spec, spec.range_end] : [spec];
  const any = (test: (point: WhenPoint) => boolean) => points.some(test);
  const { recurrence } = spec;
  switch (fact.field) {
    case 'anchor':
      return fact.anchor === 'now'
        ? any((point) => point.anchor === 'now' || hasOffset(point))
        : any((point) => point.anchor === fact.anchor);
    case 'weekday':
      return (
        any((point) => point.weekday === fact.weekday) ||
        (recurrence?.byday.includes(fact.weekday) ?? false)
      );
    case 'qualifier':
      return any((point) =>
        fact.qualifier === 'this'
          ? point.qualifier === 'this' || point.qualifier === 'plain'
          : point.qualifier === fact.qualifier,
      );
    case 'week':
      return (
        recurrence !== null ||
        any((point) => point.anchor === 'week' || point.week_part !== null || hasOffset(point))
      );
    case 'month':
      return (
        recurrence !== null ||
        any(
          (point) =>
            point.anchor === 'month' ||
            point.month_part !== null ||
            point.date !== null ||
            hasOffset(point),
        )
      );
    case 'week_part':
      return any((point) => point.week_part === fact.part);
    case 'month_part':
      return (
        any((point) => point.month_part === fact.part) ||
        recurrence?.month_part === fact.part ||
        (fact.part === 'start' && recurrence?.bymonthday === 1) ||
        (fact.part === 'end' && recurrence?.bymonthday === -1)
      );
    case 'part_of_day':
      return any(
        (point) =>
          (point.part_of_day !== null && fact.parts.includes(point.part_of_day)) ||
          (withTime && point.time !== null),
      );
    case 'hijri_event':
      return any((point) => point.hijri_event !== null && fact.events.includes(point.hijri_event));
    case 'date':
      return any((point) => point.date !== null || point.anchor === 'date');
    case 'offset':
      return recurrence !== null || any(hasOffset);
    case 'time':
      return any((point) => point.time !== null || point.part_of_day !== null);
    case 'relation':
      switch (fact.relation) {
        case 'before':
          return spec.relation === 'before' || any((point) => offsetMinutes(point) < 0);
        case 'after':
          return (
            spec.relation === 'after' ||
            any((point) => offsetMinutes(point) > 0 || point.anchor === 'now')
          );
        case 'by':
          return spec.relation === 'by' || spec.relation === 'range';
      }
      return false;
    case 'recurrence':
      return recurrence !== null;
    case 'fuzzy':
      return spec.fuzzy === fact.fuzzy;
  }
}
