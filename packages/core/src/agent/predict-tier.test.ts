// SPDX-License-Identifier: AGPL-3.0-only
// The mechanics of the pre-turn tier predictor (E3 F3.2 Behavior 5a) with a small inline lexicon. The real cue words and
// date lexicon (packages/i18n) are tested with this code in packages/pipeline/src/agent (the ≥ 120-row table, AC3f),
// the one place that may load both (rule 2 of 02-architecture §1).
import { describe, expect, test } from 'vitest';
import { createSpellingFold } from '../text/spelling-fold.js';
import { createDateScanner, type DateLexiconEntry } from '../time/date-lexicon.js';
import {
  type AgentCueWords,
  createTierPredictor,
  type PredictTierInput,
  tierClassOf,
} from './predict-tier.js';
import { AGENT_RISKS, BULK_THRESHOLD, maxAgentRisk } from './risk.js';

const entry = (
  id: string,
  ar: string[],
  facts: DateLexiconEntry['facts'],
  options: Partial<Pick<DateLexiconEntry, 'weak' | 'en'>> = {},
): DateLexiconEntry => ({
  id,
  ar,
  en: options.en ?? [],
  franco: [],
  facts,
  weak: options.weak ?? false,
  clitics: true,
  unit: false,
});

const DATES = createDateScanner(
  [
    entry('tomorrow', ['بكرة'], [{ field: 'anchor', anchor: 'tomorrow' }], { en: ['tomorrow'] }),
    entry('week', ['الأسبوع'], [{ field: 'week' }]),
    entry('weekday_thu', ['الخميس'], [{ field: 'weekday', weekday: 'thu' }]),
    entry('daily', ['كل يوم'], [{ field: 'recurrence' }], { en: ['every day'] }),
    entry('every', ['كل'], [{ field: 'recurrence' }], { weak: true, en: ['every'] }),
    entry('morning', ['الصبح'], [{ field: 'part_of_day', parts: ['morning'] }]),
  ],
  createSpellingFold([{ canonical: '10', variants: ['عشرة', 'عشر'] }]),
);

const WORDS: AgentCueWords = {
  bulkQuantifiers: ['كل', 'all'],
  collectiveWords: ['كلهم', 'كله', 'الكل'],
  collectiveObjects: ['اللي', 'them'],
  itemNouns: ['تاسك', 'تاسكات', 'حاجة', 'tasks'],
  quantifierFillers: ['my', 'of', 'بتاعة'],
  itemVerbs: ['خلص', 'امسح', 'اجل', 'فكرني', 'delete', 'add'],
  contentMarkers: ['فكرني', 'remind me'],
  planningVerbs: ['رتب', 'رتبلي', 'plan'],
  postponeVerbs: ['اجل'],
  breakdownVerbs: ['قسم', 'break down'],
  periodWords: ['يومي', 'week'],
  goalWords: ['هدف', 'goal'],
  planningFillers: ['لي', 'my'],
  moveVerbs: ['انقل'],
  externalVerbs: ['ابعت', 'بلغ', 'send', 'email', 'متنساش تبعت'],
  channelVerbs: ['كلم'],
  channelWords: ['واتساب'],
  negation: ['مش', 'بلاش', "don't"],
  prohibitives: ['لا'],
  circumfixOpeners: ['ما'],
  clauseWords: ['and', 'then'],
  nounMarkers: ['from', 'of'],
  leadingFillers: ['please', 'can', 'you'],
};

const predict = createTierPredictor({ words: WORDS, dates: DATES });
const PEOPLE = [{ id: 'p1', names: ['حسن', 'Hassan'] }];
const WORKSPACES = [
  { id: 'w1', names: ['المطعم'] },
  { id: 'w2', names: ['الشركة'] },
];
const run = (text: string, extra: Omit<PredictTierInput, 'text'> = {}) =>
  predict({
    text,
    people: PEOPLE,
    workspaces: WORKSPACES,
    conversationWorkspaceId: 'w1',
    ...extra,
  });
const classOf = (text: string, extra?: Omit<PredictTierInput, 'text'>) =>
  tierClassOf(run(text, extra));

describe('risk levels', () => {
  test('are ordered from read to external, and bulk starts above the threshold', () => {
    expect(AGENT_RISKS).toEqual(['read', 'write', 'bulk', 'external']);
    expect(BULK_THRESHOLD).toBe(5);
    expect(maxAgentRisk('write', 'read', 'bulk')).toBe('bulk');
    expect(maxAgentRisk('external', 'bulk')).toBe('external');
  });
});

describe('[F3.2-AC3f] createTierPredictor', () => {
  test('a message without an action verb is read', () => {
    expect(run('عندي ايه بكرة')).toEqual({ planning: false, tier: 'read', cues: [] });
  });

  test('an item verb is write', () => {
    expect(classOf('خلص التاسك')).toBe('write');
    expect(classOf('وامسح التاسك')).toBe('write'); // «و» glued on the verb
  });

  describe('bulk', () => {
    test('a quantifier before an item noun, with an item verb', () => {
      expect(run('خلص كل تاسكات حسن').cues).toContainEqual({
        kind: 'bulk_quantifier',
        text: 'كل تاسكات',
      });
      expect(classOf('خلص كل التاسكات')).toBe('bulk'); // «الـ» comes off
      expect(classOf('delete all my tasks')).toBe('bulk'); // «my» is a filler
      expect(classOf('امسح كل اللي في المشروع')).toBe('bulk'); // a collective object
      expect(classOf('delete all of them')).toBe('bulk');
    });

    test('a collective word with its pronoun, with an item verb', () => {
      expect(classOf('امسحهم كلهم')).toBe('bulk');
      expect(classOf('كلهم جم')).toBe('read');
    });

    test('without an item verb, a quantifier is a read («وريني كل التاسكات»)', () => {
      expect(classOf('وريني كل التاسكات')).toBe('read');
    });

    test('the object is at most two words after the quantifier', () => {
      expect(classOf('كل ما تخلص تاسك فكرني')).toBe('write');
    });

    test('a count above BULK_THRESHOLD before an item noun; a spelled number folds to digits', () => {
      expect(classOf(`اجل ${BULK_THRESHOLD + 1} تاسكات`)).toBe('bulk');
      expect(classOf(`اجل ${BULK_THRESHOLD} تاسكات`)).toBe('write');
      expect(classOf('خلص عشر تاسكات')).toBe('bulk');
      expect(classOf('اجل الاجتماع 10 دقايق')).toBe('write');
    });

    test('a move naming a workspace other than the conversation’s', () => {
      expect(run('انقل التاسك لشركة').cues).toContainEqual({
        kind: 'cross_workspace',
        text: 'الشركة',
      });
      expect(classOf('انقل التاسك للشركة')).toBe('bulk');
      expect(classOf('انقل التاسك للمطعم')).toBe('write');
      expect(classOf('انقل التاسك للشركة', { conversationWorkspaceId: null })).toBe('write');
    });

    test('«كل يوم», «every day»: a repeat, not a quantifier', () => {
      const prediction = run('كل يوم الصبح فكرني اشرب مية');
      expect(tierClassOf(prediction)).toBe('write');
      expect(prediction.cues).toContainEqual({ kind: 'recurrence', text: 'كل يوم الصبح' });
      expect(classOf('every day delete all tasks')).toBe('bulk'); // the repeat goes; «all tasks» stays
    });
  });

  describe('planning', () => {
    test('a planning verb on a period from the date lexicon or the period words', () => {
      expect(run('رتبلي بكرة')).toMatchObject({ planning: true, tier: 'write' });
      expect(classOf('رتب لي الأسبوع')).toBe('planning'); // «لي» is a filler
      expect(classOf('رتبلي الخميس')).toBe('planning');
      expect(classOf('رتب يومي')).toBe('planning');
      expect(classOf('plan my week')).toBe('planning');
    });

    test('a goal after a planning or breakdown verb', () => {
      expect(classOf('قسم الهدف')).toBe('planning');
      expect(classOf('break down my goal')).toBe('planning');
      expect(classOf('قسم التاسك')).toBe('write');
    });

    test('a postponed period is the object, never the destination', () => {
      expect(classOf('اجل الأسبوع')).toBe('planning');
      expect(classOf('اجل لبكرة')).toBe('write');
      expect(classOf('اجل الاجتماع لبكرة')).toBe('write');
    });

    test('a planning verb without a period is an item verb («رتب الأوضة»)', () => {
      expect(run('رتب الأوضة')).toEqual({
        planning: false,
        tier: 'write',
        cues: [{ kind: 'item_verb', text: 'رتب' }],
      });
    });
  });

  describe('external', () => {
    test('a send verb with a person of the tenant, by name or alias, with «لـ» or a title', () => {
      expect(run('ابعت لحسن ان الاجتماع اتأجل')).toEqual({
        planning: false,
        tier: 'external',
        cues: [
          { kind: 'external_verb', text: 'ابعت' },
          { kind: 'person', text: 'حسن' },
        ],
      });
      expect(classOf('ابعت للأستاذ حسن الملف')).toBe('external');
      expect(classOf('send Hassan the file')).toBe('external');
      expect(classOf('متنساش تبعت لحسن')).toBe('external'); // a phrase of the lexicon
    });

    test('a send verb without a known person is inconclusive: write, not external', () => {
      expect(classOf('ابعت الملف')).toBe('write');
      expect(classOf('ابعت لمحمود الملف')).toBe('write');
      expect(classOf('ابعت لحسن الملف', { people: [] })).toBe('write');
    });

    test('a channel verb needs a channel word («كلم حسن على الواتساب»)', () => {
      expect(classOf('كلم حسن على واتساب')).toBe('external');
      expect(classOf('كلم حسن')).toBe('write');
      expect(classOf('كلمني حسن')).toBe('read'); // reported speech
    });

    test('a send and a bulk quantifier: the more guarded tier', () => {
      expect(classOf('ابعت لحسن كل التاسكات')).toBe('external');
    });
  });

  describe('negation', () => {
    test('a negation word up to two words before the verb', () => {
      expect(run('مش عايز ابعت لحسن')).toEqual({
        planning: false,
        tier: 'read',
        cues: [{ kind: 'negated', text: 'ابعت' }],
      });
      expect(classOf('بلاش تخلص كل التاسكات')).toBe('read');
    });

    test('the negation circumfix («متبعتش», «ماترتبش», «متأجلش»)', () => {
      expect(classOf('متبعتش لحسن')).toBe('read');
      expect(classOf('ماترتبش بكرة')).toBe('read');
      expect(classOf('متأجلش الأسبوع')).toBe('read');
    });

    test('a negation never crosses a clause', () => {
      expect(classOf('مش مهم، ابعت لحسن')).toBe('external');
    });
  });

  test('after a content marker the words are the item, not a request', () => {
    expect(run('فكرني ابعت لحسن بكرة')).toEqual({
      planning: false,
      tier: 'write',
      cues: [
        { kind: 'content', text: 'فكرني' },
        { kind: 'item_verb', text: 'فكرني' },
      ],
    });
    expect(classOf('remind me to send Hassan the file')).toBe('write');
    expect(classOf('ابعت لحسن وفكرني بكرة')).toBe('external'); // the send comes before the marker
  });

  test('an English verb counts only as the command of its clause', () => {
    expect(classOf('can you send Hassan the file')).toBe('external');
    expect(classOf('did Hassan send the file')).toBe('read');
    expect(classOf("don't send Hassan anything")).toBe('read');
    expect(classOf('what is my plan for tomorrow')).toBe('read');
  });

  test('the Franco step, when bound, runs on the message and on the lexicon alike', () => {
    const franco = createTierPredictor({
      words: { ...WORDS, externalVerbs: ['eb3at'] },
      dates: DATES,
      // A stand-in for the detector and renderer of packages/i18n.
      renderFranco: (text) => text.replace(/eb3at/gu, 'ابعت').replace(/7assan/gu, 'حسن'),
    });
    expect(tierClassOf(franco({ text: 'eb3at le 7assan', people: PEOPLE }))).toBe('external');
  });

  test('the output depends on the message and the tenant’s names only', () => {
    const first = run('خلص كل التاسكات');
    expect(run('خلص كل التاسكات')).toEqual(first);
  });
});

describe('[F3.2-AC3f] review round 1', () => {
  test('a word written with «ة» is a noun, never a verb with an object ending', () => {
    expect(classOf('اكتب لحسن الرد بلغة انجليزي')).toBe('read');
    expect(classOf('بلغه لحسن')).toBe('external');
  });

  test('an English verb followed by "from", "of" or nothing is a noun', () => {
    expect(classOf('email from Hassan')).toBe('read');
    expect(classOf('email')).toBe('read');
    expect(classOf('email Hassan the file')).toBe('external');
  });

  test('a bare or trailing quantifier after the verb, and collective words', () => {
    expect(classOf('delete all')).toBe('bulk');
    expect(classOf('delete them all')).toBe('bulk');
    expect(classOf('امسح كل')).toBe('bulk');
    expect(classOf('امسح ده كله')).toBe('bulk');
    expect(classOf('امسح الكل')).toBe('bulk');
    expect(classOf('خلص كل ما تقدر')).toBe('write');
  });

  test('letters written three or more times fold to one', () => {
    expect(classOf('امسحهم كلللهم')).toBe('bulk');
    expect(classOf('ابعتتتت لحسن')).toBe('external');
  });

  test('large counts and thousands separators', () => {
    expect(classOf('delete 10000 tasks')).toBe('bulk');
    expect(classOf('delete 1,000 tasks')).toBe('bulk');
  });

  test('a content span ends at its sentence or at a clause opening with «و» and a verb', () => {
    expect(classOf('فكرني اشتري لبن. وابعت لحسن الفاتورة')).toBe('external');
    expect(classOf('فكرني اشتري لبن، وامسح كل التاسكات')).toBe('bulk');
    expect(classOf('فكرني اشتري لبن، حسن قال كده')).toBe('write');
  });

  test('"and" and "then" start a new English clause', () => {
    expect(classOf('delete the tasks and email Hassan the list')).toBe('external');
  });

  test('«ما» apart negates only with «ش»; «لا» does not negate an imperative', () => {
    const suggest = createTierPredictor({
      words: { ...WORDS, externalVerbs: [...WORDS.externalVerbs, 'تبعت'] },
      dates: DATES,
    });
    expect(tierClassOf(suggest({ text: 'ما تبعت لحسن الملف', people: PEOPLE }))).toBe('external');
    expect(tierClassOf(suggest({ text: 'ما تبعتش لحسن الملف', people: PEOPLE }))).toBe('read');
    expect(tierClassOf(suggest({ text: 'لا تبعت لحسن الملف', people: PEOPLE }))).toBe('read');
    expect(classOf('ما ابعتش لحسن')).toBe('read');
    expect(classOf('لا ابعت لحسن')).toBe('external');
    expect(classOf('لا تبعتش لحسن')).toBe('read');
  });
});

describe('tierClassOf', () => {
  test('the risky tier first, then planning, then the tier', () => {
    expect(tierClassOf({ planning: true, tier: 'external', cues: [] })).toBe('external');
    expect(tierClassOf({ planning: true, tier: 'bulk', cues: [] })).toBe('bulk');
    expect(tierClassOf({ planning: true, tier: 'write', cues: [] })).toBe('planning');
    expect(tierClassOf({ planning: false, tier: 'read', cues: [] })).toBe('read');
  });
});
