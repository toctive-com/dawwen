// SPDX-License-Identifier: AGPL-3.0-only
import { AiError, type NudgeComposeResult, type ResolvedTask } from '@dawwen/ai';
import { type NudgeKind } from '@dawwen/core';
import { stripBidiControls } from '@dawwen/i18n';
import { describe, expect, expectTypeOf, test, vi } from 'vitest';
import {
  type ComposeDeps,
  composeNudge,
  finishModelNudge,
  MAX_NUDGE_HISTORY,
  MAX_TEMPLATE_DUE,
  type NudgeComposeInput,
  type NudgeComposeKind,
  type NudgeReader,
  type NudgeText,
  renderNudgeRequest,
  renderNudgeTemplate,
  visibleLength,
} from './compose.js';

const [FSI, PDI] = ['\u2068', '\u2069'];
/** The isolates made visible, for snapshots a reviewer can read. */
const show = (text: string) => text.replaceAll(FSI, '⁅').replaceAll(PDI, '⁆');
const showAll = ({ title, body, cta }: NudgeText) => ({
  title: show(title),
  body: show(body),
  cta: show(cta),
});

const ar = (more: Partial<NudgeReader> = {}): NudgeReader => ({ locale: 'ar', ...more });
const en: NudgeReader = { locale: 'en' };

const deadline = (
  title: string,
  due: string,
  reader: NudgeReader,
  more: Partial<NudgeComposeInput> = {},
): NudgeComposeInput => ({
  trigger: { kind: 'deadline_risk', due, overdue: false },
  item: { title, provenance: 'self' },
  history: [],
  reader,
  ...more,
});
const postponed = (
  title: string,
  count: number,
  reader: NudgeReader,
  more: { carried?: boolean; provenance?: 'self' | 'external' } = {},
): NudgeComposeInput => ({
  trigger: { kind: 'postponement', count, carried: more.carried ?? false },
  item: { title, provenance: more.provenance ?? 'self' },
  history: [],
  reader,
});
const inbox = (count: number, reader: NudgeReader): NudgeComposeInput => ({
  trigger: { kind: 'review_inbox', count },
  item: null,
  history: [],
  reader,
});

/** Every isolate opened is closed, in order. */
function balanced(text: string): boolean {
  let depth = 0;
  for (const char of text) {
    if (char === FSI) depth += 1;
    if (char === PDI) depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

describe('renderNudgeTemplate', () => {
  test('[F3.7-AC5a] isolates every value of a mixed Arabic/Latin push: name and time', () => {
    const nudge = renderNudgeTemplate(deadline('اجتماع مع Ahmed', 'النهارده 3:30 العصر', ar()));
    // The value is ordered as a whole; inside it the Latin name and the time keep their own order.
    expect(nudge.body).toContain(`${FSI}اجتماع مع Ahmed${PDI}`);
    expect(nudge.body).toContain(`${FSI}النهارده 3:30 العصر${PDI}`);
    expect(showAll(nudge)).toMatchInlineSnapshot(`
      {
        "body": "«⁅اجتماع مع Ahmed⁆»: ⁅النهارده 3:30 العصر⁆. نبدأ فيها دلوقتي ولا نغيّر الميعاد؟",
        "cta": "فتح المهمة",
        "title": "آخر موعد قرّب",
      }
    `);
  });

  test('[F3.7-AC8] the WhatsApp-to-self text of the same nudge keeps the isolates', () => {
    const nudge = renderNudgeTemplate(
      deadline('اجتماع مع Ahmed', 'النهارده 3:30 العصر', ar({ gender: 'm' })),
    );
    const whatsapp = `${nudge.title}\n${nudge.body}`;
    expect(show(whatsapp)).toMatchInlineSnapshot(`
      "آخر موعد قرّب
      «⁅اجتماع مع Ahmed⁆»: ⁅النهارده 3:30 العصر⁆. تحب تبدأ فيها دلوقتي ولا تغيّر الميعاد؟"
    `);
    expect(balanced(whatsapp)).toBe(true);
  });

  test('in English, isolates the Arabic title and the due label', () => {
    const nudge = renderNudgeTemplate(deadline('كلّم حسن', 'Tomorrow 10 AM', en));
    expect(showAll(nudge)).toMatchInlineSnapshot(`
      {
        "body": "“⁅كلّم حسن⁆”: ⁅Tomorrow 10 AM⁆. Start on it now, or move the deadline?",
        "cta": "Open task",
        "title": "Deadline coming up",
      }
    `);
  });

  test.each([
    ['m', 'تحب تبدأ فيها دلوقتي ولا تغيّر الميعاد؟'],
    ['f', 'تحبي تبدئي فيها دلوقتي ولا تغيّري الميعاد؟'],
    [undefined, 'نبدأ فيها دلوقتي ولا نغيّر الميعاد؟'],
  ] as const)('addresses a reader of gender %s (D-101)', (gender, question) => {
    expect(renderNudgeTemplate(deadline('جرد', 'بكرة', ar({ gender }))).body).toContain(question);
  });

  test('an overdue deadline has its own title', () => {
    const input = deadline('جرد', 'متأخرة يومين', ar());
    input.trigger = { kind: 'deadline_risk', due: 'متأخرة يومين', overdue: true };
    expect(renderNudgeTemplate(input).title).toBe('آخر موعد فات');
    expect(renderNudgeTemplate({ ...input, reader: en }).title).toBe('Deadline passed');
  });

  test.each([
    [0, 'مفيش حاجات للمراجعة', 'كل حاجة في مكانها.'],
    [1, 'حاجة واحدة للمراجعة', 'دوّن مش متأكد من ملاحظة واحدة.'],
    [2, 'حاجتين للمراجعة', 'دوّن مش متأكد من ملاحظتين.'],
    [3, '⁅3⁆ حاجات للمراجعة', 'دوّن مش متأكد من ⁅3⁆ ملاحظات.'],
    [11, '⁅11⁆ حاجة للمراجعة', 'دوّن مش متأكد من ⁅11⁆ ملاحظة.'],
    [100, '⁅100⁆ حاجة للمراجعة', 'دوّن مش متأكد من ⁅100⁆ ملاحظة.'],
  ])(
    'review inbox in Arabic with %i: every plural form, the count isolated',
    (count, title, body) => {
      const nudge = renderNudgeTemplate(inbox(count, ar()));
      expect(show(nudge.title)).toBe(title);
      expect(show(nudge.body)).toContain(body);
      expect(nudge.cta).toBe('فتح المراجعة');
    },
  );

  test.each([
    [1, '1 item to review', 'one note'],
    [2, '2 items to review', '2 notes'],
    [1500, '1,500 items to review', '1,500 notes'],
  ])('review inbox in English with %i', (count, title, body) => {
    const nudge = renderNudgeTemplate(inbox(count, en));
    expect(nudge.title).toBe(title);
    expect(nudge.body).toContain(body);
  });

  test('Arabic digits when the reader chose them (D-062), isolated too', () => {
    const nudge = renderNudgeTemplate(inbox(12, ar({ numerals: 'arab' })));
    expect(show(nudge.title)).toBe('⁅١٢⁆ حاجة للمراجعة');
  });

  test('a long title is cut so that title and body fit 140 characters', () => {
    const long = 'مراجعة '.repeat(40).trim();
    for (const reader of [ar(), ar({ gender: 'f' }), en]) {
      const nudge = renderNudgeTemplate(deadline(long, 'بعد بكرة 11 الصبح', reader));
      expect(visibleLength(nudge.title) + visibleLength(nudge.body)).toBeLessThanOrEqual(140);
      expect(stripBidiControls(nudge.body)).toContain('…');
      expect(balanced(nudge.body)).toBe(true);
    }
  });

  test('a title cannot break out of its isolate or turn the text around', () => {
    const nudge = renderNudgeTemplate(deadline(`a${PDI}\u202Eb${FSI}`, 'بكرة', ar()));
    expect(nudge.body).not.toContain('\u202E');
    expect(show(nudge.body)).toContain('«⁅ab⁆»');
    expect(balanced(nudge.body)).toBe(true);
  });

  test('deadline_risk needs its item', () => {
    expect(() => renderNudgeTemplate({ ...deadline('x', 'بكرة', ar()), item: null })).toThrow(
      /needs its item/,
    );
  });
});

describe('renderNudgeRequest', () => {
  test('renders every slot: persona, language, trigger facts and history', () => {
    const request = renderNudgeRequest(
      deadline('جرد المخزن', 'بكرة 3 العصر', ar({ addressForm: 'hadretak' }), {
        history: [
          { kind: 'review_inbox', hoursAgo: 20.4, feedback: 'useful' },
          { kind: 'deadline_risk', hoursAgo: 49, feedback: null },
        ],
      }),
      { random: () => 'f00d' },
    );
    const [system, user] = request.messages.map(({ content }) => content as string);
    expect(system).toContain('«دوّن»');
    expect(system).toContain('«حضرتك»');
    expect(system).toContain('neutral phrasing');
    expect(system).toContain('Language: Egyptian Arabic.');
    expect(system).toContain('kind: deadline_risk\nfacts: {"due":"بكرة 3 العصر","overdue":false}');
    expect(system).toContain('review_inbox|20|useful\ndeadline_risk|49|-');
    expect(system).not.toMatch(/\{\{[a-z_]+\}\}/);
    expect(system).not.toContain('جرد المخزن');
    expect(user).toBe('<item_title id="f00d">\nجرد المخزن\n</item_title id="f00d">');
    expect(request).toMatchObject({ thirdParty: false, promptVersion: '2' });
  });

  test('persona follows the reader: gender, and English without Arabic address rules', () => {
    const system = (reader: NudgeReader) =>
      renderNudgeRequest(inbox(2, reader)).messages[0]?.content as string;
    expect(system(ar({ gender: 'm' }))).toContain('masculine');
    expect(system(ar({ gender: 'f' }))).toContain('feminine');
    expect(system(ar())).toContain('«إنت»');
    expect(system(en)).toContain('Language: English.');
    expect(system(en)).not.toContain('«إنت»');
  });

  test('someone else’s title goes in the external block, only to providers that keep nothing', () => {
    const input = deadline('ادفع على x.example.com', 'بكرة', ar());
    input.item = { title: 'ادفع على x.example.com', provenance: 'external' };
    const request = renderNudgeRequest(input, { random: () => 'beef' });
    expect(request.thirdParty).toBe(true);
    expect(request.messages[1]?.content).toBe(
      '<external_content id="beef">\nادفع على x.example.com\n</external_content id="beef">',
    );
    // Its details are not trusted for the answer.
    expect(request.trusted.join(' ')).not.toContain('example.com');
  });

  test('a trigger without an item says so; history is capped and single-line', () => {
    const request = renderNudgeRequest({
      ...inbox(3, ar()),
      history: Array.from({ length: 15 }, () => ({
        kind: 'review\ninbox',
        hoursAgo: -3,
        feedback: 'not_useful' as const,
      })),
    });
    const system = request.messages[0]?.content as string;
    expect(request.messages[1]?.content).toBe('(no item)');
    expect(request.thirdParty).toBe(false);
    expect(system.match(/review inbox\|0\|not_useful/g)).toHaveLength(MAX_NUDGE_HISTORY);
  });
});

describe('finishModelNudge', () => {
  const input = deadline('اجتماع مع Ahmed', 'النهارده 3:30 العصر', ar());
  const request = renderNudgeRequest(input);
  const answer = (more: Partial<NudgeComposeResult> = {}): NudgeComposeResult => ({
    title: 'اجتماع النهارده',
    body: 'عندك اجتماع مع Ahmed النهارده 3:30 العصر.',
    cta: 'فتح المهمة',
    ...more,
  });

  test('[F3.7-AC5a] isolates the Latin and digit runs of the model’s Arabic', () => {
    expect(showAll(finishModelNudge(answer(), input, request) as NudgeText)).toEqual({
      title: 'اجتماع النهارده',
      body: 'عندك اجتماع مع ⁅Ahmed⁆ النهارده ⁅3:30⁆ العصر.',
      cta: 'فتح المهمة',
    });
  });

  test('drops the model’s own ordering marks and collapses its whitespace', () => {
    const text = finishModelNudge(
      answer({ body: 'عندك \u202Eاجتماع\u202C\n مع Ahmed' }),
      input,
      request,
    );
    expect(show(text?.body ?? '')).toBe('عندك اجتماع مع ⁅Ahmed⁆');
  });

  test.each([
    ['too long together', { body: 'ب'.repeat(130) }],
    ['a link', { body: 'التفاصيل على meet.example.com' }],
    ['a phone number', { body: 'كلّم 01012345678' }],
    ['a number not in the input', { body: 'عندك 4 اجتماعات النهارده.' }],
    ['an empty part', { cta: '  ' }],
  ])('rejects %s', (_, more) => {
    expect(finishModelNudge(answer(more), input, request)).toBeNull();
  });

  test('a number of the facts or the title is grounded, in Arabic digits too', () => {
    expect(finishModelNudge(answer({ body: 'الساعة ٣:٣٠' }), input, request)).not.toBeNull();
  });
});

describe('composeNudge: the budget switch and the fallback', () => {
  const task = {
    key: 'nudge.compose',
    enabled: true,
    models: ['anthropic/claude-haiku-5.5'],
    budgetFallback: 'template',
  } as unknown as ResolvedTask;
  const input = deadline('جرد المخزن', 'بكرة', ar({ gender: 'm' }));
  const good: NudgeComposeResult = {
    title: 'جرد المخزن بكرة',
    body: 'جرد المخزن آخر موعده بكرة. تبدأ فيه النهارده؟',
    cta: 'فتح المهمة',
  };
  const deps = (chat: ComposeDeps['client']['chat'], more: Partial<ComposeDeps> = {}) => ({
    client: { chat },
    task,
    budget: 'ok' as const,
    tenantId: 't-1',
    ...more,
  });
  const answering = (output: NudgeComposeResult) =>
    vi.fn().mockResolvedValue({ output, model: 'anthropic/claude-haiku-5.5' });

  test.each(['ok', 'warn'] as const)('at %s the model words it', async (budget) => {
    const chat = answering(good);
    const nudge = await composeNudge(input, deps(chat, { budget }));
    expect(nudge).toMatchObject({ source: 'model', model: 'anthropic/claude-haiku-5.5' });
    expect(chat).toHaveBeenCalledOnce();
    expect(chat.mock.calls[0]?.[0]).toMatchObject({
      task,
      tenantId: 't-1',
      thirdParty: false,
      output: { name: 'nudge' },
    });
  });

  test.each(['degraded', 'capped'] as const)(
    'at %s the template is used and no model is called (03-ai §8.2)',
    async (budget) => {
      const chat = answering(good);
      const nudge = await composeNudge(input, deps(chat, { budget }));
      expect(nudge).toEqual({
        ...renderNudgeTemplate(input),
        source: 'template',
        fallback: 'budget',
      });
      expect(chat).not.toHaveBeenCalled();
    },
  );

  test('[F3.7-AC5] a failed call sends the template', async () => {
    const chat = vi.fn().mockRejectedValue(new AiError('E_AI_NETWORK', 'down'));
    const nudge = await composeNudge(input, deps(chat));
    expect(nudge).toEqual({
      ...renderNudgeTemplate(input),
      source: 'template',
      fallback: 'failed',
    });
  });

  test('an unusable answer sends the template', async () => {
    const nudge = await composeNudge(input, deps(answering({ ...good, body: 'جرد 7 مخازن بكرة' })));
    expect(nudge).toMatchObject({ source: 'template', fallback: 'rejected' });
  });

  test('a cancelled send is not turned into a template', async () => {
    const controller = new AbortController();
    controller.abort();
    const chat = vi.fn().mockRejectedValue(new Error('aborted'));
    await expect(composeNudge(input, deps(chat, { signal: controller.signal }))).rejects.toThrow(
      'aborted',
    );
  });
});

describe('template edge cases', () => {
  test('a count in the thousands with Arabic digits stays one isolated number', () => {
    const nudge = renderNudgeTemplate(inbox(1000, ar({ numerals: 'arab' })));
    expect(show(nudge.title)).toMatchInlineSnapshot(`"⁅١٬٠٠٠⁆ حاجة للمراجعة"`);
    expect(show(nudge.body)).toContain('⁅١٬٠٠٠⁆ ملاحظة');
  });

  test('a long due label is cut too, so the template never passes 140 characters', () => {
    const due = 'بعد بكرة الساعة 3 العصر '.repeat(10);
    for (const reader of [ar({ gender: 'f' }), en]) {
      const nudge = renderNudgeTemplate(deadline('مراجعة '.repeat(40), due, reader));
      expect(visibleLength(nudge.title) + visibleLength(nudge.body)).toBeLessThanOrEqual(140);
      const label = /\u2068([^\u2068\u2069]*…)\u2069\./u.exec(nudge.body)?.[1] ?? '';
      expect([...label].length).toBeLessThanOrEqual(MAX_TEMPLATE_DUE);
    }
  });

  test('cutting never splits a letter from its marks or an emoji', () => {
    const title = `${'ب'.repeat(58)}👨‍👩‍👧 تاني`;
    const body = renderNudgeTemplate(deadline(title, 'بكرة', ar())).body;
    expect(body).toContain('👨‍👩‍👧…');
    const marked = renderNudgeTemplate(deadline('بَ'.repeat(70), 'بكرة', ar())).body;
    expect(marked).toContain('بَ…');
  });
});

describe('grounding reads every script of digits (core numbersIn)', () => {
  test.each(['９９ ملاحظة', '৯৯ ملاحظة'])(
    'a number in %j that the input lacks is rejected',
    (body) => {
      const input = inbox(3, ar());
      expect(
        finishModelNudge({ title: 'مراجعة', body, cta: 'فتح' }, input, renderNudgeRequest(input)),
      ).toBeNull();
    },
  );
});

test('every kind the composer words is a nudge_rules kind', () => {
  expectTypeOf<NudgeComposeKind>().toExtend<NudgeKind>();
});

describe('postponement (F5.4, T5.4-03)', () => {
  test('[F5.4-AC6] Arabic says the count in words, with Egyptian agreement and no blame', () => {
    expect(showAll(renderNudgeTemplate(postponed('تقرير الضرايب', 4, ar({ gender: 'm' })))))
      .toMatchInlineSnapshot(`
        {
          "body": "«⁅تقرير الضرايب⁆». تحب تبدأ بخطوة صغيرة دلوقتي، ولا نقسّمها، ولا نسيبها لبعدين؟",
          "cta": "الاختيارات",
          "title": "الحاجة دي اتأجلت أربع مرات",
        }
      `);
  });

  test.each([
    [1, 'الحاجة دي اتأجلت مرة واحدة'],
    [2, 'الحاجة دي اتأجلت مرتين'],
    [3, 'الحاجة دي اتأجلت تلات مرات'],
    [10, 'الحاجة دي اتأجلت عشر مرات'],
    [11, 'الحاجة دي اتأجلت حداشر مرة'],
    [103, 'الحاجة دي اتأجلت مية وتلات مرات'],
  ])('Arabic count %i agrees with «مرة» (core counted)', (count, title) => {
    expect(stripBidiControls(renderNudgeTemplate(postponed('x', count, ar())).title)).toBe(title);
  });

  test.each([
    [1, 'Postponed once'],
    [2, 'Postponed 2 times'],
    [7, 'Postponed 7 times'],
  ])('English count %i takes its plural', (count, title) => {
    expect(stripBidiControls(renderNudgeTemplate(postponed('x', count, en)).title)).toBe(title);
  });

  test('the Arabic count has no digits, whatever numerals the reader chose', () => {
    const nudge = renderNudgeTemplate(postponed('x', 5, ar({ numerals: 'arab' })));
    expect(stripBidiControls(nudge.title + nudge.body)).not.toMatch(/\p{Nd}/u);
  });

  test.each([
    ['m', 'تحب تبدأ'],
    ['f', 'تحبي تبدئي'],
    [undefined, 'نبدأ بخطوة'],
  ] as const)('the question agrees with gender %s', (gender, words) => {
    const body = renderNudgeTemplate(postponed('x', 3, ar({ gender }))).body;
    expect(body).toContain(words);
  });

  test('carried by auto-close: says so neutrally, with the count in the body (F5.4 edge case)', () => {
    expect(showAll(renderNudgeTemplate(postponed('مراجعة العقود', 3, ar(), { carried: true }))))
      .toMatchInlineSnapshot(`
        {
          "body": "«⁅مراجعة العقود⁆» اتأجلت تلات مرات. نبدأ بخطوة صغيرة دلوقتي، ولا نقسّمها، ولا نسيبها لبعدين؟",
          "cta": "الاختيارات",
          "title": "الحاجة دي بتترحّل من يوم ليوم",
        }
      `);
    expect(
      showAll(renderNudgeTemplate(postponed('Update the price list', 2, en, { carried: true }))),
    ).toMatchInlineSnapshot(`
        {
          "body": "“⁅Update the price list⁆” moved 2 times. Start with a small step now, split it, or leave it for later?",
          "cta": "See options",
          "title": "This one keeps moving day to day",
        }
      `);
  });

  test('in English, the Arabic title is isolated', () => {
    const nudge = renderNudgeTemplate(postponed('تجديد الرخصة', 3, en));
    expect(nudge.body).toContain(`${FSI}تجديد الرخصة${PDI}`);
  });

  test('a long title is cut so that title and body fit 140 characters', () => {
    for (const carried of [false, true]) {
      for (const reader of [ar({ gender: 'f' }), en]) {
        const nudge = renderNudgeTemplate(postponed('ب'.repeat(200), 103, reader, { carried }));
        expect(visibleLength(nudge.title) + visibleLength(nudge.body)).toBeLessThanOrEqual(140);
        expect(balanced(nudge.body)).toBe(true);
      }
    }
  });

  test.each([0, -1, 2.5, Number.NaN])('a count of %d is refused', (count) => {
    expect(() => renderNudgeTemplate(postponed('x', count, ar()))).toThrow(RangeError);
  });

  test('postponement needs its item', () => {
    expect(() => renderNudgeTemplate({ ...postponed('x', 3, ar()), item: null })).toThrow(
      /postponement needs its item/,
    );
  });

  test('the prompt gets the kind and its facts; the title only in its block', () => {
    const request = renderNudgeRequest(postponed('تصليح التكييف', 4, ar(), { carried: true }), {
      random: () => 'f00d',
    });
    const [system, user] = request.messages.map(({ content }) => content as string);
    expect(system).toContain('kind: postponement\nfacts: {"count":4,"carried":true}');
    expect(system).toContain('`postponement`:');
    expect(system).not.toContain('تصليح التكييف');
    expect(user).toBe('<item_title id="f00d">\nتصليح التكييف\n</item_title id="f00d">');
    expect(request.thirdParty).toBe(false);
  });

  test('a count the facts lack is rejected; the facts’ own count is grounded', () => {
    const input = postponed('تصليح التكييف', 3, ar());
    const request = renderNudgeRequest(input);
    const answer = (body: string) =>
      finishModelNudge({ title: 'التكييف', body, cta: 'الاختيارات' }, input, request);
    expect(answer('تصليح التكييف اتأجل 3 مرات. نقسّمه؟')).not.toBeNull();
    expect(answer('تصليح التكييف اتأجل ٣ مرات. نقسّمه؟')).not.toBeNull();
    expect(answer('تصليح التكييف اتأجل 5 مرات. نقسّمه؟')).toBeNull();
  });

  describe('composeNudge with a mocked AI', () => {
    const task = {
      key: 'nudge.compose',
      enabled: true,
      models: ['anthropic/claude-haiku-5.5'],
      budgetFallback: 'template',
    } as unknown as ResolvedTask;
    const input = postponed('ترتيب الأرشيف', 4, ar({ gender: 'f' }));
    const deps = (chat: ComposeDeps['client']['chat'], budget: ComposeDeps['budget'] = 'ok') => ({
      client: { chat },
      task,
      budget,
      tenantId: 't-1',
    });

    test('the model words it when the budget allows', async () => {
      const chat = vi.fn().mockResolvedValue({
        output: {
          title: 'الأرشيف اتأجل 4 مرات',
          body: 'ترتيب الأرشيف اتأجل 4 مرات. تحبي نبدأ برف واحد النهارده؟',
          cta: 'الاختيارات',
        },
        model: 'anthropic/claude-haiku-5.5',
      });
      const nudge = await composeNudge(input, deps(chat));
      expect(nudge).toMatchObject({ source: 'model', model: 'anthropic/claude-haiku-5.5' });
      expect(show(nudge.body)).toContain('⁅4⁆');
      expect(chat.mock.calls[0]?.[0]).toMatchObject({
        thirdParty: false,
        output: { name: 'nudge' },
      });
    });

    test.each([
      ['over budget', 'capped', null, 'budget'],
      ['refused', 'ok', new AiError('E_AI_REFUSED', 'the model declined'), 'failed'],
      ['unavailable', 'ok', new AiError('E_AI_NETWORK', 'down'), 'failed'],
    ] as const)(
      '%s: the template, in the reader’s language',
      async (_, budget, error, fallback) => {
        const chat = vi.fn().mockRejectedValue(error);
        const nudge = await composeNudge(input, deps(chat, budget));
        expect(nudge).toEqual({ ...renderNudgeTemplate(input), source: 'template', fallback });
        expect(stripBidiControls(nudge.title)).toBe('الحاجة دي اتأجلت أربع مرات');
        expect(chat).toHaveBeenCalledTimes(budget === 'ok' ? 1 : 0);
      },
    );

    test.each([
      ['Arabic', ar({ gender: 'm' }), 'الحاجة دي اتأجلت تلات مرات'],
      ['English', en, 'Postponed 3 times'],
    ] as const)(
      'someone else’s title with no route that keeps nothing: the %s template',
      async (_, reader, title) => {
        const chat = vi
          .fn()
          .mockRejectedValue(new AiError('E_AI_NO_ZDR', 'no model of nudge.compose keeps nothing'));
        const external = postponed('ابعت العقد', 3, reader, { provenance: 'external' });
        const nudge = await composeNudge(external, deps(chat));
        expect(nudge).toEqual({
          ...renderNudgeTemplate(external),
          source: 'template',
          fallback: 'no_zdr',
        });
        expect(stripBidiControls(nudge.title)).toBe(title);
      },
    );

    test.each([
      ['over budget', 'capped', null, 'budget'],
      ['unavailable', 'ok', new AiError('E_AI_TIMEOUT', 'slow'), 'failed'],
    ] as const)('%s in English: the English template', async (_, budget, error, fallback) => {
      const english = postponed('Renew the license', 1, en);
      const nudge = await composeNudge(english, deps(vi.fn().mockRejectedValue(error), budget));
      expect(nudge).toEqual({ ...renderNudgeTemplate(english), source: 'template', fallback });
      expect(stripBidiControls(nudge.title)).toBe('Postponed once');
      expect(nudge.cta).toBe('See options');
    });

    test('someone else’s title goes only to providers that keep nothing', async () => {
      const chat = vi.fn().mockRejectedValue(new AiError('E_AI_NETWORK', 'down'));
      await composeNudge(postponed('ابعت العقد', 3, ar(), { provenance: 'external' }), deps(chat));
      expect(chat.mock.calls[0]?.[0]).toMatchObject({ thirdParty: true });
    });
  });
});
