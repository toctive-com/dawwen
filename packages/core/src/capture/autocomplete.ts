// SPDX-License-Identifier: AGPL-3.0-only
// Local autocomplete of the quick-capture sheet (E1 F1.3 "Autocomplete", AC 3): `#tag`, `@person` and the workspace
// pill, matched on the device against what it holds, offline. Names, alternative names and aliases are compared after
// the Arabic fold (`normalizeArabic`), as person names (`normalizePersonName`) and by sound (`consonantSigns`, so Franco
// "7assan" finds «حسن»). Pure: the caller reads the rows and keeps the index for as long as they do not change.
import { ALIASED_TABLES, aliasTextsOf } from '../aliases.js';
import { normalizeArabic } from '../text/normalize.js';
import { normalizePersonName } from '../text/person-name.js';
import { consonantSigns } from '../text/search.js';
import { cachedByText } from '../text/text-cache.js';

export type AutocompleteKind = 'tag' | 'person' | 'workspace';

/** Better first: the whole name, the start of a name or of one of its words, then a near spelling or sound. */
export type AutocompleteTier = 'exact' | 'prefix' | 'fuzzy';

/** One thing that can be suggested. */
export interface AutocompleteEntity {
  kind: AutocompleteKind;
  id: string;
  /** What the suggestion shows: `display_name` or `name`. */
  name: string;
  /** Its other names (`name_alt`, live aliases, a kunya), as written. */
  otherNames: readonly string[];
  /**
   * Where it may be suggested. Empty: in every scope (a tenant-wide tag, a person linked to no business, a workspace).
   * Otherwise the workspaces it belongs to (a tag's workspace, a person's linked businesses).
   */
  workspaceIds: readonly string[];
  /** The last time it was used or met, ISO: breaks ties, recent first. */
  recentAt: string | null;
}

export interface AutocompleteSuggestion {
  entity: AutocompleteEntity;
  tier: AutocompleteTier;
  /** The name that matched: `entity.name`, or an other name the UI may show next to it ("حسن · 7assan"). */
  matched: string;
  /**
   * The query is the whole of that name, or of its words from one on, not only their start: always for `exact`, never
   * for `prefix`; for `fuzzy`, when it sounds like all of it ("mat3am" and «المطعم», not «مطعم التجمع»).
   */
  whole: boolean;
}

/**
 * One searchable string of a name: a whole fold (`place` 0, the start of the name) or the fold from a later word on
 * (`place` 1). The keys of a kind are sorted, so the keys that start with the query are one range, found by bisection.
 */
interface Key {
  key: string;
  entity: number;
  /** 0: the main name; more: an other name. */
  name: number;
  place: 0 | 1;
}

interface KindIndex {
  entities: readonly AutocompleteEntity[];
  /** The texts of each entity's names, the main name first. */
  names: readonly (readonly string[])[];
  /** Whole folds of every name: exact matches and prefixes from the start. */
  folds: readonly Key[];
  /** Folds from each later word on, and words without their article: prefixes of a later word. */
  laterFolds: readonly Key[];
  /** Consonant signs of a name from each of its words on: matches by sound. */
  sounds: readonly Key[];
}

/** Built once per change of the rows; `suggest` then runs per keystroke. */
export interface AutocompleteIndex {
  readonly byKind: Readonly<Record<AutocompleteKind, KindIndex>>;
}

export const AUTOCOMPLETE_LIMIT = 8;

/** Articles written onto a word: «المكتب», «للمكتب», "elmat3am". A word keeps at least three letters without one. */
const ARTICLES = ['ال', 'لل', 'el', 'al'];
const MIN_REST = 3;

const withoutArticle = (word: string): string | null => {
  const article = ARTICLES.find((a) => word.startsWith(a) && word.length - a.length >= MIN_REST);
  return article ? word.slice(article.length) : null;
};

/**
 * An article said as a word of its own before a name: "el mat3am", "il nour", "the agency", «ال مطعم». The Arabic one
 * written onto the word is dropped by `withoutArticle`; this is the same for the way Franco and English write it.
 */
const SPOKEN_ARTICLES: ReadonlySet<string> = new Set(['el', 'al', 'il', 'the', 'ال']);

/** A folded query without the article word it starts with, when a name follows it. */
const withoutSpokenArticle = (plain: string): string => {
  const space = plain.indexOf(' ');
  if (space < 0 || !SPOKEN_ARTICLES.has(plain.slice(0, space))) return plain;
  return plain.slice(space + 1).trimStart();
};

const LETTER = /[\p{L}\p{N}]/gu;

/**
 * How many letters of a query name something: without its article, as a word ("el", "the") or written on ("ال" of
 * «الم»). «ال», "الـ" and "el" name nothing (0), «م» one letter. A caller that acts on a guess (the agent's
 * `workspaces.switch`) trusts a prefix or a near match only for a query of a few letters.
 */
export function queryLetters(query: string): number {
  const plain = withoutSpokenArticle(plainFold(query.trim()));
  if (SPOKEN_ARTICLES.has(plain)) return 0;
  const article = ARTICLES.find((a) => plain.startsWith(a));
  const rest = article ? plain.slice(article.length) : plain;
  return rest.match(LETTER)?.length ?? 0;
}

/** `_` joins the words of a token ("@حسن_علي"), so it reads as a space here. */
const unjoin = (text: string): string => (text.includes('_') ? text.replace(/_+/gu, ' ') : text);

/** The Arabic fold of a name or query, its `_` read as a space. */
const plainFold = (text: string): string => normalizeArabic(unjoin(text));

/**
 * Whole-name folds: plain and, for a person, as a person's name; each also without the article of its first word.
 * `plain` is the `plainFold` of `text`, when the caller has it already.
 */
function foldsOf(kind: AutocompleteKind, text: string, plain = plainFold(text)): string[] {
  const folds = kind === 'person' ? [plain, normalizePersonName(unjoin(text))] : [plain];
  const out: string[] = [];
  const add = (fold: string) => {
    if (!out.includes(fold)) out.push(fold);
  };
  for (const fold of folds) {
    if (fold === '') continue;
    add(fold);
    const space = fold.indexOf(' ');
    const first = space < 0 ? fold : fold.slice(0, space);
    const bare = withoutArticle(first);
    if (bare) add(bare + fold.slice(first.length));
  }
  return out;
}

/** The folds from each later word on, each also without that word's article. */
function laterFoldsOf(folds: readonly string[]): string[] {
  const out = new Set<string>();
  for (const fold of folds) {
    // From each word after a space on: the rest of the fold, and the same without that word's article.
    for (let space = fold.indexOf(' '); space >= 0; space = fold.indexOf(' ', space + 1)) {
      const rest = fold.slice(space + 1);
      out.add(rest);
      const end = rest.indexOf(' ');
      const word = end < 0 ? rest : rest.slice(0, end);
      const bare = withoutArticle(word);
      if (bare) out.add(bare + rest.slice(word.length));
    }
  }
  for (const fold of folds) out.delete(fold);
  return Array.from(out);
}

/**
 * The consonant signs of the words of a name, from each word on: [from the first word, from the second, …], given its
 * `plainFold`.
 */
function soundsOf(plain: string): string[] {
  const signs = plain.split(' ').map(consonantSigns);
  return signs.map((_, at) => signs.slice(at).join('')).filter(Boolean);
}

/** The keys of one name: they depend only on its text and whether it is a person's. */
interface NameKeys {
  /** `foldsOf`; empty when the name folds to nothing. */
  readonly whole: readonly string[];
  readonly later: readonly string[];
  readonly sounds: readonly string[];
}

function nameKeys(kind: AutocompleteKind, text: string): NameKeys {
  const plain = plainFold(text);
  const whole = foldsOf(kind, text, plain);
  return { whole, later: laterFoldsOf(whole), sounds: soundsOf(plain) };
}

/**
 * Names kept per generation of the key caches: every name of 5,000 people with two other names each, so that building
 * the index again after a change of the rows folds only the names that changed.
 */
const NAME_CACHE_LIMIT = 16_384;
const personNameKeys = cachedByText((text) => nameKeys('person', text), NAME_CACHE_LIMIT);
/** Tags and workspaces fold the same way. */
const otherNameKeys = cachedByText((text) => nameKeys('tag', text), NAME_CACHE_LIMIT);
const keysOf = (kind: AutocompleteKind, text: string): NameKeys =>
  kind === 'person' ? personNameKeys(text) : otherNameKeys(text);

const byKey = (a: Key, b: Key): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

function indexKind(entities: readonly AutocompleteEntity[]): KindIndex {
  const names: string[][] = [];
  const folds: Key[] = [];
  const laterFolds: Key[] = [];
  const sounds: Key[] = [];
  const kept: AutocompleteEntity[] = [];
  for (const entity of entities) {
    const seen = new Set<string>();
    const texts: string[] = [];
    const at = kept.length;
    for (const text of [entity.name, ...entity.otherNames]) {
      const keys = keysOf(entity.kind, text);
      const first = keys.whole[0];
      if (first === undefined || seen.has(first)) continue;
      seen.add(first);
      const name = texts.length;
      texts.push(text);
      for (const key of keys.whole) folds.push({ key, entity: at, name, place: 0 });
      for (const key of keys.later) laterFolds.push({ key, entity: at, name, place: 1 });
      keys.sounds.forEach((key, word) =>
        sounds.push({ key, entity: at, name, place: word === 0 ? 0 : 1 }),
      );
    }
    if (texts.length === 0) continue;
    kept.push(entity);
    names.push(texts);
  }
  return {
    entities: kept,
    names,
    folds: folds.sort(byKey),
    laterFolds: laterFolds.sort(byKey),
    sounds: sounds.sort(byKey),
  };
}

/** Indexes the entities once, so that a keystroke only bisects sorted keys and reads the matching range. */
export function buildAutocompleteIndex(entities: readonly AutocompleteEntity[]): AutocompleteIndex {
  const of = (kind: AutocompleteKind) => indexKind(entities.filter((e) => e.kind === kind));
  return { byKind: { tag: of('tag'), person: of('person'), workspace: of('workspace') } };
}

/** The first key that is not before `prefix`. */
function lowerBound(keys: readonly Key[], prefix: string): number {
  let low = 0;
  let high = keys.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if ((keys[mid]?.key ?? '') < prefix) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** Every key that starts with `prefix`, in order. */
function* startingWith(keys: readonly Key[], prefix: string): Generator<Key> {
  for (let at = lowerBound(keys, prefix); at < keys.length; at += 1) {
    const key = keys[at];
    if (!key?.key.startsWith(prefix)) return;
    yield key;
  }
}

/**
 * Edit distance between `query` and the closest start of `word` (a prefix of its length ± `max`), at most `max`;
 * `max + 1` when it is more. Bounded, so a long word costs no more than the query.
 */
function prefixDistance(q: readonly string[], word: string, max: number): number {
  const w = [...word].slice(0, q.length + max);
  let previous = Array.from({ length: w.length + 1 }, (_, j) => j);
  for (let i = 1; i <= q.length; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= w.length; j += 1) {
      const cost = q[i - 1] === w[j - 1] ? 0 : 1;
      const value = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      );
      current.push(value);
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > max) return max + 1;
    previous = current;
  }
  let best = max + 1;
  for (let j = Math.max(0, q.length - max); j <= w.length; j += 1) {
    best = Math.min(best, previous[j] ?? best);
  }
  return best;
}

/** How many typos a query of this length may hold. A typo is looked for after the first letter only. */
const typosFor = (length: number): number => (length >= 7 ? 2 : length >= 4 ? 1 : 0);

const TIER_ORDER: Readonly<Record<AutocompleteTier, number>> = { exact: 0, prefix: 1, fuzzy: 2 };

interface Match {
  tier: AutocompleteTier;
  /** [tier, not whole, other name, place]: lower is better. */
  rank: readonly [number, number, number, number];
  name: number;
}

const compareRank = (a: Match['rank'], b: Match['rank']): number =>
  a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3];

/** Whether the entity may be suggested in the workspace that the capture goes to (`null`: the portfolio, all of them). */
const isInScope = (entity: AutocompleteEntity, workspaceId: string | null): boolean =>
  workspaceId === null ||
  entity.workspaceIds.length === 0 ||
  entity.workspaceIds.includes(workspaceId);

export interface SuggestOptions {
  kind: AutocompleteKind;
  /** What is typed after the sign, or in the pill's search. Empty: the recent ones first. */
  query: string;
  /**
   * The workspace of the capture: the pill, which starts on the active scope (F4.1 Behavior 4). `null`, the portfolio,
   * suggests from every workspace. Workspaces themselves are always all suggested: the pill picks among them.
   */
  workspaceId: string | null;
  limit?: number;
}

/**
 * The suggestions for what is typed: exact matches, then prefixes, then near spellings and sounds; within a tier the
 * main name before an other name, the start of a name before a later word, then the most recent, the shortest and by
 * name. Near matches are only looked for while fewer than `limit` better ones are found.
 */
export function suggest(
  index: AutocompleteIndex,
  options: SuggestOptions,
): AutocompleteSuggestion[] {
  const limit = options.limit ?? AUTOCOMPLETE_LIMIT;
  if (limit <= 0) return [];
  const kind = index.byKind[options.kind];
  const scope = options.kind === 'workspace' ? null : options.workspaceId;
  const inScope = kind.entities.map((entity) => isInScope(entity, scope));
  const matches = new Map<number, Match>();
  const record = (key: Key, tier: AutocompleteTier, place: number, whole = tier === 'exact') => {
    if (!inScope[key.entity]) return;
    const rank = [TIER_ORDER[tier], whole ? 0 : 1, key.name === 0 ? 0 : 1, place] as const;
    const best = matches.get(key.entity);
    if (!best || compareRank(rank, best.rank) < 0) {
      matches.set(key.entity, { tier, rank, name: key.name });
    }
  };

  const folds = foldsOf(options.kind, options.query.trim());
  if (folds.length === 0) {
    kind.entities.forEach((_, entity) => {
      if (inScope[entity]) matches.set(entity, { tier: 'prefix', rank: [1, 1, 0, 0], name: 0 });
    });
  }
  for (const fold of folds) {
    for (const key of startingWith(kind.folds, fold)) {
      record(key, key.key === fold ? 'exact' : 'prefix', 0);
    }
    for (const key of startingWith(kind.laterFolds, fold)) record(key, 'prefix', 1);
  }
  if (folds.length > 0 && matches.size < limit) {
    // By sound: "7as" and «حسن», "hassan" and «حسن», "mat3am" and «مطعم». Two signs at least, so "@7a" is not everyone.
    // A spoken article is no part of the name: "el mat3am" sounds like «المطعم», whose sound keys drop «ال».
    const bare = withoutSpokenArticle(plainFold(options.query.trim()));
    const sound = soundsOf(bare)[0] ?? '';
    if ([...sound].length >= 2) {
      for (const key of startingWith(kind.sounds, sound)) {
        record(key, 'fuzzy', key.place, key.key === sound);
      }
    }
    const typoFolds =
      bare === folds[0] ? folds : [...new Set([...folds, ...foldsOf(options.kind, bare)])];
    for (const fold of typoFolds) {
      const letters = [...fold];
      const typos = typosFor(letters.length);
      if (typos === 0 || letters[0] === undefined) continue;
      for (const [keys, place] of [
        [kind.folds, 2],
        [kind.laterFolds, 3],
      ] as const) {
        for (const key of startingWith(keys, letters[0])) {
          if (prefixDistance(letters, key.key, typos) <= typos) record(key, 'fuzzy', place);
        }
      }
    }
  }

  const recentOf = (entity: AutocompleteEntity) => entity.recentAt ?? '';
  return [...matches]
    .map(([at, match]) => ({ entity: kind.entities[at], names: kind.names[at], match }))
    .filter(
      (m): m is { entity: AutocompleteEntity; names: readonly string[]; match: Match } =>
        m.entity !== undefined && m.names !== undefined,
    )
    .sort((a, b) => {
      const byRank = compareRank(a.match.rank, b.match.rank);
      if (byRank !== 0) return byRank;
      const [ra, rb] = [recentOf(a.entity), recentOf(b.entity)];
      if (ra !== rb) return ra < rb ? 1 : -1;
      const byLength = a.entity.name.length - b.entity.name.length;
      if (byLength !== 0) return byLength;
      if (a.entity.name !== b.entity.name) return a.entity.name < b.entity.name ? -1 : 1;
      return a.entity.id < b.entity.id ? -1 : a.entity.id > b.entity.id ? 1 : 0;
    })
    .slice(0, limit)
    .map(({ entity, names, match }) => ({
      entity,
      tier: match.tier,
      matched: names[match.name] ?? entity.name,
      whole: match.rank[1] === 0,
    }));
}

/** The rows that a device reads for autocomplete; only the columns used. */
export interface AutocompleteRows {
  people: readonly {
    id: string;
    display_name: string;
    name_alt: string | null;
    last_interaction_at: string | null;
    deleted_at?: string | null;
  }[];
  personWorkspaces: readonly {
    person_id: string;
    workspace_id: string;
    deleted_at?: string | null;
  }[];
  tags: readonly {
    id: string;
    workspace_id: string | null;
    name: string;
    updated_at?: string | null;
    deleted_at?: string | null;
  }[];
  workspaces: readonly {
    id: string;
    name: string;
    name_alt: string | null;
    archived_at?: string | null;
    deleted_at?: string | null;
  }[];
  /** `entity_aliases` of people and workspaces. */
  aliases: readonly {
    entity_type: string;
    entity_id: string;
    alias: string;
    expires_at: string | null;
  }[];
  /** For expired aliases: a renamed name stops matching after `RENAMED_ALIAS_DAYS`. */
  now: number;
}

function aliasedTable(table: 'people' | 'workspaces') {
  const aliased = ALIASED_TABLES[table];
  if (!aliased) throw new Error(`No aliases for ${table}`);
  return aliased;
}

const isLive = (row: { deleted_at?: string | null }) => (row.deleted_at ?? null) === null;

/**
 * The entities of autocomplete from the device's rows. Deleted people, tags and workspaces, archived workspaces,
 * expired aliases and the links of deleted rows are left out. A row's own names count too (with its kunya), so a person
 * made offline, whose aliases the server has not written yet, is found by name.
 */
export function autocompleteEntities(rows: AutocompleteRows): AutocompleteEntity[] {
  const aliasesOf = new Map<string, string[]>();
  for (const alias of rows.aliases) {
    if (alias.expires_at !== null && Date.parse(alias.expires_at) <= rows.now) continue;
    const key = `${alias.entity_type}:${alias.entity_id}`;
    aliasesOf.set(key, [...(aliasesOf.get(key) ?? []), alias.alias]);
  }
  const otherNames = (key: string, own: string[]) => {
    const [main, ...rest] = own;
    return [...new Set([...rest, ...(aliasesOf.get(key) ?? [])])].filter((name) => name !== main);
  };
  const liveWorkspaces = rows.workspaces.filter(isLive);
  const liveWorkspaceIds = new Set(liveWorkspaces.map((w) => w.id));
  const linksOf = new Map<string, string[]>();
  for (const link of rows.personWorkspaces) {
    if (!isLive(link) || !liveWorkspaceIds.has(link.workspace_id)) continue;
    linksOf.set(link.person_id, [...(linksOf.get(link.person_id) ?? []), link.workspace_id]);
  }
  const people = rows.people.filter(isLive).map((person): AutocompleteEntity => ({
    kind: 'person',
    id: person.id,
    name: person.display_name,
    otherNames: otherNames(`person:${person.id}`, aliasTextsOf(aliasedTable('people'), person)),
    workspaceIds: linksOf.get(person.id) ?? [],
    recentAt: person.last_interaction_at,
  }));
  const tags = rows.tags
    .filter(
      (tag) => isLive(tag) && (tag.workspace_id === null || liveWorkspaceIds.has(tag.workspace_id)),
    )
    .map((tag): AutocompleteEntity => ({
      kind: 'tag',
      id: tag.id,
      name: tag.name,
      otherNames: [],
      workspaceIds: tag.workspace_id === null ? [] : [tag.workspace_id],
      recentAt: tag.updated_at ?? null,
    }));
  const workspaces = liveWorkspaces
    .filter((workspace) => (workspace.archived_at ?? null) === null)
    .map((workspace): AutocompleteEntity => ({
      kind: 'workspace',
      id: workspace.id,
      name: workspace.name,
      otherNames: otherNames(
        `workspace:${workspace.id}`,
        aliasTextsOf(aliasedTable('workspaces'), workspace),
      ),
      workspaceIds: [],
      recentAt: null,
    }));
  return [...people, ...tags, ...workspaces];
}
