// SPDX-License-Identifier: AGPL-3.0-only
// The pre-turn tool-tier predictor of E3 F3.2 Behavior 5a (T3.2-19). Before step 1 of an agent turn, code (never a
// model) reads the owner's own typed or dictated message and says whether the turn is a planning turn and which tool
// tier it will likely need: F3.1 Behavior 2a rules 1–2 pick the deep chain from it, and the `external` class is the
// tainted-turn unlock of 02 §9.3.1 (T3 row). It reads nothing else: not pasted, dropped, shared or attached parts
// (F3.1 Behavior 1a), not history, not tool results, so injected text cannot steer it. It is a cost and safety
// heuristic only: the executor's `risk(input, ctx)` still decides every call, so a miss costs a cheaper tier, never a
// confirmation. Pure and synchronous. The words are data in `packages/i18n` (`AGENT_CUES`) and the Franco step is the
// detector of `packages/i18n`, since core imports no other package (02 §1 rule 1): `@dawwen/pipeline` binds them
// (`predictTurnTier`).
import { matchVocabulary, type VocabularyWorkspace } from '../routing/vocabulary.js';
import { normalizeMention } from '../text/mention.js';
import { prepassArabic } from '../text/prepass.js';
import type { DateFact, DateScanner } from '../time/date-lexicon.js';
import { type AgentRisk, BULK_THRESHOLD, maxAgentRisk } from './risk.js';

/**
 * The cue lexicons of Behavior 5a (ar/en/Franco), one form per entry; an entry of several words is a phrase. Forms are
 * compared after `normalizeArabic` and the Egyptian spelling fold, the same way as the message, so «أجّل» and «اجل»,
 * «عشرة» and «10» are one form.
 */
export interface AgentCueWords {
  /** كل، جميع، all, every, kol: a bulk quantifier before a plural or collective object. */
  readonly bulkQuantifiers: readonly string[];
  /** A quantifier with its pronoun, the object in itself: كلهم، كلها، everything, kolohom. */
  readonly collectiveWords: readonly string[];
  /** Objects after a quantifier that stand for many items without an item noun: «كل اللي»، "all of them". */
  readonly collectiveObjects: readonly string[];
  /** Item nouns, singular and plural, without «الـ» or a possessive ending: تاسك، تاسكات، مهام، حاجة، tasks. */
  readonly itemNouns: readonly string[];
  /** Words between a quantifier or a count and its object: my, the, of, بتاعة. */
  readonly quantifierFillers: readonly string[];
  /** Imperative item verbs (the `write` class): ضيف، خلّص، امسح، add, mark, delete. */
  readonly itemVerbs: readonly string[];
  /**
   * A reminder or an item to create, whose words after it are the item's content, not a request: «فكرني أبعت لحسن» is
   * a reminder (`write`), not a send. The content runs to the end of the sentence, or to a later clause that opens
   * with «و» and a verb («فكرني أشتري لبن، وامسح …»); its words are left out of the other cues.
   */
  readonly contentMarkers: readonly string[];
  /** Planning verbs on a period or a goal: رتّب، رتّبلي، خطّط، نظّم، plan, reschedule. */
  readonly planningVerbs: readonly string[];
  /** Planning only with the period as their object, never a destination: «أجّل الأسبوع», not «أجّل الاجتماع لبكرة». */
  readonly postponeVerbs: readonly string[];
  /** Planning only on a goal: «قسّم الهدف», "break down my goal". */
  readonly breakdownVerbs: readonly string[];
  /** Periods the date lexicon lacks or that English says alone: يومي، week, weekend. */
  readonly periodWords: readonly string[];
  readonly goalWords: readonly string[];
  /** Words between a planning verb and its period or goal: لي، my, the, جدول. */
  readonly planningFillers: readonly string[];
  /** Move verbs: with a workspace other than the conversation's, the move is cross-workspace (`bulk`). */
  readonly moveVerbs: readonly string[];
  /** The external-action lexicon of 03-ai §7.3: ابعت، ابعتله، أرسل، send, email, text (with a person). */
  readonly externalVerbs: readonly string[];
  /** Verbs that send only with a channel word: «كلّم … على واتساب». */
  readonly channelVerbs: readonly string[];
  readonly channelWords: readonly string[];
  /** Words that negate the verb after them (up to two words before it): مش، بلاش، don't, never. */
  readonly negation: readonly string[];
  /**
   * Words that negate only a verb that is not an imperative: «لا تبعت» is "don't send", but «لا ابعت لحسن» is "no — send
   * it to Hassan".
   */
  readonly prohibitives: readonly string[];
  /**
   * The «ما» of the circumfix written apart: it negates only a verb that ends in «ش» («ما تبعتش»). Without the «ش» it is
   * a suggestion: «ما تبعت لحسن الملف» is "go ahead and send Hassan the file".
   */
  readonly circumfixOpeners: readonly string[];
  /** English words that start a new clause inside a sentence: and, then. */
  readonly clauseWords: readonly string[];
  /**
   * Words after an English verb that make it a noun: "email from Hassan", "text of the contract". An English verb also
   * needs a word after it: "ping?" alone is no command.
   */
  readonly nounMarkers: readonly string[];
  /**
   * Words an English command may start with before its verb: please, can you, let's. An English verb counts only as
   * the first word of its clause after these, so "what did Hassan text me" or "my plan for today" is no command.
   */
  readonly leadingFillers: readonly string[];
}

/** A person of the tenant: the name and every alias spelling of it (`entity_aliases`, F2.6), Arabic, Latin or Franco. */
export interface TierPerson {
  readonly id: string;
  readonly names: readonly string[];
}

/** A workspace: its name and alias spellings. */
export interface TierWorkspace {
  readonly id: string;
  readonly names: readonly string[];
}

export interface PredictTierInput {
  /**
   * The owner's current typed or dictated message only (F3.1 Behavior 1a). Never a pasted, dropped, shared or
   * attached part, a tool result or history.
   */
  readonly text: string;
  readonly people?: readonly TierPerson[];
  readonly workspaces?: readonly TierWorkspace[];
  /** The conversation's workspace, when it has one: a move naming another workspace is cross-workspace. */
  readonly conversationWorkspaceId?: string | null;
}

export type TierCueKind =
  | 'bulk_quantifier'
  | 'bulk_collective'
  | 'bulk_count'
  | 'cross_workspace'
  | 'planning_verb'
  | 'period'
  | 'goal'
  | 'external_verb'
  | 'channel'
  | 'person'
  | 'move_verb'
  | 'item_verb'
  | 'content'
  | 'negated'
  | 'recurrence';

/** One piece of evidence, for the turn log and the eval report. `text` is the folded words that matched. */
export interface TierCue {
  readonly kind: TierCueKind;
  readonly text: string;
}

export interface TierPrediction {
  /** Rule 1 of F3.1 Behavior 2a: a planning verb on a period or a goal. */
  readonly planning: boolean;
  readonly tier: AgentRisk;
  readonly cues: readonly TierCue[];
}

/** The class of a prediction in the table tests and the escalation report: the risky tier first, then planning. */
export type TierClass = AgentRisk | 'planning';

export const tierClassOf = ({ planning, tier }: TierPrediction): TierClass =>
  tier === 'external' || tier === 'bulk' || !planning ? tier : 'planning';

export interface TierPredictorDeps {
  readonly words: AgentCueWords;
  /** The Egyptian date scanner (`createDateScanner`): its tokenizer, periods and the recurrence look-alike. */
  readonly dates: DateScanner;
  /**
   * The Franco step of the F2.2 pre-pass (Behavior 2a), run after `prepassArabic`: the detector lives in
   * `packages/i18n`, so the caller binds it. Without it Franco stays Latin and only the Franco forms of the lexicon
   * match.
   */
  readonly renderFranco?: (text: string, input: PredictTierInput) => string;
}

/** Sentences: a content span («فكرني …») ends with its sentence. */
const SENTENCE_BREAK = /[!?؟\n]+|\.(?=\s|$)/u;
/** Clauses: a command's verb is looked for from the start of its clause, and a negation never crosses one. */
const CLAUSE_BREAK = /[،,;؛:()«»"]+/u;
const CURLY_APOSTROPHE = /[\u2018\u2019\u02BC]/gu;
/** A thousands separator between digits ("1,000", «١٬٠٠٠»): not a clause break. */
const DIGIT_GROUP = /(\d)[,\u066C](?=\d{3}(?!\d))/gu;
/** A letter written three or more times: «كلللهم» → «كلهم», "alllll" → "all". */
const ELONGATED_ARABIC = /((?=\p{L})\p{Script=Arabic})\1{2,}/gu;
const ELONGATED_LATIN = /(\p{Script=Latin})\1{2,}/gu;
const LATIN_VERB = /^[a-z][a-z'-]*$/u;
/** An Arabic word written with a final «ة»: a noun, whatever it folds to («فكرة» → «فكره», «بلغة» → «بلغه»). */
const TAA_MARBUTA_WORD = /\p{Script=Arabic}+ة(?!\p{L})/gu;
const NUMBER = /^\d{1,9}$/u;
/** The Egyptian negation circumfix: «متبعتش», «ماترتبش», «متأجلش». */
const CIRCUMFIX = /^ما?(.{2,})ش$/u;
/** The date facts that name a period to plan: a day, a weekday, a week or a month. */
const PERIOD_FACTS = new Set<DateFact['field']>([
  'anchor',
  'weekday',
  'week',
  'month',
  'week_part',
  'month_part',
]);
/**
 * How far after a quantifier or a count its object may be, in words that are not fillers: «كل التاسكات المتأخرة», "all
 * overdue tasks", but not «كل ما تخلص تاسك» (whenever you finish a task).
 */
const OBJECT_WINDOW = 2;
const FILLER_WINDOW = 2;

/** The longest phrase of a lexicon at a word, whose first word may be given in another form (a clitic removed). */
class Phrases {
  private readonly byFirst = new Map<string, (readonly string[])[]>();

  constructor(forms: readonly string[], keysOf: (text: string) => string[]) {
    for (const form of forms) {
      const keys = keysOf(form);
      const [first] = keys;
      if (first === undefined) continue;
      const list = this.byFirst.get(first) ?? [];
      list.push(keys);
      this.byFirst.set(first, list);
    }
    for (const list of this.byFirst.values()) list.sort((a, b) => b.length - a.length);
  }

  /** The number of words of the longest phrase at `words[at]`, read as `first`; 0 when none starts there. */
  lengthAt(words: readonly string[], at: number, first = words[at]): number {
    for (const phrase of (first === undefined ? undefined : this.byFirst.get(first)) ?? []) {
      if (phrase.every((key, offset) => offset === 0 || words[at + offset] === key))
        return phrase.length;
    }
    return 0;
  }

  /** `lengthAt` for the first of `firsts` that starts a phrase. */
  firstAt(words: readonly string[], at: number, firsts: readonly string[]): number {
    for (const first of firsts) {
      const length = this.lengthAt(words, at, first);
      if (length > 0) return length;
    }
    return 0;
  }
}

const ARABIC_LETTER = /^[\u0621-\u064A]/u;

/** A word without the conjunction «و»/«ف» glued on it: «وابعت», «فخلص». */
function withoutConjunction(word: string): string[] {
  return ARABIC_LETTER.test(word) && /^[وف]/u.test(word) && word.length > 3
    ? [word, word.slice(1)]
    : [word];
}

/**
 * Third-person object endings of an imperative: «امسحهم», «ابعتله», «خلصها». First-person ones stay («ابعتلي» is "send
 * me", «فكرني» "remind me"): they change who the action is for.
 */
const OBJECT_SUFFIXES = ['لهم', 'لها', 'له', 'لو', 'هم', 'ها', 'ه'] as const;

/**
 * The forms a verb may take in the message: as written, without «و», the second-person future («هتبعت») and without a
 * third-person object ending.
 */
function verbForms(word: string): string[] {
  const forms = new Set<string>();
  for (const form of withoutConjunction(word)) {
    const future = /^[هح]ت(.{2,})$/u.exec(form)?.[1];
    for (const verb of future ? [form, future, `ا${future}`] : [form]) {
      forms.add(verb);
      const suffix = ARABIC_LETTER.test(verb)
        ? OBJECT_SUFFIXES.find(
            (ending) => verb.endsWith(ending) && verb.length - ending.length >= 2,
          )
        : undefined;
      if (suffix) forms.add(verb.slice(0, -suffix.length));
    }
  }
  return [...forms];
}

/** The verb inside a negation circumfix: «متبعتش» → «تبعت», «بعت», «ابعت». */
function negatedForms(word: string): string[] {
  const inner = CIRCUMFIX.exec(word)?.[1];
  if (!inner) return [];
  const bare = /^[تين]/u.test(inner) && inner.length > 2 ? inner.slice(1) : inner;
  return [...new Set([inner, bare, `ا${bare}`])];
}

const ARTICLE_PREFIXES = ['وبال', 'وال', 'بال', 'عال', 'لل', 'ال', 'ل', 'ب'] as const;
const POSSESSIVE_SUFFIXES = ['كم', 'هم', 'ها', 'نا', 'ي', 'ك', 'ه'] as const;

/**
 * The forms a noun may take: without «و», «الـ», «لـ», «بـ» («للتاسكات» → «تاسكات») and, unless `possessive` is false,
 * a possessive ending («مهامي»). A quantifier keeps its ending: «كلهم» is a collective word, not «كل».
 */
function nounForms(word: string, possessive = true): string[] {
  const forms = new Set(withoutConjunction(word));
  if (ARABIC_LETTER.test(word)) {
    for (const form of [...forms]) {
      for (const prefix of ARTICLE_PREFIXES) {
        if (form.startsWith(prefix) && form.length - prefix.length >= 2) {
          // «للتاسكات» is «لـ» + «التاسكات»: «لل» leaves the noun, and the article is gone with it.
          forms.add(form.slice(prefix.length));
        }
      }
    }
    for (const form of possessive ? [...forms] : []) {
      for (const suffix of POSSESSIVE_SUFFIXES) {
        if (form.endsWith(suffix) && form.length - suffix.length >= 3)
          forms.add(form.slice(0, -suffix.length));
      }
    }
  }
  return [...forms];
}

/** The first word of a person mention without «لـ»/«و» («لحسن», «لمدام سلوى»); «للأستاذ» keeps its article. */
function mentionForms(word: string): string[] {
  const forms = new Set(withoutConjunction(word));
  for (const form of [...forms]) {
    if (!ARABIC_LETTER.test(form)) continue;
    if (form.startsWith('لل') && form.length > 3) forms.add(`ا${form.slice(1)}`);
    else if (form.startsWith('ل') && form.length > 2) forms.add(form.slice(1));
  }
  return [...forms];
}

/** How a planning verb takes its object: a period or a goal; a period only as the object; a goal only. */
type PlanningKind = 'plan' | 'postpone' | 'breakdown';

interface VerbHit {
  readonly length: number;
  readonly negated: boolean;
}

/**
 * Builds the predictor of F3.2 Behavior 5a over its words. The lexicons are folded once here, so a call costs a few
 * passes over the words of one message.
 */
export function createTierPredictor(
  deps: TierPredictorDeps,
): (input: PredictTierInput) => TierPrediction {
  const { words: cue, dates } = deps;
  /** The pre-pass of the message (with its Franco step), so a lexicon form and the message fold the same way. */
  const prepare = (text: string, input: PredictTierInput): string => {
    const clean = prepassArabic(
      text
        .replace(CURLY_APOSTROPHE, "'")
        .replace(DIGIT_GROUP, '$1')
        .replace(ELONGATED_ARABIC, '$1')
        .replace(ELONGATED_LATIN, '$1$1'),
    );
    return deps.renderFranco ? deps.renderFranco(clean, input) : clean;
  };
  // A Franco form of the lexicon is rendered like the message: "5alles" is «خلس» on both sides.
  const keysOf = (form: string): string[] => dates.keysOf(prepare(form, { text: form }));
  const phrases = (forms: readonly string[]) => new Phrases(forms, keysOf);
  const lex = {
    quantifiers: phrases(cue.bulkQuantifiers),
    collective: phrases(cue.collectiveWords),
    collectiveObjects: phrases(cue.collectiveObjects),
    nouns: phrases(cue.itemNouns),
    itemVerbs: phrases(cue.itemVerbs),
    content: phrases(cue.contentMarkers),
    planning: phrases(cue.planningVerbs),
    postpone: phrases(cue.postponeVerbs),
    breakdown: phrases(cue.breakdownVerbs),
    periods: phrases(cue.periodWords),
    goals: phrases(cue.goalWords),
    move: phrases(cue.moveVerbs),
    external: phrases(cue.externalVerbs),
    channelVerbs: phrases(cue.channelVerbs),
    channels: phrases(cue.channelWords),
  };
  const keySet = (forms: readonly string[]) => new Set(forms.flatMap(keysOf));
  const negation = keySet(cue.negation);
  const prohibitives = keySet(cue.prohibitives);
  const circumfixOpeners = keySet(cue.circumfixOpeners);
  const clauseWords = keySet(cue.clauseWords);
  const nounMarkers = keySet(cue.nounMarkers);
  const leading = keySet(cue.leadingFillers);
  const quantifierFillers = keySet(cue.quantifierFillers);
  const planningFillers = keySet(cue.planningFillers);
  const destinations = keySet(['to', 'till', 'until', 'for', 'into', 'لحد', 'لغاية']);

  /** The verb lexicons, most guarded first: a word that is in two of them counts for the first. */
  const verbs: readonly (readonly [Phrases, TierCueKind, PlanningKind | null])[] = [
    [lex.external, 'external_verb', null],
    [lex.channelVerbs, 'external_verb', null],
    [lex.planning, 'planning_verb', 'plan'],
    [lex.postpone, 'planning_verb', 'postpone'],
    [lex.breakdown, 'planning_verb', 'breakdown'],
    [lex.move, 'move_verb', null],
    [lex.itemVerbs, 'item_verb', null],
  ];

  /** A negation up to two words before the verb; «لا» only before a verb that is not an imperative («لا تبعت»). */
  const negatedBefore = (words: readonly string[], at: number): boolean => {
    const imperative = (words[at] as string).startsWith('ا');
    return [words[at - 1], words[at - 2]].some(
      (word) =>
        word !== undefined && (negation.has(word) || (prohibitives.has(word) && !imperative)),
    );
  };

  /** An English verb is a command: first in its clause after the fillers, then an object, not "from"/"of". */
  const isCommand = (words: readonly string[], at: number, length: number): boolean => {
    const next = words[at + length];
    return (
      words.slice(0, at).every((before) => leading.has(before)) &&
      next !== undefined &&
      !nounMarkers.has(next)
    );
  };

  /** A verb of `lexicon` at `words[at]`, negated or not; an English one only as the clause's command. */
  function verbAt(
    lexicon: Phrases,
    words: readonly string[],
    at: number,
    nouns: ReadonlySet<string>,
  ): VerbHit | null {
    const word = words[at] as string;
    if (nouns.has(word)) return null;
    const length = lexicon.firstAt(words, at, verbForms(word));
    if (length > 0) {
      if (LATIN_VERB.test(word) && !isCommand(words, at, length)) return null;
      return { length, negated: negatedBefore(words, at) };
    }
    // «متبعتش», or «ما تبعتش» with the «ما» apart.
    const opened = circumfixOpeners.has(words[at - 1] ?? '') ? negatedForms(`م${word}`) : [];
    const negatedLength = lexicon.firstAt(words, at, [...negatedForms(word), ...opened]);
    return negatedLength > 0 ? { length: negatedLength, negated: true } : null;
  }

  /** A content marker in `words`: where it starts and how many words it has. */
  function contentMarkerIn(words: readonly string[]): { at: number; length: number } | null {
    for (let at = 0; at < words.length; at += 1) {
      const length = lex.content.firstAt(words, at, verbForms(words[at] as string));
      if (length > 0) return { at, length };
    }
    return null;
  }

  /** A clause that opens with «و» and a verb («وامسح», «وابعت»): a new request after a content span. */
  const opensWithConjoinedVerb = (words: readonly string[]): boolean => {
    const first = words[0];
    return (
      first !== undefined &&
      /^[وف]/u.test(first) &&
      verbs.some(([lexicon]) => lexicon.firstAt(words, 0, verbForms(first)) > 0)
    );
  };

  /** Splits a clause at "and" and "then", so an English command after them starts its own clause. */
  function splitAtClauseWords(words: readonly string[]): string[][] {
    const parts: string[][] = [[]];
    for (const word of words) {
      if (clauseWords.has(word)) parts.push([]);
      else (parts[parts.length - 1] as string[]).push(word);
    }
    return parts.filter((part) => part.length > 0);
  }

  /** The index of the first word after `from` that is not one of `fillers`, looking past at most two of them. */
  function skip(words: readonly string[], from: number, fillers: ReadonlySet<string>): number {
    let at = from;
    while (at < words.length && at - from < FILLER_WINDOW && fillers.has(words[at] as string))
      at += 1;
    return at;
  }

  /** A period or a goal as the object of a planning verb ending at `from`. */
  function planningObject(
    words: readonly string[],
    from: number,
    kind: PlanningKind,
  ): TierCue | null {
    const at = skip(words, from, planningFillers);
    const word = words[at];
    if (word === undefined) return null;
    const goal = lex.goals.firstAt(words, at, nounForms(word));
    if (goal > 0) return { kind: 'goal', text: words.slice(at, at + goal).join(' ') };
    if (kind === 'breakdown') return null;
    // A postponed period is the object («أجّل الأسبوع»), not where an item goes («أجّل الاجتماع لبكرة»).
    if (kind === 'postpone' && (destinations.has(words[at - 1] ?? '') || /^ل/u.test(word)))
      return null;
    const period = lex.periods.firstAt(words, at, nounForms(word));
    if (period > 0) return { kind: 'period', text: words.slice(at, at + period).join(' ') };
    const [mention] = dates.findDateMentions(words.slice(at, at + 4).join(' '));
    if (
      mention?.start === 0 &&
      mention.tokens.some((token) => token.facts.some((fact) => PERIOD_FACTS.has(fact.field)))
    )
      return { kind: 'period', text: mention.text };
    return null;
  }

  /** An item noun or a collective object up to two words after a quantifier or a count ending at `from`. */
  function bulkObject(words: readonly string[], from: number): string | null {
    let seen = 0;
    for (let at = from; at < words.length && seen < OBJECT_WINDOW; at += 1) {
      const word = words[at] as string;
      if (quantifierFillers.has(word)) continue;
      seen += 1;
      const forms = nounForms(word);
      if (
        lex.nouns.firstAt(words, at, forms) > 0 ||
        lex.collectiveObjects.firstAt(words, at, forms) > 0
      )
        return word;
    }
    return null;
  }

  return function predictTier(input: PredictTierInput): TierPrediction {
    const cues: TierCue[] = [];
    let text = prepare(input.text, input);
    // Words the owner wrote with «ة» are nouns: they never read as a verb with an object ending.
    const nouns = new Set((text.match(TAA_MARBUTA_WORD) ?? []).flatMap(dates.keysOf));

    // «كل يوم الصبح», «every Monday»: a repeat, not a bulk quantifier (Behavior 5a look-alike).
    for (const mention of dates.findDateMentions(text)) {
      if (mention.tokens.some((token) => token.facts.some((fact) => fact.field === 'recurrence'))) {
        cues.push({ kind: 'recurrence', text: mention.text });
        text = `${text.slice(0, mention.start)}${' '.repeat(mention.end - mention.start)}${text.slice(mention.end)}`;
      }
    }

    // The clauses, without content spans: after «فكرني» or «ضيف تاسك» the words are the item, not a request, up to the
    // end of the sentence or a later clause that opens with «و» and a verb.
    const clauses: string[][] = [];
    let content = false;
    for (const sentence of text.split(SENTENCE_BREAK)) {
      let inContent = false;
      for (const clause of sentence.split(CLAUSE_BREAK)) {
        const words = dates.keysOf(clause);
        if (words.length === 0 || (inContent && !opensWithConjoinedVerb(words))) continue;
        const marker = contentMarkerIn(words);
        inContent = marker !== null;
        if (marker) {
          content = true;
          const end = marker.at + marker.length;
          cues.push({ kind: 'content', text: words.slice(marker.at, end).join(' ') });
          clauses.push(...splitAtClauseWords(words.slice(0, end)));
        } else {
          clauses.push(...splitAtClauseWords(words));
        }
      }
    }

    let action = content;
    let external = false;
    let channelVerb = false;
    let move = false;
    let planning = false;
    let bulk = false;

    for (const words of clauses) {
      let verbEnd = -1;
      for (let at = 0; at < words.length; at += 1) {
        const word = words[at] as string;

        let verbLength = 0;
        for (const [lexicon, kind, planKind] of verbs) {
          const hit = verbAt(lexicon, words, at, nouns);
          if (!hit) continue;
          const matched = words.slice(at, at + hit.length).join(' ');
          verbLength = hit.length;
          if (hit.negated) {
            cues.push({ kind: 'negated', text: matched });
            break;
          }
          action = true;
          verbEnd = at + hit.length;
          if (planKind) {
            const object = planningObject(words, at + hit.length, planKind);
            // «رتّب الأوضة»: no period or goal, so a task to tidy the room, an item verb.
            if (object) planning = true;
            cues.push(
              { kind: object ? kind : 'item_verb', text: matched },
              ...(object ? [object] : []),
            );
            break;
          }
          cues.push({ kind, text: matched });
          if (lexicon === lex.external) external = true;
          if (lexicon === lex.channelVerbs) channelVerb = true;
          if (lexicon === lex.move) move = true;
          break;
        }
        if (verbLength > 0) {
          at += verbLength - 1;
          continue;
        }

        if (lex.collective.firstAt(words, at, nounForms(word, false)) > 0) {
          bulk = true;
          cues.push({ kind: 'bulk_collective', text: word });
          continue;
        }
        const quantifier = lex.quantifiers.firstAt(words, at, nounForms(word, false));
        if (quantifier > 0) {
          const object = bulkObject(words, at + quantifier);
          const matched = words.slice(at, at + quantifier).join(' ');
          if (object !== null) {
            bulk = true;
            cues.push({ kind: 'bulk_quantifier', text: `${matched} ${object}` });
          } else if (
            (verbEnd === at ||
              lex.collectiveObjects.firstAt(words, at - 1, [words[at - 1] ?? '']) > 0) &&
            (LATIN_VERB.test(word) || at + quantifier === words.length)
          ) {
            // A bare quantifier right after the verb or its pronoun: "delete all", "delete them all", «امسح كل».
            bulk = true;
            cues.push({ kind: 'bulk_collective', text: matched });
          }
          continue;
        }
        if (NUMBER.test(word) && Number(word) > BULK_THRESHOLD) {
          const object = bulkObject(words, at + 1);
          if (object !== null) {
            bulk = true;
            cues.push({ kind: 'bulk_count', text: `${word} ${object}` });
          }
        }
      }
    }

    const all = clauses.flat();
    const channel = channelVerb
      ? all.find((word, at) => lex.channels.firstAt(all, at, nounForms(word)) > 0)
      : undefined;
    if (channel) cues.push({ kind: 'channel', text: channel });
    const person = (external || channel !== undefined) && findPerson(clauses, input.people ?? []);
    if (person) cues.push({ kind: 'person', text: person });

    const cross =
      move &&
      crossWorkspace(clauses, input.workspaces ?? [], input.conversationWorkspaceId ?? null);
    if (cross) cues.push({ kind: 'cross_workspace', text: cross });

    let tier: AgentRisk = action ? 'write' : 'read';
    if (action && (bulk || cross)) tier = maxAgentRisk(tier, 'bulk');
    // Inconclusive (a send verb without a known person) is not `external`: the tainted unlock stays off.
    if (person) tier = maxAgentRisk(tier, 'external');
    return { planning, tier, cues };
  };
}

/** The first person of the tenant the clauses name, by the F2.6 mention keys; the matched words, or null. */
function findPerson(
  clauses: readonly (readonly string[])[],
  people: readonly TierPerson[],
): string | null {
  const keys = new Set<string>();
  let longest = 1;
  for (const { names } of people) {
    for (const name of names) {
      for (const key of normalizeMention(name).keys) keys.add(key);
      longest = Math.max(longest, Math.min(4, name.trim().split(/\s+/u).length + 1));
    }
  }
  if (keys.size === 0) return null;
  for (const words of clauses) {
    for (let at = 0; at < words.length; at += 1) {
      for (const first of mentionForms(words[at] as string)) {
        for (let length = 1; length <= longest && at + length <= words.length; length += 1) {
          const mention = [first, ...words.slice(at + 1, at + length)].join(' ');
          if (normalizeMention(mention).keys.some((key) => keys.has(key))) return mention;
        }
      }
    }
  }
  return null;
}

/** A workspace other than the conversation's that the clauses name; its matched name, or null. */
function crossWorkspace(
  clauses: readonly (readonly string[])[],
  workspaces: readonly TierWorkspace[],
  conversation: string | null,
): string | null {
  if (conversation === null) return null;
  const others: VocabularyWorkspace[] = workspaces
    .filter(({ id }) => id !== conversation)
    .map(({ id, names }) => ({
      id,
      vocabulary: names.map((name) => ({ term: name, variants: [], kind: 'place' as const })),
    }));
  if (others.length === 0) return null;
  for (const words of clauses) {
    // «لشركة», «للمطعم»: the destination's «لـ» is not part of the name.
    const bare = words.map((word) =>
      /^ل[^ل]/u.test(word) && word.length > 3 ? word.slice(1) : word,
    );
    const [hit] = [
      ...matchVocabulary(words.join(' '), others),
      ...matchVocabulary(bare.join(' '), others),
    ];
    if (hit) return hit.term;
  }
  return null;
}
