// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  checkMetricText,
  type Metrics,
  type MetricNoun,
  metricsSchema,
  renderMetricText,
  type RenderOptions,
} from './metrics.js';

const TASK: MetricNoun = {
  ar: { singular: 'مهمة', dual: 'مهمتين', plural: 'مهام', feminine: true },
  en: { one: 'task', other: 'tasks' },
};
const DAY: MetricNoun = {
  ar: { singular: 'يوم', dual: 'يومين', plural: 'أيام', feminine: false },
  en: { one: 'day', other: 'days' },
};

const METRICS: Metrics = {
  done_count: { kind: 'count', value: 12, noun: TASK },
  planned_min: { kind: 'duration', minutes: 90 },
  pace_gap: { kind: 'percent', value: 25 },
  revenue: { kind: 'money', value: 1500 },
  ratio: { kind: 'number', value: 1.25, fractionDigits: 2 },
  'w2.moved': 7,
};

const FSI = '\u2068';
const PDI = '\u2069';
const plain = (options: Omit<RenderOptions, 'isolate'>): RenderOptions => ({
  ...options,
  isolate: false,
});

const rendered = (text: string, metrics: Metrics, options: RenderOptions) => {
  const result = renderMetricText(text, metrics, options);
  if (!result.ok) throw new Error(`not rendered: ${JSON.stringify(result.issues)}`);
  return result.text;
};

describe('renderMetricText', () => {
  test('Arabic with Western digits (the default, D-062)', () => {
    expect(
      rendered(
        'خلصت {{done_count}} ونقلت {{w2.moved}}، وخططت {{planned_min}} بفرق {{pace_gap}}.',
        METRICS,
        plain({ locale: 'ar' }),
      ),
    ).toBe('خلصت 12 مهمة ونقلت 7، وخططت ساعة ونص بفرق 25%.');
  });

  test('Arabic with Arabic-Indic digits', () => {
    expect(
      rendered(
        'خلصت {{done_count}} ونقلت {{w2.moved}} بفرق {{pace_gap}}، والنسبة {{ratio}}.',
        METRICS,
        plain({ locale: 'ar', numerals: 'arab' }),
      ),
    ).toBe('خلصت ١٢ مهمة ونقلت ٧ بفرق ٢٥٪، والنسبة ١٫٢٥.');
  });

  test('English', () => {
    expect(
      rendered(
        'You finished {{done_count}}, planned {{planned_min}}, {{pace_gap}} behind; ratio {{ratio}}.',
        METRICS,
        plain({ locale: 'en' }),
      ),
    ).toBe('You finished 12 tasks, planned 1 hour 30 minutes, 25% behind; ratio 1.25.');
  });

  test('money uses the shared formatter', () => {
    expect(rendered('{{revenue}}', METRICS, plain({ locale: 'en' }))).toBe('EGP 1,500');
    expect(rendered('{{revenue}}', METRICS, plain({ locale: 'ar' }))).toBe('1,500 ج.م');
  });

  test('isolates every value by default, so Latin digits keep their place in Arabic', () => {
    expect(rendered('فاضل {{w2.moved}} بس', METRICS, { locale: 'ar' })).toBe(
      `فاضل ${FSI}7${PDI} بس`,
    );
  });

  test('accepts spaces inside the braces and reports the keys used once each', () => {
    const result = renderMetricText(
      '{{ done_count }} و{{done_count}} و{{w2.moved}}',
      METRICS,
      plain({ locale: 'en' }),
    );
    expect(result).toEqual({
      ok: true,
      text: '12 tasks و12 tasks و7',
      keys: ['done_count', 'w2.moved'],
    });
  });

  test('text without placeholders or digits renders as it is', () => {
    expect(rendered('أسبوع هادي', METRICS, { locale: 'ar' })).toBe('أسبوع هادي');
  });

  test('an unknown placeholder rejects the text', () => {
    expect(renderMetricText('خلصت {{done_total}}', METRICS, { locale: 'ar' })).toEqual({
      ok: false,
      issues: [{ kind: 'unknown_placeholder', key: 'done_total', at: 5 }],
    });
  });

  test('a key of the prototype is not a metric', () => {
    const result = checkMetricText('{{constructor}} {{to_string}}', METRICS);
    expect(result.ok).toBe(false);
  });

  test('a metric that cannot be written rejects the text', () => {
    const result = renderMetricText(
      'x {{bad}} {{gone}}',
      { bad: Number.NaN, gone: { kind: 'duration', minutes: -5 } },
      { locale: 'en' },
    );
    expect(result).toEqual({
      ok: false,
      issues: [
        { kind: 'invalid_metric', key: 'bad', at: 2 },
        { kind: 'invalid_metric', key: 'gone', at: 10 },
      ],
    });
  });

  test('a free digit rejects the text before anything is rendered', () => {
    const result = renderMetricText('خلصت {{done_count}} من 20', METRICS, { locale: 'ar' });
    expect(result).toEqual({
      ok: false,
      issues: [
        { kind: 'free_digit', char: '2', at: 23 },
        { kind: 'free_digit', char: '0', at: 24 },
      ],
    });
  });
});

describe('plural forms', () => {
  const count = (value: number, noun = TASK): Metrics => ({ n: { kind: 'count', value, noun } });
  const ar = (value: number, noun = TASK, numerals: 'latn' | 'arab' = 'latn') =>
    rendered('{{n}}', count(value, noun), plain({ locale: 'ar', numerals }));
  const en = (value: number) => rendered('{{n}}', count(value), plain({ locale: 'en' }));

  test.each([
    [0, '0 مهمة'],
    [1, 'مهمة واحدة'],
    [2, 'مهمتين'],
    [3, '3 مهام'],
    [10, '10 مهام'],
    [11, '11 مهمة'],
    [99, '99 مهمة'],
    [100, '100 مهمة'],
    [101, '101 مهمة'],
    [102, '102 مهمة'],
    [103, '103 مهام'],
    [111, '111 مهمة'],
  ])('Arabic %i → %s', (value, text) => {
    expect(ar(value)).toBe(text);
  });

  test('the masculine one, the dual and the plural of another noun', () => {
    expect([ar(1, DAY), ar(2, DAY), ar(5, DAY), ar(14, DAY)]).toEqual([
      'يوم واحد',
      'يومين',
      '5 أيام',
      '14 يوم',
    ]);
  });

  test('Arabic-Indic digits in a counted noun', () => {
    expect([ar(3, TASK, 'arab'), ar(25, TASK, 'arab')]).toEqual(['٣ مهام', '٢٥ مهمة']);
  });

  test.each([
    [0, '0 tasks'],
    [1, '1 task'],
    [2, '2 tasks'],
    [21, '21 tasks'],
    [1000, '1,000 tasks'],
  ])('English %i → %s', (value, text) => {
    expect(en(value)).toBe(text);
  });

  test('a count is a whole number', () => {
    expect(metricsSchema.safeParse({ n: { kind: 'count', value: 1.5, noun: TASK } }).success).toBe(
      false,
    );
  });
});

describe('checkMetricText: free digits', () => {
  const digitsOf = (text: string, titles?: readonly string[]) => {
    const result = checkMetricText(text, METRICS, titles ? { titles } : {});
    return result.ok
      ? []
      : result.issues.filter((issue) => issue.kind === 'free_digit').map((issue) => issue.char);
  };

  test.each([
    ['Latin', 'خلصت 5 مهام', ['5']],
    ['Arabic-Indic', 'خلصت ٥ مهام', ['٥']],
    ['Eastern Arabic-Indic (Persian/Urdu)', 'خلصت ۵ مهام', ['۵']],
    ['every Arabic-Indic digit', '٠١٢٣٤٥٦٧٨٩', [...'٠١٢٣٤٥٦٧٨٩']],
    ['every Eastern digit', '۰۱۲۳۴۵۶۷۸۹', [...'۰۱۲۳۴۵۶۷۸۹']],
    ['every Latin digit', '0123456789', [...'0123456789']],
    ['full-width', 'خلصت ５ مهام', ['５']],
    ['Devanagari', 'done ५', ['५']],
    ['superscript', 'x²', ['²']],
    ['circled', 'step ①', ['①']],
    ['mathematical bold, outside the basic plane', 'got 𝟗', ['𝟗']],
    ['a digit inside a Latin word', 'an e2e test and B2B', ['2', '2']],
    ['a digit inside an Arabic word', 'المرحلة٣ خلصت', ['٣']],
    ['a digit glued to a placeholder', '{{done_count}}0', ['0']],
    ['a decimal', 'grew 1.5x', ['1', '5']],
  ])('%s', (_name, text, chars) => {
    expect(digitsOf(text)).toEqual(chars);
  });

  test('digits inside a placeholder key are not free', () => {
    expect(checkMetricText('{{w2.moved}}', METRICS)).toEqual({ ok: true, keys: ['w2.moved'] });
  });

  test('reports where each digit is', () => {
    expect(checkMetricText('a1 b٢', METRICS)).toEqual({
      ok: false,
      issues: [
        { kind: 'free_digit', char: '1', at: 1 },
        { kind: 'free_digit', char: '٢', at: 4 },
      ],
    });
  });
});

describe('checkMetricText: quoted titles', () => {
  const titles = ['عرض أسعار 2027', 'Q3 report'];

  test.each([
    ['«…»', 'راجع «عرض أسعار 2027» قبل {{pace_gap}}'],
    ['“…”', 'Finish “Q3 report” first'],
    ['"…"', 'Finish "Q3 report" first'],
    ['a spelling variant and Arabic-Indic digits of the same title', 'راجع «عرض اسعار ٢٠٢٧»'],
  ])('a title the model was given may hold digits: %s', (_name, text) => {
    expect(checkMetricText(text, METRICS, { titles }).ok).toBe(true);
  });

  test('a quoted number that is not a title is still free', () => {
    expect(checkMetricText('راجع «عرض أسعار 2028»', METRICS, { titles })).toMatchObject({
      ok: false,
      issues: [
        { kind: 'free_digit' },
        { kind: 'free_digit' },
        { kind: 'free_digit' },
        { kind: 'free_digit' },
      ],
    });
  });

  test('a title outside quotes does not excuse its digits', () => {
    expect(checkMetricText('Finish Q3 report', METRICS, { titles }).ok).toBe(false);
  });

  test('without titles every quote is plain text', () => {
    expect(checkMetricText('«Q3 report»', METRICS).ok).toBe(false);
  });

  test('an unclosed quote does not hide the digits after it', () => {
    expect(checkMetricText('«Q3 report and 5', METRICS, { titles }).ok).toBe(false);
  });

  test('a title quoted inside another quote is found', () => {
    expect(checkMetricText('«قال «Q3 report» خلص»', METRICS, { titles }).ok).toBe(true);
  });

  test('a title renders as it was quoted', () => {
    expect(
      rendered('«Q3 report»: {{done_count}}', METRICS, { locale: 'en', isolate: false, titles }),
    ).toBe('«Q3 report»: 12 tasks');
  });
});

describe('checkMetricText: malformed placeholders', () => {
  test.each([
    ['unclosed', 'done {{done_count'],
    ['single closing brace', 'done {{done_count}'],
    ['stray closing braces', 'done }} here'],
    ['upper case key', '{{Done}}'],
    ['key with a dash', '{{done-count}}'],
    ['empty', '{{}}'],
    ['a key that is too long', `{{${'a'.repeat(65)}}}`],
  ])('%s', (_name, text) => {
    const result = checkMetricText(text, METRICS);
    expect(result.ok).toBe(false);
    expect(result.ok ? [] : result.issues.map((issue) => issue.kind)).toContain(
      'malformed_placeholder',
    );
  });

  test('digits in a malformed placeholder are free digits', () => {
    const result = checkMetricText('{{ 12 }}', METRICS);
    expect(result.ok ? [] : result.issues.map((issue) => issue.kind)).toEqual([
      'malformed_placeholder',
      'free_digit',
      'free_digit',
      'malformed_placeholder',
    ]);
  });

  test('single braces are plain text', () => {
    expect(checkMetricText('a {b} c', METRICS).ok).toBe(true);
  });
});

describe('linear time', () => {
  const fast = (text: string) => {
    const start = performance.now();
    checkMetricText(text, METRICS, { titles: ['x'] });
    return performance.now() - start;
  };

  test.each([
    ['many openings without a close', '{{a'.repeat(50_000)],
    ['many quotes without a close', '«'.repeat(150_000)],
    ['nested quotes before one close', `${'«'.repeat(100_000)}»`],
    ['many ASCII quotes', '"a'.repeat(75_000)],
  ])('%s', (_name, text) => {
    expect(fast(text)).toBeLessThan(1_000);
  });
});

describe('metricsSchema', () => {
  test('accepts the metrics of a pack', () => {
    expect(metricsSchema.parse(METRICS)).toEqual(METRICS);
  });

  test('rejects a key a placeholder could not name', () => {
    expect(metricsSchema.safeParse({ 'Done-Count': 1 }).success).toBe(false);
  });
});
