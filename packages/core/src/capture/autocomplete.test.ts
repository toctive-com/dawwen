// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  type AutocompleteEntity,
  type AutocompleteRows,
  autocompleteEntities,
  buildAutocompleteIndex,
  queryLetters,
  suggest,
} from './autocomplete.js';

const W1 = 'w-zayed';
const W2 = 'w-store';
const NOW = Date.parse('2026-12-29T12:00:00Z');

const person = (
  id: string,
  name: string,
  otherNames: string[] = [],
  extra: Partial<AutocompleteEntity> = {},
): AutocompleteEntity => ({
  kind: 'person',
  id,
  name,
  otherNames,
  workspaceIds: [],
  recentAt: null,
  ...extra,
});
const tag = (id: string, name: string, workspaceId: string | null = null): AutocompleteEntity => ({
  kind: 'tag',
  id,
  name,
  otherNames: [],
  workspaceIds: workspaceId === null ? [] : [workspaceId],
  recentAt: null,
});
const workspace = (id: string, name: string, otherNames: string[] = []): AutocompleteEntity => ({
  kind: 'workspace',
  id,
  name,
  otherNames,
  workspaceIds: [],
  recentAt: null,
});

const ids = (
  entities: readonly AutocompleteEntity[],
  query: string,
  kind: AutocompleteEntity['kind'] = 'person',
) =>
  suggest(buildAutocompleteIndex(entities), { kind, query, workspaceId: null }).map(
    (s) => `${s.entity.id}:${s.tier}`,
  );

describe('suggest: people', () => {
  test('AC 3: @7assan finds حسن by its alias, as an exact match', () => {
    const index = buildAutocompleteIndex([person('p1', 'حسن', ['7assan']), person('p2', 'منى')]);
    const [first] = suggest(index, { kind: 'person', query: '7assan', workspaceId: null });
    expect(first).toMatchObject({ entity: { id: 'p1' }, tier: 'exact', matched: '7assan' });
  });

  test('Franco without an alias still finds the Arabic name by sound', () => {
    const people = [person('p1', 'حسن'), person('p2', 'حسين'), person('p3', 'منى')];
    expect(ids(people, '7assan')).toEqual(['p1:fuzzy', 'p2:fuzzy']);
    expect(ids(people, 'hassan')[0]).toBe('p1:fuzzy');
    expect(ids(people, '7as')).toEqual(['p1:fuzzy', 'p2:fuzzy']);
  });

  test('exact, then prefix, then fuzzy', () => {
    const people = [
      person('fuzzy', 'Hassan'), // the same sound in Latin letters
      person('prefix', 'حسنين'),
      person('exact', 'حسن'),
      person('later-word', 'محمد حسن علي'),
    ];
    expect(ids(people, 'حسن')).toEqual([
      'exact:exact',
      'prefix:prefix',
      'later-word:prefix',
      'fuzzy:fuzzy',
    ]);
  });

  test('the Arabic fold: hamza forms, ة/ه, ى/ي, tatweel and harakat', () => {
    const people = [person('p1', 'أحمد'), person('p2', 'مُنـى'), person('p3', 'فاطمة')];
    expect(ids(people, 'احمد')).toEqual(['p1:exact']);
    expect(ids(people, 'مني')).toEqual(['p2:exact']);
    expect(ids(people, 'فاطمه')).toEqual(['p3:exact']);
  });

  test('titles and kunyas: "أستاذ حسن" is حسن, and "ابو علي" finds the man named so', () => {
    const people = [person('p1', 'الأستاذ حسن'), person('p2', 'الحاج محمود', ['أبو علي'])];
    expect(ids(people, 'حسن')[0]).toBe('p1:exact');
    expect(ids(people, 'ابو_علي')[0]).toBe('p2:exact');
    expect(ids(people, 'ابو')[0]).toBe('p2:prefix');
  });

  test('a typo of one letter is a fuzzy match from four letters on', () => {
    const tags = [tag('t1', 'invoices'), tag('t2', 'insurance')];
    // b for v is neither the same sound nor a prefix: only the typo budget finds it.
    expect(ids(tags, 'inboice', 'tag')).toEqual(['t1:fuzzy']);
    expect(ids(tags, 'inb', 'tag')).toEqual([]);
    const people = [person('p1', 'Mahmoud'), person('p2', 'محمود')];
    expect(ids(people, 'mah')).toEqual(['p1:prefix', 'p2:fuzzy']);
  });

  test('the main name ranks before an alias of another person in the same tier', () => {
    const people = [person('alias', 'Sameh', ['Karim']), person('main', 'Karim')];
    expect(ids(people, 'kar')).toEqual(['main:prefix', 'alias:prefix']);
  });

  test('ties go to the most recent, then the shortest', () => {
    const people = [
      person('old', 'سامي', [], { recentAt: '2026-01-01T00:00:00Z' }),
      person('new', 'سامح', [], { recentAt: '2026-12-01T00:00:00Z' }),
      person('long', 'سامية'),
      person('short', 'سام'),
    ];
    expect(ids(people, 'سا')).toEqual(['new:prefix', 'old:prefix', 'short:prefix', 'long:prefix']);
  });

  test('an empty query lists the recent first, up to the limit', () => {
    const people = Array.from({ length: 20 }, (_, i) =>
      person(`p${i}`, `name ${i}`, [], { recentAt: `2026-12-${String(i + 1).padStart(2, '0')}` }),
    );
    const out = suggest(buildAutocompleteIndex(people), {
      kind: 'person',
      query: '',
      workspaceId: null,
      limit: 3,
    });
    expect(out.map((s) => s.entity.id)).toEqual(['p19', 'p18', 'p17']);
  });

  test('no match gives nothing, so the UI offers «شخص جديد؟»', () => {
    expect(ids([person('p1', 'حسن')], 'xyz')).toEqual([]);
  });

  test('scope: a person linked to other businesses only is not suggested in a workspace', () => {
    const index = buildAutocompleteIndex([
      person('here', 'Ali', [], { workspaceIds: [W1] }),
      person('there', 'Alaa', [], { workspaceIds: [W2] }),
      person('anywhere', 'Alia'),
    ]);
    const inW1 = suggest(index, { kind: 'person', query: 'al', workspaceId: W1 });
    expect(inW1.map((s) => s.entity.id).sort()).toEqual(['anywhere', 'here']);
    const all = suggest(index, { kind: 'person', query: 'al', workspaceId: null });
    expect(all).toHaveLength(3);
  });
});

describe('suggest: tags and workspaces', () => {
  test('a tag matches without its article, and «لل»/«ال» in the query too', () => {
    const tags = [tag('t1', 'المكتب'), tag('t2', 'مكاتبات')];
    expect(ids(tags, 'مكتب', 'tag')[0]).toBe('t1:exact');
    expect(ids(tags, 'المك', 'tag')).toContain('t1:prefix');
    expect(ids(tags, 'مك', 'tag')).toEqual(['t1:prefix', 't2:prefix']);
  });

  test('tags of the workspace and tenant-wide ones; all of them in the portfolio', () => {
    const index = buildAutocompleteIndex([
      tag('mine', 'موردين', W1),
      tag('other', 'مواعيد', W2),
      tag('everywhere', 'مهم'),
    ]);
    const inW1 = suggest(index, { kind: 'tag', query: 'م', workspaceId: W1 });
    expect(inW1.map((s) => s.entity.id).sort()).toEqual(['everywhere', 'mine']);
    expect(suggest(index, { kind: 'tag', query: 'م', workspaceId: null })).toHaveLength(3);
  });

  test('workspaces by name, alt name and Franco; the scope does not hide any', () => {
    const index = buildAutocompleteIndex([
      workspace(W1, 'مطعم زايد', ['Zayed Kitchen', 'المطعم']),
      workspace(W2, 'المحل'),
    ]);
    const find = (query: string) =>
      suggest(index, { kind: 'workspace', query, workspaceId: W2 }).map(
        (s) => `${s.entity.id}:${s.tier}`,
      );
    expect(find('zayed')).toEqual([`${W1}:prefix`]);
    expect(find('المطعم')).toEqual([`${W1}:exact`]);
    expect(find('mat3am')).toEqual([`${W1}:fuzzy`]);
    expect(find('محل')).toEqual([`${W2}:exact`]);
  });

  test('a spoken article is no part of the name: "el mat3am" and "il nour" with no Franco alias', () => {
    const index = buildAutocompleteIndex([
      workspace(W1, 'المطعم'),
      workspace(W2, 'كافيه النور'),
      workspace('w-agency', 'الوكالة', ['Digital Agency']),
    ]);
    const find = (query: string) =>
      suggest(index, { kind: 'workspace', query, workspaceId: null }).map(
        (s) => `${s.entity.id}:${s.tier}`,
      );
    expect(find('el mat3am')).toEqual([`${W1}:fuzzy`]);
    expect(find('El Mat3am')).toEqual([`${W1}:fuzzy`]);
    expect(find('al mat3am')).toEqual([`${W1}:fuzzy`]);
    expect(find('il nour')).toEqual([`${W2}:fuzzy`]);
    expect(find('the digital agency')).toEqual(['w-agency:fuzzy']);
    // The article alone is no name.
    expect(find('el')).toEqual([]);
  });

  test('a sound of the whole name is marked whole and ranks before one that only starts so', () => {
    const found = suggest(
      buildAutocompleteIndex([workspace(W2, 'مطعم التجمع'), workspace(W1, 'المطعم')]),
      { kind: 'workspace', query: 'mat3am', workspaceId: null },
    );
    expect(found.map((s) => [s.entity.id, s.tier, s.whole])).toEqual([
      [W1, 'fuzzy', true],
      [W2, 'fuzzy', false],
    ]);
  });

  test('a spoken article before a person is dropped as well', () => {
    expect(ids([person('p', 'حسن'), person('q', 'كريم')], 'el 7assan')).toEqual(['p:fuzzy']);
  });

  test('queryLetters counts the letters that name something, without the article', () => {
    expect(queryLetters('ال')).toBe(0);
    expect(queryLetters('الـ')).toBe(0);
    expect(queryLetters('el')).toBe(0);
    expect(queryLetters('the')).toBe(0);
    expect(queryLetters('م')).toBe(1);
    expect(queryLetters('الم')).toBe(1);
    expect(queryLetters('el ma')).toBe(2);
    expect(queryLetters('المطعم')).toBe(4);
    expect(queryLetters('el mat3am')).toBe(6);
    expect(queryLetters('كافيه النور')).toBe(10);
  });

  test('kinds do not mix', () => {
    const index = buildAutocompleteIndex([tag('t', 'حسن'), person('p', 'حسن')]);
    expect(suggest(index, { kind: 'tag', query: 'حسن', workspaceId: null })).toHaveLength(1);
  });
});

describe('autocompleteEntities', () => {
  const rows = (over: Partial<AutocompleteRows> = {}): AutocompleteRows => ({
    people: [
      { id: 'p1', display_name: 'حسن', name_alt: 'Hassan', last_interaction_at: null },
      {
        id: 'gone',
        display_name: 'حسن القديم',
        name_alt: null,
        last_interaction_at: null,
        deleted_at: '2026-12-01T00:00:00Z',
      },
      { id: 'p3', display_name: 'الحاج محمود أبو علي', name_alt: null, last_interaction_at: null },
    ],
    personWorkspaces: [
      { person_id: 'p1', workspace_id: W1 },
      { person_id: 'p3', workspace_id: W2, deleted_at: '2026-12-01T00:00:00Z' },
    ],
    tags: [
      { id: 't1', workspace_id: W1, name: 'موردين' },
      { id: 't2', workspace_id: null, name: 'مهم', deleted_at: '2026-12-01T00:00:00Z' },
    ],
    workspaces: [
      { id: W1, name: 'مطعم زايد', name_alt: 'Zayed Kitchen' },
      { id: W2, name: 'المحل', name_alt: null, archived_at: '2026-12-01T00:00:00Z' },
    ],
    aliases: [
      { entity_type: 'person', entity_id: 'p1', alias: '7assan', expires_at: null },
      {
        entity_type: 'person',
        entity_id: 'p1',
        alias: 'حسونة',
        expires_at: '2026-01-01T00:00:00Z',
      },
      { entity_type: 'person', entity_id: 'gone', alias: 'el 2adim', expires_at: null },
      { entity_type: 'workspace', entity_id: W1, alias: 'المطعم', expires_at: null },
    ],
    now: NOW,
    ...over,
  });

  test('never a deleted person, even by an alias', () => {
    const index = buildAutocompleteIndex(autocompleteEntities(rows()));
    const found = (query: string) =>
      suggest(index, { kind: 'person', query, workspaceId: null }).map((s) => s.entity.id);
    expect(found('حسن')).not.toContain('gone');
    expect(found('2adim')).toEqual([]);
  });

  test('names, alt names, live aliases and the kunya; expired aliases left out', () => {
    const entities = autocompleteEntities(rows());
    expect(entities.find((e) => e.id === 'p1')).toMatchObject({
      otherNames: ['Hassan', '7assan'],
      workspaceIds: [W1],
    });
    expect(entities.find((e) => e.id === 'p3')).toMatchObject({
      otherNames: ['أبو علي'],
      // The link was deleted, and its workspace is archived anyway.
      workspaceIds: [],
    });
  });

  test('deleted tags and archived workspaces are left out', () => {
    const entities = autocompleteEntities(rows());
    expect(entities.filter((e) => e.kind === 'tag').map((e) => e.id)).toEqual(['t1']);
    expect(entities.filter((e) => e.kind === 'workspace')).toEqual([
      expect.objectContaining({ id: W1, otherNames: ['Zayed Kitchen', 'المطعم'] }),
    ]);
  });

  test('a link to a deleted workspace does not scope the person', () => {
    const entities = autocompleteEntities(
      rows({
        workspaces: [{ id: W1, name: 'x', name_alt: null, deleted_at: '2026-12-01T00:00:00Z' }],
      }),
    );
    expect(entities.find((e) => e.id === 'p1')?.workspaceIds).toEqual([]);
  });
});

describe('building again', () => {
  test('gives the same index from the kept name keys', () => {
    const entities = [
      person('p1', 'أستاذ حسن علي', ['7assan', 'ابو علي']),
      tag('t1', 'المطعم'),
      workspace('w1', 'مكتب زايد', ['Zayed']),
    ];
    expect(buildAutocompleteIndex(entities)).toEqual(buildAutocompleteIndex(entities));
  });

  test('a person and a tag of the same text keep the folds of their own kind', () => {
    // The person's fold drops the title; the tag's keeps it. Both are kept by text, so the kind must stay apart.
    for (let build = 0; build < 2; build += 1) {
      const index = buildAutocompleteIndex([person('p1', 'أستاذ حسن'), tag('t1', 'أستاذ حسن')]);
      const [asPerson] = suggest(index, { kind: 'person', query: 'حسن', workspaceId: null });
      const [asTag] = suggest(index, { kind: 'tag', query: 'حسن', workspaceId: null });
      expect(asPerson?.tier).toBe('exact');
      expect(asTag?.tier).toBe('prefix');
    }
  });
});

// Each test builds the index of 5,000 entities a few times: seconds on a loaded runner, so the timeout is explicit.
describe('performance', { timeout: 30_000 }, () => {
  // F1.3 AC 3 asks for 100 ms; a keystroke should stay within a frame (~16 ms) with 5,000 entities.
  const FIRST = ['حسن', 'محمد', 'أحمد', 'منى', 'سارة', 'كريم', 'Sameh', 'Mona', 'يوسف', 'فاطمة'];
  const LAST = ['علي', 'إبراهيم', 'السيد', 'عبد الله', 'Hassan', 'Mahmoud', 'الشريف', 'سليمان'];
  /** 5,000 entities; each `round` names them anew, so no name keys are kept from an earlier build. */
  const entitiesOf = (round: number): AutocompleteEntity[] =>
    Array.from({ length: 5000 }, (_, at) => {
      const i = round * 5000 + at;
      const name = `${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / 10) % LAST.length]} ${i}`;
      if (i % 3 === 0) return tag(`t${i}`, `وسم${i}`, i % 2 ? W1 : null);
      return person(`p${i}`, name, [`alias${i}`, `ابو ${i}`], {
        workspaceIds: i % 5 ? [] : [W1],
        recentAt: `2026-12-${String((i % 28) + 1).padStart(2, '0')}`,
      });
    });
  /**
   * The fastest of `times` runs, in ms. A machine busy with other work slows some runs, not the code: the fastest run
   * is the one that measures the code. (`Date` counts whole milliseconds: core has no `performance` type.)
   */
  const fastest = (times: number, run: (time: number) => void): number =>
    Math.min(
      ...Array.from({ length: times }, (_, time) => {
        const started = Date.now();
        run(time);
        return Date.now() - started;
      }),
    );

  test('builds the index in time linear in the entities', () => {
    // Measured against a tenth of the entities in the same run, so a slow or busy machine slows both: linear work gives
    // a ratio near 10, quadratic near 100. The ceiling only catches a build gone far wrong: it takes a few hundred ms
    // on a busy machine.
    const small = [1, 2, 3].map((round) => entitiesOf(round).slice(0, 500));
    const large = [4, 5, 6].map(entitiesOf);
    const tenth = fastest(3, (time) => buildAutocompleteIndex(small[time] ?? []));
    const whole = fastest(3, (time) => buildAutocompleteIndex(large[time] ?? []));
    expect(whole).toBeLessThan(Math.max(tenth, 5) * 25);
    expect(whole).toBeLessThan(5000);
  });

  test('builds it again from the kept name keys in a fraction of the first build', () => {
    // The sheet builds the index on open and again whenever a row changes, mostly from the same names.
    const rounds = [7, 8, 9].map((round) => {
      const entities = entitiesOf(round);
      return [
        fastest(1, () => buildAutocompleteIndex(entities)),
        fastest(1, () => buildAutocompleteIndex(entities)),
      ] as const;
    });
    const first = Math.min(...rounds.map(([cold]) => cold));
    const again = Math.min(...rounds.map(([, warm]) => warm));
    expect(again).toBeLessThan(Math.max(first / 2, 5));
  });

  test('answers every keystroke of a word in under 16 ms each', () => {
    const RUNS = 10;
    const index = buildAutocompleteIndex(entitiesOf(0));
    const keystrokes = ['7', '7a', '7as', '7ass', '7assa', '7assan', 'م', 'مح', 'محم', 'محمو'];
    // Warm up once, as the sheet does on open.
    suggest(index, { kind: 'person', query: 'x', workspaceId: null });
    for (const query of keystrokes) {
      const each =
        fastest(3, () => {
          for (let run = 0; run < RUNS; run += 1) {
            suggest(index, { kind: 'person', query, workspaceId: W1 });
          }
        }) / RUNS;
      expect(each, query).toBeLessThan(16);
    }
  });
});
