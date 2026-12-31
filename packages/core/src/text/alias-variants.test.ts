// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { ALIAS_MAX, aliasNormOf, aliasProvenanceOf, isTrustedAlias } from '../aliases.js';
import { confirmAlias } from '../alias-commands.js';
import { NAME_SPELLINGS, NICKNAMES } from '../lexicon/names.js';
import {
  ALIAS_VARIANT_WEIGHTS,
  type AliasVariant,
  aliasVariants,
  MAX_ALIAS_VARIANTS,
  SYNCED_ALIAS_MIN_WEIGHT,
} from './alias-variants.js';
import { normalizeArabic } from './normalize.js';
import { detectScript } from './script.js';

const ENTITY_TYPES = ['person', 'workspace', 'project'] as const;

const aliases = (variants: readonly AliasVariant[]) => variants.map(({ alias }) => alias);
const byAlias = (variants: readonly AliasVariant[], alias: string) =>
  variants.find((variant) => variant.alias === alias);

describe('[F2.6 Behavior 5] transliteration through the name table', () => {
  test('[F2.6-AC4] a person «حسن» gets Latin and Franco variants', () => {
    const variants = aliasVariants('person', 'حسن');
    expect(byAlias(variants, 'Hassan')).toMatchObject({
      script: 'latn',
      kind: 'transliteration',
      weight: ALIAS_VARIANT_WEIGHTS.transliteration,
    });
    expect(byAlias(variants, '7assan')).toMatchObject({
      script: 'franco',
      kind: 'transliteration',
    });
    // "Hasan" and "7asan" fold to the keys of "Hassan" and "7assan": one alias each.
    expect(aliases(variants)).not.toContain('Hasan');
  });

  test('a Latin or Franco name gets its Arabic form', () => {
    expect(byAlias(aliasVariants('person', 'Hassan'), 'حسن')).toMatchObject({ script: 'arab' });
    expect(byAlias(aliasVariants('person', '7assan'), 'حسن')).toMatchObject({ script: 'arab' });
    expect(aliases(aliasVariants('person', 'Mohamed Ali'))).toContain('محمد علي');
  });

  test('a name of several words is rendered word by word, or not at all', () => {
    expect(aliases(aliasVariants('person', 'محمد علي'))).toEqual(
      expect.arrayContaining(['Mohamed Ali', 'Mo7amed 3ali']),
    );
    expect(aliases(aliasVariants('person', 'عبد الرحمن'))).toContain('Abdelrahman');
    // «مطبخ» is in no table: no half-Latin "مطبخ Zayed".
    expect(aliasVariants('workspace', 'مطبخ زايد')).toEqual([]);
    expect(aliasVariants('workspace', 'Zayed Kitchen')).toEqual([]);
  });

  test("a workspace's other spellings of a word are variants of their own", () => {
    expect(aliases(aliasVariants('workspace', 'El Nour'))).toEqual(
      expect.arrayContaining(['Nour', 'النور', 'نور', 'El Noor']),
    );
  });

  test("a person's titles and kunya words do not stop the transliteration", () => {
    expect(aliases(aliasVariants('person', 'الحاج حسن أبو علي'))).toContain('Hassan Abu Ali');
    expect(aliases(aliasVariants('person', 'أبو علي'))).toContain('Abu Ali');
  });
});

describe('[F2.6 Behavior 5] with and without the article', () => {
  test('«ال» goes from a name that has it', () => {
    expect(byAlias(aliasVariants('workspace', 'المطعم'), 'مطعم')).toMatchObject({
      kind: 'article',
      weight: ALIAS_VARIANT_WEIGHTS.article,
    });
    expect(aliases(aliasVariants('person', 'السيد'))).toEqual(
      expect.arrayContaining(['سيد', 'El Sayed', 'Sayed']),
    );
    expect(byAlias(aliasVariants('workspace', 'el mat3am'), 'mat3am')).toMatchObject({
      kind: 'article',
    });
  });

  test('a one-word place or business takes it; a person does not', () => {
    expect(aliases(aliasVariants('workspace', 'مطعم'))).toEqual(['المطعم']);
    expect(aliases(aliasVariants('project', 'المنيو'))).toEqual(['منيو']);
    expect(aliases(aliasVariants('person', 'كريم'))).not.toContain('الكريم');
    expect(aliases(aliasVariants('workspace', 'مطبخ جديد'))).not.toContain('المطبخ جديد');
  });

  test('only the name itself loses its article as an article variant', () => {
    const variants = aliasVariants('person', 'Al Hassan');
    expect(byAlias(variants, 'Hassan')).toMatchObject({
      kind: 'article',
      weight: ALIAS_VARIANT_WEIGHTS.article,
    });
    // The Franco form without the article is another script: a transliteration.
    expect(byAlias(variants, '7assan')).toMatchObject({
      kind: 'transliteration',
      weight: ALIAS_VARIANT_WEIGHTS.transliteration,
    });
  });

  test('a one-word name whose «ال» is no article gets no second one', () => {
    expect(aliases(aliasVariants('workspace', 'الف'))).not.toContain('الالف');
    expect(aliases(aliasVariants('project', 'الف'))).toEqual([]);
  });

  test('a name that starts with «ال» of its own keeps it («إلهام»)', () => {
    expect(aliases(aliasVariants('person', 'إلهام'))).toEqual([]);
  });
});

describe('[F2.6 Behavior 5] nicknames, at a low weight', () => {
  test('"محمد" → "حمادة", "ميدو"; "مصطفى" → "ميمي"', () => {
    const mohamed = aliasVariants('person', 'محمد');
    expect(aliases(mohamed)).toEqual(expect.arrayContaining(['حمادة', 'ميدو', 'Hamada', 'Mido']));
    expect(aliases(aliasVariants('person', 'مصطفى'))).toContain('ميمي');
    for (const nickname of mohamed.filter(({ kind }) => kind === 'nickname')) {
      expect(nickname.weight).toBeLessThan(ALIAS_VARIANT_WEIGHTS.transliteration);
    }
  });

  test('a nickname of several names is too weak for devices; one of a single name reaches them', () => {
    // «ميدو» is محمد, أحمد and محمود.
    expect(byAlias(aliasVariants('person', 'محمد'), 'ميدو')?.weight).toBeLessThan(
      SYNCED_ALIAS_MIN_WEIGHT,
    );
    expect(byAlias(aliasVariants('person', 'محمد'), 'حمو')?.weight).toBe(
      ALIAS_VARIANT_WEIGHTS.nickname,
    );
    expect(ALIAS_VARIANT_WEIGHTS.nickname).toBeGreaterThanOrEqual(SYNCED_ALIAS_MIN_WEIGHT);
  });

  test('only people have nicknames, by their first name', () => {
    expect(aliases(aliasVariants('workspace', 'محمد'))).not.toContain('حمادة');
    expect(aliases(aliasVariants('person', 'علي محمد'))).not.toContain('حمادة');
    expect(aliases(aliasVariants('person', 'محمد علي'))).toContain('حمادة');
  });
});

describe('properties of the generator', () => {
  /** Every name of the table, in each of its spellings, and some names outside it. */
  const NAMES = [
    ...NAME_SPELLINGS.flatMap(({ arabic, latin, franco }) => [arabic, ...latin, ...franco]),
    ...Object.values(NICKNAMES).flat(),
    'مطبخ زايد',
    'Zayed Kitchen',
    'el mat3am',
    'الحاج حسن أبو علي',
    'كريم بتاع الألوميتال',
    'B2B',
    '4x4 Garage',
    'يا',
    '   ',
    '',
    'ـــ',
    'ال',
    'el',
    'A'.repeat(ALIAS_MAX),
  ];

  test.each(ENTITY_TYPES)('every variant of a %s is a real, distinct, bounded alias', (type) => {
    for (const name of NAMES) {
      const variants = aliasVariants(type, name);
      const own = aliasNormOf(type, name);
      expect(variants.length, name).toBeLessThanOrEqual(MAX_ALIAS_VARIANTS);
      const norms = variants.map(({ alias_norm }) => alias_norm);
      expect(new Set(norms).size, name).toBe(norms.length);
      for (const variant of variants) {
        expect(variant.alias_norm, name).toBe(aliasNormOf(type, variant.alias));
        expect(variant.alias_norm, name).not.toBe(own);
        expect(variant.alias_norm, name).not.toBe('');
        expect([...variant.alias].length, name).toBeLessThanOrEqual(ALIAS_MAX);
        expect(variant.alias, name).toBe(variant.alias.trim());
        expect(variant.script, name).toBe(detectScript(variant.alias));
        expect(variant.weight, name).toBeGreaterThan(0);
        expect(variant.weight, name).toBeLessThan(1);
      }
      // The strongest first.
      const weights = variants.map(({ weight }) => weight);
      expect(weights, name).toEqual([...weights].sort((a, b) => b - a));
    }
  });

  test('the same name gives the same variants (devices and the server agree)', () => {
    for (const name of NAMES) {
      expect(aliasVariants('person', name)).toEqual(aliasVariants('person', name));
    }
  });

  test('every name of the table reaches its other scripts and comes back', () => {
    for (const { arabic, latin, franco } of NAME_SPELLINGS) {
      const fromArabic = aliasVariants('person', arabic).map(({ alias_norm }) => alias_norm);
      const [usual] = latin;
      if (!usual) throw new Error(`${arabic}: no Latin spelling`);
      if (aliasNormOf('person', usual) !== aliasNormOf('person', arabic)) {
        expect(fromArabic, arabic).toContain(aliasNormOf('person', usual));
      }
      const [francoUsual] = franco;
      if (francoUsual) expect(fromArabic, arabic).toContain(aliasNormOf('person', francoUsual));
      for (const spelling of [...latin, ...franco]) {
        const back = aliasVariants('person', spelling).map(({ alias }) => normalizeArabic(alias));
        expect(back, spelling).toContain(normalizeArabic(arabic));
      }
    }
  });

  test('every nickname of the lexicon names a name of the table', () => {
    const arabic = new Set(NAME_SPELLINGS.map((entry) => normalizeArabic(entry.arabic)));
    for (const [name, nicknames] of Object.entries(NICKNAMES)) {
      expect(arabic.has(normalizeArabic(name)), name).toBe(true);
      for (const nickname of nicknames) {
        expect(aliases(aliasVariants('person', name)), `${name} → ${nickname}`).toContain(nickname);
      }
    }
  });

  test('random text never throws and keeps the bounds', () => {
    // A small deterministic generator: letters of both scripts, Franco digits, spaces and signs.
    const alphabet = [..."حسنمعليالسيدأبوHasnMohedAli7352 '-.ـً"];
    let seed = 42;
    const next = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed;
    };
    for (let round = 0; round < 500; round += 1) {
      const length = next() % 24;
      const text = Array.from({ length }, () => alphabet[next() % alphabet.length]).join('');
      for (const type of ENTITY_TYPES) {
        const variants = aliasVariants(type, text);
        expect(variants.length).toBeLessThanOrEqual(MAX_ALIAS_VARIANTS);
        for (const variant of variants)
          expect(variant.alias_norm).not.toBe(aliasNormOf(type, text));
      }
    }
  });
});

describe('[F2.6 Behavior 5] the provenance gate', () => {
  test('a pipeline alias learned from external text is not trusted until it is confirmed', () => {
    const external = { source: 'pipeline', provenance: 'external', confirmed_at: null } as const;
    expect(isTrustedAlias(external)).toBe(false);
    expect(isTrustedAlias({ ...external, confirmed_at: '2026-12-31T10:00:00.000Z' })).toBe(true);
    expect(isTrustedAlias({ ...external, provenance: 'owner' })).toBe(true);
    // The owner's own words and corrections are always trusted.
    expect(isTrustedAlias({ ...external, source: 'user' })).toBe(true);
    expect(isTrustedAlias({ ...external, source: 'correction' })).toBe(true);
  });

  test("a capture's provenance gives the alias its own", () => {
    expect(aliasProvenanceOf('self')).toBe('owner');
    expect(aliasProvenanceOf('external')).toBe('external');
    expect(aliasProvenanceOf('mixed')).toBe('external');
  });

  test('alias.confirm runs on the server only, and its undo makes the alias wait again', () => {
    expect(confirmAlias.clientCallable).toBe(false);
    expect(
      confirmAlias.invert?.({
        entity_type: 'entity_aliases',
        entity_id: 'a',
        before: { confirmed_at: null },
        after: { confirmed_at: '2026-12-31T10:00:00.000Z' },
      }),
    ).toEqual({ name: 'alias.confirm', v: 1, args: { alias_id: 'a', confirmed: false } });
  });
});
