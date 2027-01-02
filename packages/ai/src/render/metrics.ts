// SPDX-License-Identifier: AGPL-3.0-only
// Numbers in generated text (E6 F6.1 "Numbers", F6.4, E7 F7.x, E8 F8.5; T6.1-08). A model never writes a number: it
// writes `{{metric_key}}` and code puts in the value of that key from the input's `metrics`, formatted for the reader
// (language, digits per D-062, Arabic counted-noun agreement). `checkMetricText` is the post-check every E6/E7/E8
// generative output runs before it is shown: a placeholder whose key is not in `metrics`, a malformed one, or any free
// digit (any script: Latin, Arabic-Indic, Persian, full-width, superscript …) outside a placeholder rejects the text →
// repair retry, then the next model, then the caller's template. The one exception is a quoted item title that the
// model was given («عرض أسعار 2027»), because titles are the owner's words, not the model's numbers.
//
// Both functions read the text in one pass from left to right with bounded look-ahead, so no input can make them slow
// (no regular expression runs over the whole text; the ones used test one character or one bounded key).
import { normalizeArabic } from '@dawwen/core';
import { createFormat, intlTag, isolate, type Locale, type Numerals } from '@dawwen/i18n';
import { z } from 'zod';

/** The longest key between the braces, spaces excluded. */
export const METRIC_KEY_MAX = 64;

const KEY = /^[a-z][a-z0-9_.]*$/;
/** Spaces a model may put inside the braces: `{{ done_count }}`. */
const PAD = 8;
/** A decimal digit of any script (`toWesternDigits` in core reads the same class). */
const DIGIT = /^\p{Nd}$/u;
/** Marks some engines add around a percent sign; the value is isolated instead. */
const MARKS = /[\u200e\u200f\u061c]/g;
/** Opening quote → closing quote. The ASCII quote closes itself. */
const QUOTES: Readonly<Record<string, string>> = { '«': '»', '“': '”', '"': '"' };

/** A noun counted by a metric, in the forms each language needs. */
export const metricNounSchema = z.object({
  ar: z.object({
    /** After 1 («مهمة واحدة») and from 11 («١١ مهمة»). */
    singular: z.string().min(1),
    /** «مهمتين»: the dual replaces the number 2. */
    dual: z.string().min(1),
    /** After 3–10 («٣ مهام»). */
    plural: z.string().min(1),
    /** «واحدة» or «واحد» after the singular. */
    feminine: z.boolean(),
  }),
  en: z.object({ one: z.string().min(1), other: z.string().min(1) }),
});

export type MetricNoun = z.infer<typeof metricNounSchema>;

/**
 * One value a placeholder may stand for. A bare number is `number`. `percent` is in points (25 → 25 %), `duration`
 * in minutes («ساعة ونص»), `money` in Egyptian pounds, `count` a whole number with the noun it counts.
 */
export const metricSchema = z.union([
  z.number(),
  z.object({
    kind: z.literal('number'),
    value: z.number(),
    fractionDigits: z.number().int().min(0).max(3).optional(),
  }),
  z.object({ kind: z.literal('percent'), value: z.number() }),
  z.object({ kind: z.literal('duration'), minutes: z.number() }),
  z.object({ kind: z.literal('money'), value: z.number() }),
  z.object({ kind: z.literal('count'), value: z.number().int(), noun: metricNounSchema }),
]);

export type Metric = z.infer<typeof metricSchema>;

/** The flat map of keyed values a generative task gets as input (`WeekPack.metrics`, `MonthPack.metrics` …). */
export const metricsSchema = z.record(z.string().max(METRIC_KEY_MAX).regex(KEY), metricSchema);

export type Metrics = Readonly<Record<string, Metric>>;

export type MetricIssue =
  /** `{{key}}` with a key that `metrics` does not have. */
  | { kind: 'unknown_placeholder'; key: string; at: number }
  /** `{{` without a closing `}}` close by, a key that is not `[a-z][a-z0-9_.]*`, or a `}}` with no opening. */
  | { kind: 'malformed_placeholder'; at: number }
  /** A digit outside every placeholder and every quoted title. */
  | { kind: 'free_digit'; char: string; at: number }
  /** The key is known but its value cannot be written (not finite, a negative duration …). */
  | { kind: 'invalid_metric'; key: string; at: number };

export interface CheckOptions {
  /**
   * The item titles the model was given. A quoted span («…», “…” or "…") whose text is one of them may hold digits.
   * Compared after `normalizeArabic`, so spelling variants and Arabic-Indic digits of the same title match.
   */
  titles?: readonly string[];
}

export interface RenderOptions extends CheckOptions {
  locale: Locale;
  /** Default: Western digits (D-062). */
  numerals?: Numerals;
  /** Wrap each value in a bidi isolate so Latin digits keep their order inside Arabic. Default true. */
  isolate?: boolean;
}

export type MetricCheck =
  { ok: true; keys: readonly string[] } | { ok: false; issues: readonly MetricIssue[] };

export type MetricRender =
  | { ok: true; text: string; keys: readonly string[] }
  | { ok: false; issues: readonly MetricIssue[] };

type Segment = { text: string } | { key: string; at: number };

interface Scan {
  segments: Segment[];
  issues: MetricIssue[];
}

const isDigit = (char: string) => DIGIT.test(char) || /\p{Nd}/u.test(char.normalize('NFKC'));

/** The key of the placeholder that opens at `at`, and where it ends; `null` when it is malformed. */
function placeholderAt(text: string, at: number): { key: string; end: number } | null {
  // Only a bounded window is searched, so a text full of `{{` stays linear.
  const window = text.slice(at + 2, at + 2 + METRIC_KEY_MAX + 2 * PAD + 2);
  const close = window.indexOf('}}');
  if (close < 0) return null;
  const key = window.slice(0, close).trim();
  return key.length <= METRIC_KEY_MAX && KEY.test(key) ? { key, end: at + 2 + close + 2 } : null;
}

/** Splits `text` into literal text and placeholders, and lists every problem. One pass; look-ahead is bounded. */
function scan(text: string, titles: ReadonlySet<string>): Scan {
  const segments: Segment[] = [];
  const issues: MetricIssue[] = [];
  // Where the next quote of each kind is, searched again only once `index` has passed it: linear overall.
  const closers = new Map<string, number>();
  const openers = new Map<string, number>();
  /** The next `quote` after `index`, or -1. */
  const nextAfter = (cache: Map<string, number>, quote: string, at: number) => {
    let next = cache.get(quote);
    if (next === undefined || (next >= 0 && next <= at)) {
      next = text.indexOf(quote, at + 1);
      cache.set(quote, next);
    }
    return next;
  };
  let literal = '';
  let index = 0;
  const flush = () => {
    if (literal) segments.push({ text: literal });
    literal = '';
  };

  while (index < text.length) {
    const char = text[index] as string;

    if (char === '{' && text[index + 1] === '{') {
      const placeholder = placeholderAt(text, index);
      if (placeholder) {
        flush();
        segments.push({ key: placeholder.key, at: index });
        index = placeholder.end;
        continue;
      }
      issues.push({ kind: 'malformed_placeholder', at: index });
      literal += '{{';
      index += 2;
      continue;
    }
    if (char === '}' && text[index + 1] === '}') {
      issues.push({ kind: 'malformed_placeholder', at: index });
      literal += '}}';
      index += 2;
      continue;
    }

    const closer = QUOTES[char];
    if (closer && titles.size > 0) {
      const close = nextAfter(closers, closer, index);
      // Only the opening quote nearest the closing one is compared («««x» compares «x» once), so every span is
      // read at most once.
      const nextOpener = closer === char ? -1 : nextAfter(openers, char, index);
      const inner = nextOpener >= 0 && nextOpener < close;
      if (
        close > index &&
        !inner &&
        titles.has(normalizeArabic(text.slice(index + 1, close)).trim())
      ) {
        literal += text.slice(index, close + 1);
        index = close + 1;
        continue;
      }
    }

    // A whole code point, so a digit outside the basic plane (𝟗) is one character.
    const point = String.fromCodePoint(text.codePointAt(index) ?? 0);
    if (isDigit(point)) issues.push({ kind: 'free_digit', char: point, at: index });
    literal += point;
    index += point.length;
  }
  flush();
  return { segments, issues };
}

const titleSet = (titles: readonly string[] = []) =>
  new Set(titles.map((title) => normalizeArabic(title).trim()).filter(Boolean));

const keysOf = (segments: readonly Segment[]) => [
  ...new Set(segments.flatMap((segment) => ('key' in segment ? [segment.key] : []))),
];

function unknownKeys(segments: readonly Segment[], metrics: Metrics): MetricIssue[] {
  return segments.flatMap((segment) =>
    'key' in segment && !Object.hasOwn(metrics, segment.key)
      ? [{ kind: 'unknown_placeholder' as const, key: segment.key, at: segment.at }]
      : [],
  );
}

const byPosition = (issues: MetricIssue[]) => issues.sort((a, b) => a.at - b.at);

/**
 * The post-check of a generated text against the metrics its task was given. `keys` are the metrics the text uses, for
 * rules such as "each pattern cites ≥ 1 metric" (F6.4).
 */
export function checkMetricText(
  text: string,
  metrics: Metrics,
  options: CheckOptions = {},
): MetricCheck {
  const { segments, issues } = scan(text, titleSet(options.titles));
  const all = byPosition([...issues, ...unknownKeys(segments, metrics)]);
  return all.length > 0 ? { ok: false, issues: all } : { ok: true, keys: keysOf(segments) };
}

type Formatter = (metric: Metric) => string;

function formatterFor(locale: Locale, numerals: Numerals): Formatter {
  const tag = intlTag(locale, numerals);
  // The zone is never read: no metric is a moment.
  const format = createFormat({ locale, numerals, timeZone: 'UTC' });
  const plural = new Intl.PluralRules(tag);
  const numbers = new Map<number, Intl.NumberFormat>();
  const numberOf = (value: number, fractionDigits = 1) => {
    let number = numbers.get(fractionDigits);
    if (!number) {
      number = new Intl.NumberFormat(tag, { maximumFractionDigits: fractionDigits });
      numbers.set(fractionDigits, number);
    }
    // Adding 0 turns -0 into 0.
    return number.format(value + 0);
  };
  const finite = (value: number) => {
    if (!Number.isFinite(value)) throw new RangeError('Not a finite number');
    return value;
  };

  return (metric) => {
    if (typeof metric === 'number') return numberOf(finite(metric));
    switch (metric.kind) {
      case 'number':
        return numberOf(finite(metric.value), metric.fractionDigits);
      case 'percent':
        return new Intl.NumberFormat(tag, { style: 'percent', maximumFractionDigits: 0 })
          .format(finite(metric.value) / 100 + 0)
          .replace(MARKS, '');
      case 'duration':
        return format.duration(finite(metric.minutes));
      case 'money':
        return format.money(finite(metric.value));
      case 'count':
        return countText(finite(metric.value), metric.noun, locale, plural, numberOf);
    }
  };
}

/**
 * A count with its noun. English: «1 task», «3 tasks». Egyptian Arabic agreement, as `counted` in core says it but
 * with digits: 1 → «مهمة واحدة», 2 → «مهمتين», 3–10 (and 103–110 …) → «٣ مهام», otherwise «١١ مهمة», «١٠٠ مهمة».
 */
function countText(
  value: number,
  noun: MetricNoun,
  locale: Locale,
  plural: Intl.PluralRules,
  numberOf: (value: number) => string,
): string {
  const category = plural.select(value);
  if (locale === 'en')
    return `${numberOf(value)} ${category === 'one' ? noun.en.one : noun.en.other}`;
  const { singular, dual, plural: many, feminine } = noun.ar;
  switch (category) {
    case 'one':
      return `${singular} ${feminine ? 'واحدة' : 'واحد'}`;
    case 'two':
      return dual;
    case 'few':
      return `${numberOf(value)} ${many}`;
    // 0, 11–99, 100–102 …: the singular after the number.
    case 'zero':
    case 'many':
    case 'other':
      return `${numberOf(value)} ${singular}`;
  }
}

/**
 * Checks a generated text (`checkMetricText`) and, when it passes, puts in the value of every placeholder for the
 * reader. The check reads the model's text, never the rendered one, whose digits are the code's.
 */
export function renderMetricText(
  text: string,
  metrics: Metrics,
  options: RenderOptions,
): MetricRender {
  const { segments, issues } = scan(text, titleSet(options.titles));
  const problems = [...issues, ...unknownKeys(segments, metrics)];
  if (problems.length > 0) return { ok: false, issues: byPosition(problems) };

  const format = formatterFor(options.locale, options.numerals ?? 'latn');
  const wrap = options.isolate === false ? (value: string) => value : isolate;
  let out = '';
  for (const segment of segments) {
    if ('text' in segment) {
      out += segment.text;
      continue;
    }
    try {
      out += wrap(format(metrics[segment.key] as Metric));
    } catch {
      problems.push({ kind: 'invalid_metric', key: segment.key, at: segment.at });
    }
  }
  return problems.length > 0
    ? { ok: false, issues: problems }
    : { ok: true, text: out, keys: keysOf(segments) };
}
